"""Automatically use behavioral personalization when history exists; otherwise content + rating."""
import json
import logging
import math
import uuid
from collections import defaultdict
from datetime import datetime, timezone

from app.core.geo import distance_km
from app.modules.semantic_search.text_utils import folded
from .eligibility import display_identity, eligible_for_request
from .embedding_document import document_version
from .profiles import build_explicit_profile
from .ranking import bayesian_quality
from .schemas import RecommendationResponse
from .personalized import build_personalized_profile, rerank_with_policy, rotate_recommendations, relevance_value

logger = logging.getLogger(__name__)


def recommend_content_rating(service, request, *, now=None, log=True):
    now = now or datetime.now(timezone.utc)
    config = service.config
    remote = getattr(service,'remote_retrieval',False)
    rows = [] if remote else service.store.places()
    if remote and request.city:
        cities=service.store.catalog_cities()
        match=next((c for c in cities if folded(c)==folded(request.city)),request.city)
        request=request.model_copy(update={'city':match})
    profile = build_explicit_profile(service.embedding, request, service.store, config.max_interest_groups)
    explicit_profile = profile
    events = [e for e in service.store.interactions(request.user_id)
              if datetime.fromisoformat(e['occurred_at']) <= now] if request.mode != 'content_rating' else []
    personalized = request.mode == 'personalized_mmr' or (request.mode == 'auto' and bool(events))
    effective_mode = 'personalized_mmr' if personalized else 'content_rating'
    history_diagnostics, negative = {}, set()
    if personalized:
        if remote:
            from .personalized import aggregate_signals
            positive,_=aggregate_signals(events)
            rows=service.store.places_by_ids(list(positive),vectors=True)
        profile, negative, history_diagnostics = build_personalized_profile(service, request, profile, rows, now, events=events)
    profile = profile if profile.queries else None
    if remote:
        ids=set()
        if profile is not None:
            queries=profile.queries+(explicit_profile.queries if personalized and request.diversity_policy=='guarded' else [])
            queries=list({v.tobytes():v for v in queries}.values())
            limit=max(request.limit,math.ceil(config.candidate_limit/max(1,len(queries))))
            filters=request.model_copy(update={'exclude_place_ids':list(set(request.exclude_place_ids)|negative)})
            for vector in queries:
                ids.update(service.content.candidates(vector,filters,service.model,limit))
        quality_rows=service.store.quality_candidates(request,limit=100 if profile else config.candidate_limit)
        ids.update(r['id'] for r in quality_rows)
        rows=service.store.places_by_ids(ids,vectors=bool(profile or personalized))
    priors = defaultdict(list)
    places = [(row, json.loads(row["data"])) for row in rows]
    for _, place in places:
        if (place["active"] and eligible_for_request(place, request)
                and place["rating"] is not None and place["review_count"] > 0):
            priors[(place["city"].casefold(), place["place_type"])].append(
                (place["rating"], place["review_count"]))
    means = (service.store.rating_priors() if remote else
             {key: sum(r * n for r, n in values) / sum(n for _, n in values) for key, values in priors.items()})
    candidates = []
    service_excluded = 0
    excluded = set(request.exclude_place_ids) | negative
    for row, place in places:
        if not place["active"] or place["place_id"] in excluded:
            continue
        if request.city and folded(place["city"]) != folded(request.city):
            continue
        if request.place_type and place["place_type"] != request.place_type:
            continue
        if request.category and request.category.casefold() not in {c.casefold() for c in place["categories"]}:
            continue
        if request.budget and (place["budget"] or "").casefold() != request.budget.casefold():
            continue
        if request.family_friendly is not None and place["family_friendly"] is not request.family_friendly:
            continue
        distance = None
        if request.latitude is not None and place["latitude"] is not None:
            distance = distance_km(request.latitude, request.longitude, place["latitude"], place["longitude"])
        if request.radius_km is not None and (distance is None or distance > request.radius_km):
            continue
        if not eligible_for_request(place, request):
            service_excluded += 1
            continue
        mean = means.get((place["city"].casefold(), place["place_type"]), 3.5)
        quality = bayesian_quality(place["rating"], place["review_count"], mean, config.prior_strength)
        candidates.append({"row": row, "place": place, "quality": quality, "distance": distance})

    retrieval = "quality_fallback" if profile is None else ("qdrant_topn" if remote else "qdrant")
    if not remote and profile is not None and candidates:
        try:
            retrieved = set()
            queries=profile.queries + (explicit_profile.queries if personalized and request.diversity_policy=='guarded' else [])
            limit = max(1, math.ceil(config.candidate_limit / len(queries)))
            for vector in queries:
                retrieved.update(service.content.candidates(vector, request, service.model, limit))
            retrieved.intersection_update(c["place"]["place_id"] for c in candidates)
            if not retrieved:
                retrieval = "local_exact"
        except Exception:
            logger.warning("Qdrant unavailable; using exact content-rating retrieval", exc_info=True)
            retrieved = set()
            retrieval = "local_exact"
        if retrieval == "qdrant":
            # Rating and pending-index sources remain eligible even if ANN omitted them.
            pool = retrieved | {c["place"]["place_id"] for c in sorted(
                candidates, key=lambda c: (-c["quality"], c["place"]["place_id"]))[:100]}
            pool.update(c["place"]["place_id"] for c in candidates if not c["row"]["indexed"])
            candidates = [c for c in candidates if c["place"]["place_id"] in pool]

    warnings = []
    if personalized and not history_diagnostics.get('history_available'):
        warnings.append('Chưa có vector hành vi tích cực hợp lệ; dùng sở thích/nhu cầu hiện có hoặc rating làm dự phòng, vẫn áp dụng MMR và loại điểm bị đánh giá thấp.')
    items = []
    missing_vectors = 0
    for candidate in candidates:
        place, row = candidate["place"], candidate["row"]
        content = profile.score(service._vector(row)) if profile is not None else None
        intent=explicit_profile.score(service._vector(row)) if explicit_profile.queries and (request.preference_alpha>0 or request.query) else content
        if profile is not None and content is None:
            missing_vectors += 1
            if personalized and request.diversity_policy=='guarded':continue
        parts = {"quality": (candidate["quality"], config.quality_weight)}
        if content is not None:
            parts["content"] = ((content + 1) / 2, config.content_weight)
            if personalized and request.diversity_policy=='guarded':
                weight=request.personalized_content_weight
                parts={'content':((content+1)/2,weight),'quality':(candidate['quality'],1-weight)}
        total = sum(weight for _, weight in parts.values())
        weights = {key: weight / total for key, (_, weight) in parts.items()}
        score = sum(parts[key][0] * weight for key, weight in weights.items())
        reasons = []
        if content is not None:
            reasons.append("Xếp hạng theo độ tương đồng BGE-M3 với nhu cầu và sở thích khai báo")
        reasons.append("Điểm chất lượng Bayesian từ rating và số lượt đánh giá" if place["rating"] is not None
                       and place["review_count"] > 0 else "Chưa có đủ rating/lượt đánh giá; dùng mức chất lượng tham chiếu")
        item = {"place_id": place["place_id"], "name": place["name"], "place_type": place["place_type"],
                "city": place["city"], "score": score, "content_score": content, "intent_score": intent,
                "quality_score": candidate["quality"], "distance_km": candidate["distance"],
                "effective_weights": weights,
                "image_url": place["image_url"], "rating": place["rating"],
                "review_count": place["review_count"], "reasons": reasons}
        items.append((item, display_identity(place)))
    if missing_vectors:
        warnings.append(f"{missing_vectors} ứng viên chưa có vector đúng phiên bản; " +
            ('bỏ khỏi danh sách đa dạng hóa an toàn.' if personalized and request.diversity_policy=='guarded' else 'chỉ dùng điểm rating cho các mục này.'))
    selected, identities = [], set()
    suppressed = 0
    for item, identity in sorted(items, key=lambda pair: (
            -relevance_value(pair[0]) if personalized and request.diversity_policy=='guarded' else -pair[0]['score'],
            -pair[0]['score'],pair[0]['place_id'])):
        if identity in identities:
            suppressed += 1
            continue
        identities.add(identity)
        if len(selected) < (request.mmr_pool_size if personalized else request.limit):
            selected.append(item)
    if personalized:
        vectors = {c["place"]["place_id"]: service._vector(c["row"]) for c in candidates}
        pool = selected
        selected = rerank_with_policy(pool, vectors, request.limit, request)
        if request.refresh_variety:
            recent = service.store.recent_personalized(request.user_id, now.isoformat())
            selected, rotation = rotate_recommendations(pool, selected, vectors, request, recent)
            history_diagnostics.update(rotation)
            if rotation.get('rotation_relevance_guard_blocked'):
                warnings.append('Giữ danh sách phù hợp hiện tại vì các địa điểm mới sẽ làm giảm độ phù hợp vượt mức cho phép.')
            if rotation['rotation_applied'] and rotation['fresh_count'] < rotation['rotation_target']:
                warnings.append('Không đủ địa điểm mới phù hợp để đổi đủ 30% danh sách; một số kết quả được giữ lại.')
        for item in selected:
            item["reasons"].append('Cá nhân hóa từ hành vi + MMR' if history_diagnostics.get('history_available') else 'Đa dạng hóa kết quả bằng MMR')
    result = RecommendationResponse(
        request_id=str(uuid.uuid4()), user_id=request.user_id, total=len(selected),
        strategy=("personalized_mmr" if personalized else "content_rating") if profile is not None else ("rating_mmr_fallback" if personalized else "rating_fallback"),
        model_version=service.version, retrieval=retrieval, recommendations=selected,
        warnings=warnings, diagnostics={"mode": effective_mode, "requested_mode": request.mode,
            "selection_reason": ('history_present' if events else 'no_history') if request.mode == 'auto' else 'explicit_mode',
            "history_event_count": len(events), **history_diagnostics,
            **({'diversity_policy':request.diversity_policy,'mmr_relevance_tolerance':request.mmr_relevance_tolerance,
                'personalized_content_weight':request.personalized_content_weight} if personalized else {}),
            **({"mmr_lambda": request.mmr_lambda, "mmr_pool_size": request.mmr_pool_size,
                "mmr_relevance": "content + Bayesian rating", "similarity_scale": "[0,1]"} if personalized else {}),
            "interest_groups": len(profile.groups) if profile else 0,
            "candidate_count": len(candidates),
            **({'vector_retrieval':'bounded_qdrant_candidates','rating_prior_population':'active_catalog_sql_aggregate'} if remote else {}),
            "service_only_excluded": service_excluded, "same_name_suppressed": suppressed,
            "document_version": document_version(), "score_is_probability": False,
            "rating_source": "place.rating + place.review_count", "rating_prior_strength": config.prior_strength}
    ).model_dump(mode="json")
    if log:
        service.store.save_recommendation(result, now.isoformat())
    return result
