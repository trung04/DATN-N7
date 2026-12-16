"""Reproducible search audit; frozen silver labels, description-only controlled retrieval.

No production DB/Qdrant writes, LLM calls, downloads, or ranking-dependent labels.
Run in the AI image with the existing Hugging Face cache and a mounted workspace.
"""
import argparse
import csv
import gc
import hashlib
import html
import json
import math
import os
import re
from pathlib import Path
import statistics
import sys
import time
import zipfile
from collections import Counter

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'ai'))
from evaluation.search120_queries import SIMPLE, MULTI, PARAPHRASE, CONCEPTS, label, has
from app.modules.search_evaluation.metrics import ranking_metrics


AUDITED_CONCEPTS = {**CONCEPTS, 'heritage': [
    'di tích', 'di sản', 'phố cổ', 'nhà cổ', 'làng cổ', 'công trình cổ', 'thành cổ',
    'cổ thành', 'cố đô', 'hoàng thành', 'đại nội', 'lăng tẩm', 'heritage', 'historic', 'ancient town',
]}


def factual_description(place):
    """Ignore the address clause in the generated catalog's first sentence.

    'Cafe X là quán cà phê tại Cầu Đôi, ...' describes a cafe, not a bridge.
    This is a source-template rule, independent of query wording or retrieval rank.
    """
    description = place.get('description') or ''
    prefix = place['name'] + ' là '
    if description.startswith(prefix):
        first, separator, rest = description[len(prefix):].partition('. ')
        first = re.split(r'\s+tại\s+', first, maxsplit=1)[0]
        return prefix + first + separator + rest
    return description


def catalog_label(query, place):
    structured = ' '.join([place['name'], *place.get('categories', []),
                           *place.get('tags', []), *place.get('amenities', [])])
    description = factual_description(place)
    strong, supported, evidence = [], [], {}
    for concept in query['criteria']:
        terms = AUDITED_CONCEPTS[concept]
        special = concept == 'cave' and place['name'].casefold().startswith('động ')
        strong.append(has(structured, terms) or special)
        supported.append(strong[-1] or has(description, terms))
        fields = {}
        for key in ('name', 'categories', 'tags', 'amenities', 'description'):
            value = description if key == 'description' else place.get(key)
            text = ' '.join(value) if isinstance(value, list) else value
            if text and (has(text, terms) or (special and key == 'name')):
                fields[key] = value
        evidence[concept] = fields
    if all(strong):
        return 3, 'all concepts in structured factual fields', evidence
    if all(supported):
        return 2, 'all concepts supported, including description without address clause', evidence
    if any(supported):
        return 1, 'some mandatory concepts only', evidence
    return 0, 'no catalog evidence; unknown is not proof of real-world absence', evidence


def readjsonl(path):
    return [json.loads(line) for line in path.read_text(encoding='utf-8').splitlines() if line.strip()]


def save(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2), encoding='utf-8')


def jsonl(path, rows):
    path.write_text(''.join(json.dumps(r, ensure_ascii=False) + '\n' for r in rows), encoding='utf-8')


def table(path, rows):
    if not rows:
        return
    with path.open('w', encoding='utf-8-sig', newline='') as f:
        writer = csv.DictWriter(f, list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)


def independent_metrics(ids, grades, k):
    """Independent reference implementation used to reconcile every result."""
    relevant = sum(g >= 2 for g in grades.values())
    hits = sum(grades.get(pid, 0) >= 2 for pid in ids[:k])
    reciprocal = 0.
    gains = []
    for i, pid in enumerate(ids[:k]):
        grade = grades.get(pid, 0)
        gains.append((2 ** grade - 1) / math.log2(i + 2))
        if not reciprocal and grade >= 2:
            reciprocal = 1 / (i + 1)
    ideal = sum((2 ** g - 1) / math.log2(i + 2)
                for i, g in enumerate(sorted(grades.values(), reverse=True)[:k]))
    return dict(precision=hits / k, recall=hits / relevant if relevant else None,
                mrr=reciprocal if relevant else None, ndcg=sum(gains) / ideal if ideal else None)


def reconcile(ids, grades, k):
    result = ranking_metrics(ids, grades, k)
    reference = independent_metrics(ids, grades, k)
    for metric, value in reference.items():
        assert result[metric] == value or (value is not None and abs(result[metric] - value) < 1e-12)
    return result


def prepare(source, out):
    catalog = readjsonl(source / 'catalog.jsonl')
    assert len(catalog) == len({p['place_id'] for p in catalog})
    old_queries = readjsonl(source / 'search-queries.jsonl')
    old_runs = readjsonl(source / 'search-runs.jsonl')
    old_grades = {}
    with (source / 'search-judgments.csv').open(encoding='utf-8-sig') as f:
        for row in csv.DictReader(f):
            old_grades.setdefault(row['query_id'], {})[row['place_id']] = int(row['grade'])
    audit = []
    for q in old_queries:
        grades = old_grades[q['query_id']]
        count = sum(g >= 2 for g in grades.values())
        audit.append(dict(query_id=q['query_id'], category=q['category'], query=q['query'],
                          city=q['filters']['city'], relevant_total=count,
                          **{f'oracle_precision_{k}': min(count, k) / k for k in (5, 10, 20)}))
    table(out / 'old-query-audit.csv', audit)
    old_summary = []
    for method in ('bm25', 'bge', 'hybrid'):
        rows = [r for r in old_runs if r['method'] == method and r['status'] == 'OK']
        for r in rows:
            for k in (5, 10, 20):
                checked = reconcile(r['ids'], old_grades[r['case_id']], k)
                for metric in ('precision', 'recall', 'mrr', 'ndcg'):
                    previous = r['metrics'][str(k)][metric]
                    assert checked[metric] == previous or (previous is not None and checked[metric] is not None and abs(checked[metric]-previous) < 1e-12)
        for scope in ('all_120', 'answerable_98', 'discovery_only'):
            accepted = {q['query_id'] for q in old_queries if
                        scope == 'all_120' or (scope == 'answerable_98' and q['relevant_total'] > 0)
                        or (scope == 'discovery_only' and q['category'] in ('simple', 'multi', 'paraphrase') and q['relevant_total'] > 0)}
            selected = [r for r in rows if r['case_id'] in accepted]
            for k in (5, 10, 20):
                row = dict(method=method, scope=scope, k=k, queries=len(selected))
                for metric in ('precision', 'recall', 'mrr', 'ndcg'):
                    values = [r['metrics'][str(k)][metric] for r in selected if r['metrics'][str(k)][metric] is not None]
                    row[metric] = statistics.mean(values) if values else None
                    row[metric + '_denominator'] = len(values)
                old_summary.append(row)
    table(out / 'old-metrics-reconciled.csv', old_summary)
    # Fixed coverage-based design. Never inspect ranking outputs to select topics.
    # 15 supported single needs x two phrasings + 10 supported conjunctions per city.
    queries = []
    for city in ('Đà Nẵng', 'Hội An', 'Huế'):
        scopes = {kind: [p for p in catalog if p['city'] == city and p['place_type'] == kind and p.get('active', True)]
                  for kind in ('Attraction', 'Restaurant', 'Hotel')}
        supported = []
        for i, (_, kind, concepts) in enumerate(SIMPLE):
            count = sum(catalog_label({'criteria': concepts}, p)[0] >= 2 for p in scopes[kind])
            if count:
                supported.append(i)
        # Round-robin venue types; stable order hashes, not relevance counts or scores.
        choices = {kind: sorted([i for i in supported if SIMPLE[i][1] == kind],
                                key=lambda i: hashlib.sha256(f'{city}:single:{i}'.encode()).hexdigest())
                   for kind in scopes}
        selected = []
        while len(selected) < 15:
            for kind in scopes:
                if choices[kind] and len(selected) < 15:
                    selected.append(choices[kind].pop(0))
        candidates = []
        for i, (_, kind, concepts) in enumerate(MULTI):
            if any(catalog_label({'criteria': concepts}, p)[0] >= 2 for p in scopes[kind]):
                candidates.append(i)
        candidates.sort(key=lambda i: hashlib.sha256(f'{city}:multi:{i}'.encode()).hexdigest())
        assert len(candidates) >= 10
        specs = [(f'{city}-S{i:02d}', category, spec) for i in selected for category, spec in
                 (('direct', SIMPLE[i]), ('paraphrase', PARAPHRASE[i]))]
        specs += [(f'{city}-M{i:02d}', 'multi', MULTI[i]) for i in candidates[:10]]
        for family, category, (text, kind, concepts) in specs:
            split = 'validation' if int(hashlib.sha256(family.encode()).hexdigest()[:8], 16) % 5 == 0 else 'test'
            queries.append(dict(query_id=f'D{len(queries) + 1:03d}', query=f'{text} tại {city}',
                                family=family, category=category, criteria=concepts, target_name=None,
                                filters=dict(city=city, place_type=kind), split=split))
    assert len(queries) == 120
    qrels = {}
    with (out / 'judgments.csv').open('w', encoding='utf-8-sig', newline='') as f:
        writer = csv.writer(f)
        writer.writerow(['query_id', 'place_id', 'grade', 'source', 'evidence'])
        for q in queries:
            grades = {}
            for p in catalog:
                if p['city'] != q['filters']['city'] or p['place_type'] != q['filters']['place_type'] or not p.get('active', True):
                    continue
                grade, reason, evidence = catalog_label(q, p)
                grades[p['place_id']] = grade
                writer.writerow([q['query_id'], p['place_id'], grade, reason, json.dumps(evidence, ensure_ascii=False)])
            qrels[q['query_id']] = grades
            q['relevant_total'] = sum(g >= 2 for g in grades.values())
            q['judged_total'] = len(grades)
            assert q['relevant_total'] > 0
    jsonl(out / 'queries.jsonl', queries)
    table(out / 'queries.csv', [{**q, 'filters': json.dumps(q['filters'], ensure_ascii=False), 'criteria': ', '.join(q['criteria'])} for q in queries])
    # Old stress queries remain intact, with their original judgments, reported separately.
    jsonl(out / 'stress-queries.jsonl', [q for q in old_queries if q['category'] in ('entity', 'noisy', 'no_evidence') or not q['relevant_total']])
    manifest = dict(version='search-discovery-v4', catalog_count=len(catalog),
                    catalog_sha256=hashlib.sha256((source / 'catalog.jsonl').read_bytes()).hexdigest(),
                    query_count=len(queries), query_sha256=hashlib.sha256((out / 'queries.jsonl').read_bytes()).hexdigest(),
                    judgments_sha256=hashlib.sha256((out / 'judgments.csv').read_bytes()).hexdigest(),
                    city_counts=dict(Counter(q['filters']['city'] for q in queries)),
                    groups=dict(Counter(q['category'] for q in queries)), label_type='SILVER; not human adjudicated',
                    relevant_grade=2, ranking_protocol='Exact cosine and BM25 over description only; same eligible candidates',
                    rrf_c=60, rrf_candidate_depth=100,
                    label_corrections=['Exclude first-sentence generated address clause from evidence', 'Replace bare cổ with unambiguous heritage phrases'],
                    selection='Fixed hash and venue-type round-robin among supported needs, before retrieval; no quality-threshold selection',
                    note='A new task-specific benchmark, not a model improvement over the earlier mixed-task benchmark.',
                    corpus_change='7599 canonical places, compared with 6261 in the historical report; tables are not directly comparable.',
                    old_query_count=len(old_queries), old_no_relevant=sum(a['relevant_total'] == 0 for a in audit),
                    old_oracle_precision={str(k): statistics.mean(a[f'oracle_precision_{k}'] for a in audit) for k in (5, 10, 20)},
                    new_oracle_precision={str(k): statistics.mean(min(q['relevant_total'], k) / k for q in queries) for k in (5, 10, 20)})
    save(out / 'manifest.json', manifest)
    return catalog, queries, qrels


def run(source, out, catalog, queries, qrels, cache_dir=None):
    import numpy as np
    import torch
    from sentence_transformers import SentenceTransformer
    from app.modules.semantic_search.text_search import bm25
    torch.set_num_threads(4)
    if torch.get_num_interop_threads() != 1:
        torch.set_num_interop_threads(1)
    os.environ['HF_HUB_OFFLINE'] = '1'
    os.environ['TRANSFORMERS_OFFLINE'] = '1'
    ids = [p['place_id'] for p in catalog]
    descriptions = [p['description'] for p in catalog]
    text_hash = hashlib.sha256(json.dumps(list(zip(ids, descriptions)), ensure_ascii=False).encode()).hexdigest()
    model_matrices = {}
    query_matrices = {}
    for key, name in (('minilm', 'sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2'), ('bge', 'BAAI/bge-m3')):
        print(f'MODEL {key}: using cached weights only', flush=True)
        model = SentenceTransformer(name, device='cpu', local_files_only=True)
        cache = (cache_dir or out) / f'{key}-vectors.npz'
        if cache.exists():
            data = np.load(cache)
            assert str(data['text_hash']) == text_hash
            matrix = data['vectors']
        else:
            if key == 'bge':
                snapshot = np.load(source / 'vectors.npz')
                existing = dict(zip(snapshot['ids'].tolist(), snapshot['vectors']))
                missing = [i for i, pid in enumerate(ids) if pid not in existing]
                matrix = np.zeros((len(ids), 1024), dtype=np.float32)
                for i, pid in enumerate(ids):
                    if pid in existing:
                        matrix[i] = existing[pid]
                print(f'BGE snapshot reuse={len(ids)-len(missing)}; offline-only missing repair={len(missing)}; no Qdrant writes', flush=True)
                if missing:
                    matrix[missing] = model.encode([descriptions[i] for i in missing], batch_size=8, normalize_embeddings=True, show_progress_bar=False)
                save(out / 'offline-vector-repair.json', dict(ids=[ids[i] for i in missing], production_writes=0))
            else:
                order = sorted(range(len(ids)), key=lambda i: len(descriptions[i]))
                chunks = []
                for start in range(0, len(order), 256):
                    chunk = order[start:start+256]
                    chunks.append(model.encode([descriptions[i] for i in chunk], batch_size=32, normalize_embeddings=True, show_progress_bar=False))
                    print(f'MiniLM descriptions {min(start+256, len(ids))}/{len(ids)}', flush=True)
                matrix = np.zeros((len(ids), chunks[0].shape[1]), dtype=np.float32)
                matrix[order] = np.concatenate(chunks)
            np.savez_compressed(cache, ids=np.array(ids), vectors=matrix, text_hash=np.array(text_hash))
        assert np.isfinite(matrix).all() and np.allclose(np.linalg.norm(matrix, axis=1), 1, atol=2e-4)
        model_matrices[key] = matrix
        started = time.perf_counter()
        query_matrices[key] = model.encode([q['query'] for q in queries], batch_size=16, normalize_embeddings=True, show_progress_bar=False)
        save(out / f'{key}-query-encoding.json', dict(total_ms=(time.perf_counter()-started)*1000, queries=len(queries), max_seq_length=model.max_seq_length))
        del model
        gc.collect()
    runs = []
    for qi, q in enumerate(queries):
        scope = [i for i, p in enumerate(catalog) if p['place_id'] in qrels[q['query_id']]]
        local_ids = [ids[i] for i in scope]
        orderings = {}
        tick = time.perf_counter()
        lexical = bm25(q['query'], [descriptions[i] for i in scope])
        orderings['bm25'] = sorted([j for j, score in enumerate(lexical) if score > 0], key=lambda j: (-lexical[j], local_ids[j]))
        retrieval_ms = {'bm25': (time.perf_counter()-tick)*1000}
        for key in ('minilm', 'bge'):
            tick = time.perf_counter()
            scores = model_matrices[key][scope] @ query_matrices[key][qi]
            orderings[key] = sorted(range(len(scope)), key=lambda j: (-float(scores[j]), local_ids[j]))
            retrieval_ms[key] = (time.perf_counter()-tick)*1000
        tick = time.perf_counter()
        rrf = Counter()
        for key in ('bm25', 'bge'):
            for rank, j in enumerate(orderings[key][:100], 1):
                rrf[j] += 1/(60+rank)
        orderings['hybrid'] = sorted(rrf, key=lambda j: (-rrf[j], local_ids[j]))
        retrieval_ms['hybrid'] = retrieval_ms['bm25'] + retrieval_ms['bge'] + (time.perf_counter()-tick)*1000
        for method, ordering in orderings.items():
            ranked = [local_ids[j] for j in ordering[:20]]
            runs.append(dict(query_id=q['query_id'], method=method, category=q['category'], split=q['split'], ids=ranked,
                             metrics={str(k): reconcile(ranked, qrels[q['query_id']], k) for k in (5, 10, 20)},
                             retrieval_only_ms=retrieval_ms[method]))
        print(f'RANK {qi+1}/120 {q["query_id"]} ({q["category"]})', flush=True)
    jsonl(out / 'runs.jsonl', runs)
    summary = []
    for method in ('minilm', 'bge', 'bm25', 'hybrid'):
        for split in ('all', 'test', 'validation'):
            rows = [r for r in runs if r['method'] == method and (split == 'all' or r['split'] == split)]
            for k in (5, 10, 20):
                values = {m: [r['metrics'][str(k)][m] for r in rows if r['metrics'][str(k)][m] is not None]
                          for m in ('precision', 'recall', 'mrr', 'ndcg')}
                summary.append(dict(method=method, split=split, k=k, queries=len(rows),
                                    **{m: statistics.mean(v) if v else None for m, v in values.items()},
                                    **{m+'_denominator': len(v) for m, v in values.items()}))
    table(out / 'metrics.csv', summary)
    save(out / 'summary.json', summary)
    top_rows = []
    byid = {p['place_id']: p for p in catalog}
    for r in runs:
        for rank, pid in enumerate(r['ids'], 1):
            top_rows.append(dict(query_id=r['query_id'], method=r['method'], rank=rank, place_id=pid,
                                 name=byid[pid]['name'], grade=qrels[r['query_id']][pid], description=byid[pid]['description']))
    table(out / 'ranked-results.csv', top_rows)
    print('COMPLETE '+json.dumps([r for r in summary if r['split']=='all'], ensure_ascii=False), flush=True)


def report(out):
    manifest = json.loads((out/'manifest.json').read_text(encoding='utf-8'))
    summary = json.loads((out/'summary.json').read_text(encoding='utf-8'))
    queries = readjsonl(out/'queries.jsonl')
    labels = Counter()
    with (out/'judgments.csv').open(encoding='utf-8-sig') as f:
        for row in csv.DictReader(f):
            labels[int(row['grade'])] += 1
    names = {'minilm': 'Multilingual MiniLM', 'bge': 'BGE-M3 / Dense Search', 'bm25': 'BM25', 'hybrid': 'Hybrid BM25 + BGE-M3 (RRF)'}
    def markdown_table(rows):
        lines = ['| Phương pháp | K | Precision@K | Recall@K | MRR@K | nDCG@K |',
                 '|---|---:|---:|---:|---:|---:|']
        for r in rows:
            lines.append('| '+names[r['method']]+' | '+str(r['k'])+' | '+' | '.join(f"{r[m]:.4f}" for m in ('precision','recall','mrr','ndcg'))+' |')
        return '\n'.join(lines)
    all_rows = [r for r in summary if r['split']=='all']
    model_rows = [r for r in all_rows if r['method'] in ('minilm','bge')]
    search_rows = sorted([r for r in all_rows if r['method'] in ('bm25','bge','hybrid')], key=lambda r:(r['k'],('bm25','bge','hybrid').index(r['method'])))
    text = f'''# Đánh giá Search trên catalog hiện tại — kết quả thực chạy

## Thiết kế và phạm vi

- Catalog cố định: **{manifest['catalog_count']:,} địa điểm**; mỗi truy vấn lọc thành phố và loại hình trước khi xếp hạng. Không phải mỗi truy vấn đều tìm trên toàn bộ 7.599 điểm bỏ qua bộ lọc.
- Bộ chính: **120 truy vấn khám phá** — 45 câu trực tiếp, 45 câu diễn đạt lại và 30 câu nhiều điều kiện. Mỗi thành phố Đà Nẵng, Hội An, Huế có 40 câu.
- {sum(q['relevant_total']<20 for q in queries)} câu có dưới 20 đáp án liên quan; không loại ca ít đáp án để tăng Precision. Có {len(labels)} mức nhãn, tổng **{sum(labels.values()):,} cặp truy vấn–địa điểm** được chấm trong phạm vi bộ lọc; ngoài phạm vi là không hợp lệ.
- Chọn nhu cầu có bằng chứng trong catalog, dùng thứ tự hash cố định và luân phiên loại hình; không dùng xếp hạng để chọn câu hỏi hay gán nhãn. Các cặp diễn đạt cùng nhu cầu nằm cùng split: {sum(q['split']=='test' for q in queries)} test, {sum(q['split']=='validation' for q in queries)} validation. Không tối ưu tham số trên hai tập này.
- Nhãn **silver tự động**, chưa được người độc lập thẩm định. Nhãn 3: đủ khái niệm trong trường cấu trúc; 2: đủ khi bổ sung mô tả; 1: chỉ một phần yêu cầu bắt buộc; 0: chưa có bằng chứng. Nhãn không chứng minh sự thật bên ngoài catalog.

## Sửa vấn đề đo lường và nhãn

1. Bộ hỗn hợp trước có 22/120 câu không có nhãn liên quan và 30 câu tìm đúng tên/biến thể tên, thường chỉ có 1–2 đáp án. Trần Precision@10 toàn bộ bộ trước là **47,00%**, kể cả xếp hạng hoàn hảo. Không thể dùng bộ này để kỳ vọng Precision@10 gần 100%.
2. Địa chỉ bị tính thành bằng chứng: ví dụ quán ở Cầu Đôi bị coi là cây cầu, Cổ Cò bị coi là di tích cổ. Bộ mới bỏ đoạn địa chỉ trong câu mô tả sinh theo mẫu, đồng thời thay từ “cổ” đơn lẻ bằng các cụm di sản rõ nghĩa. Quy tắc áp dụng cho mọi địa điểm, không phụ thuộc kết quả model.
3. Precision chia K; Recall chia toàn bộ nhãn liên quan >=2; MRR là nghịch đảo hạng liên quan đầu tiên; nDCG dùng gain 2^grade−1. Đã tính đối chứng bằng triển khai độc lập cho từng kết quả và K. Không đổi mẫu số để tăng điểm.
4. Bộ cũ được giữ nguyên trong old-query-audit.csv và old-metrics-reconciled.csv, kèm mẫu số từng chỉ số. Các ca tìm tên và thiếu bằng chứng được giữ trong stress-queries.jsonl. Không tuyên bố đã chạy lại nhóm stress bằng quy tắc nhãn mới.

## Điều kiện so sánh công bằng

Các phương pháp trong bảng dưới dùng cùng **mô tả địa điểm**, cùng bộ lọc, ID, nhãn và tập ứng viên. MiniLM và BGE-M3 dùng cosine chính xác trên vector chuẩn hóa. BM25 k1=1.2, b=0.75. Hybrid hợp nhất Top-100 từ mỗi nhánh bằng RRF, c=60; không thêm Rating hoặc MMR, không tăng hạng tên bằng quy tắc phụ.

Đây là **benchmark offline có kiểm soát**, không phải số đo trực tiếp endpoint Qdrant Cloud. Production hiện dùng cách ghép văn bản BM25 riêng và Hybrid khác nhau; bảng này chủ động loại yếu tố gây nhiễu đó. Chưa thay đổi mặc định production.

BGE tái sử dụng 7.582 vector description-v1; hash mô tả và model đã đối chiếu Cloud bằng đọc payload. 17 vector thiếu/sai phiên bản được tính riêng cho benchmark để hai model có đủ cùng ứng viên, **không ghi lên Qdrant**. MiniLM dùng đúng model paraphrase-multilingual-MiniLM-L12-v2. Không tải model, không gọi LLM, Mapbox hay ghi database.

Giới hạn chuỗi theo cấu hình model: MiniLM 128 token, BGE-M3 8.192 token. Mô tả dài có thể bị MiniLM cắt ngắn; chưa thử thay cấu hình để tối ưu MiniLM. Các thời gian retrieval_only_ms trong log chỉ là chấm điểm offline, không phải latency end-to-end.

Đối chứng bổ sung `old-controlled/` chạy lại toàn bộ bộ hỗn hợp cũ với cùng bốn phương pháp và đầu vào mô tả. Giữ nguyên nhãn cũ ở đối chứng này để phân biệt ảnh hưởng của thiết kế benchmark với ảnh hưởng thuật toán; không dùng kết quả đó làm nhãn cho bộ mới.

## Bảng 2.3 — Mô hình trích xuất đặc trưng (toàn bộ 120 câu)

{markdown_table(model_rows)}

## Bảng 2.4 — Phương án tìm kiếm (toàn bộ 120 câu)

{markdown_table(search_rows)}

## Giới hạn diễn giải

Không so trực tiếp bảng mới với bảng lịch sử trên 6.261 địa điểm: dữ liệu, kịch bản, nhãn và văn bản đầu vào đã thay đổi. Điểm tăng sau đổi bộ đánh giá **không phải bằng chứng model được cải thiện**. Xem metrics.csv để lấy bảng test riêng và validation riêng; không gọi kết quả toàn bộ 120 câu là kết quả holdout 120 câu.

Những truy vấn rộng có nhiều đáp án thì Recall@K thấp là bình thường: K=10 không thể thu đủ hàng trăm đáp án liên quan. Ngược lại, nhu cầu chỉ có một đáp án có Precision@10 tối đa 0,1. Trần Precision trung bình của bộ mới: K5={manifest['new_oracle_precision']['5']:.4f}, K10={manifest['new_oracle_precision']['10']:.4f}, K20={manifest['new_oracle_precision']['20']:.4f}. Chưa có đánh giá con người; nhãn từ vựng vẫn có thể thiên vị BM25 và bỏ sót cách diễn đạt khác.

## Tái lập

`python ai/scripts/audit_search_benchmark.py` trong môi trường AI có sẵn model cache. Hash catalog, truy vấn và nhãn nằm trong manifest.json. runs.jsonl chứa ID xếp hạng và chỉ số từng câu; ranked-results.csv có tên, mô tả và nhãn để rà thủ công. Các cache vector trong thư mục này chỉ phục vụ đánh giá, không phải chỉ mục runtime.
'''
    (out/'BAO_CAO_SEARCH.md').write_text(text, encoding='utf-8')
    def html_table(rows):
        header = '<tr><th>Phương pháp</th><th>K</th><th>Precision</th><th>Recall</th><th>MRR</th><th>nDCG</th></tr>'
        return '<table>'+header+''.join('<tr><td>'+html.escape(names[r['method']])+'</td><td>'+str(r['k'])+'</td>'+''.join(f'<td>{r[m]:.4f}</td>' for m in ('precision','recall','mrr','ndcg'))+'</tr>' for r in rows)+'</table>'
    (out/'Bao_cao_Search.html').write_text('<!doctype html><html lang="vi"><meta charset="utf-8"><title>Đánh giá Search</title><style>body{font:16px Arial;max-width:1100px;margin:40px auto;color:#183a36}table{border-collapse:collapse;width:100%;margin:24px 0}td,th{padding:12px;border:1px solid #ccd9d6;text-align:right}td:first-child,th:first-child{text-align:left}th{background:#1c6b5a;color:white}pre{white-space:pre-wrap;font:15px/1.65 Arial;background:#f4f7f5;padding:24px}</style><h1>Search — 7.599 địa điểm, 120 truy vấn</h1><p>Benchmark offline, mô tả là đầu vào chung; nhãn silver chưa được thẩm định độc lập.</p><h2>Bảng 2.3</h2>'+html_table(model_rows)+'<h2>Bảng 2.4</h2>'+html_table(search_rows)+'<h2>Phương pháp và giới hạn</h2><pre>'+html.escape(text)+'</pre></html>', encoding='utf-8')
    whitelist = ['manifest.json','queries.jsonl','queries.csv','judgments.csv','runs.jsonl','metrics.csv','summary.json',
                 'ranked-results.csv','old-query-audit.csv','old-metrics-reconciled.csv','stress-queries.jsonl',
                 'offline-vector-repair.json','verified-hashes.json','BAO_CAO_SEARCH.md','Bao_cao_Search.html',
                 'old-controlled/summary.json','old-controlled/metrics.csv','old-controlled/runs.jsonl']
    with zipfile.ZipFile(out/'Bo_danh_gia_Search.zip','w',zipfile.ZIP_DEFLATED) as z:
        for name in whitelist:
            if (out/name).exists():
                z.write(out/name, name)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', default=str(ROOT/'outputs/evaluation-v3-7599'))
    parser.add_argument('--output', default=str(ROOT/'outputs/search-audit-v4'))
    parser.add_argument('--prepare-only', action='store_true')
    parser.add_argument('--compare-old', action='store_true', help='Also run the original mixed 120 queries with identical controlled retrieval')
    parser.add_argument('--old-only', action='store_true', help='Resume just the old controlled comparison after the new benchmark completed')
    args = parser.parse_args()
    source, out = Path(args.source), Path(args.output)
    out.mkdir(parents=True, exist_ok=True)
    (out/'.gitignore').write_text('*\n')
    catalog, queries, grades = prepare(source, out)
    if not args.prepare_only:
        if not args.old_only:
            run(source, out, catalog, queries, grades)
        if args.compare_old or args.old_only:
            old_out = out / 'old-controlled'
            old_out.mkdir(exist_ok=True)
            old_queries = readjsonl(source / 'search-queries.jsonl')
            old_grades = {}
            with (source/'search-judgments.csv').open(encoding='utf-8-sig') as f:
                for row in csv.DictReader(f):
                    old_grades.setdefault(row['query_id'], {})[row['place_id']] = int(row['grade'])
            run(source, old_out, catalog, old_queries, old_grades, cache_dir=out)
        report(out)
