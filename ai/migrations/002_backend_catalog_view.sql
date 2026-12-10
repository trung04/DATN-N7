SET search_path TO ai_service,public;
CREATE OR REPLACE VIEW ai_service.places AS
WITH category AS (
 SELECT m.place_id,jsonb_agg(c.name ORDER BY c.name) AS names,string_agg(lower(c.name),' ') AS labels
 FROM public.place_category_mappings m JOIN public.place_categories c ON c.id=m.place_category_id
 WHERE m.deleted_at IS NULL AND c.deleted_at IS NULL GROUP BY m.place_id
), tag AS (
 SELECT m.place_id,jsonb_agg(t.name ORDER BY t.name) AS names FROM public.place_topics m
 JOIN public.topics t ON t.id=m.topic_id WHERE m.deleted_at IS NULL AND t.deleted_at IS NULL GROUP BY m.place_id
), photo AS (
 SELECT DISTINCT ON (p.place_id) p.place_id,i.image_url FROM public.place_images p
 JOIN public.images i ON i.id=p.image_id WHERE p.deleted_at IS NULL AND i.deleted_at IS NULL
 ORDER BY p.place_id,p.image_order,p.id
)
SELECT identity.ai_id AS id,
 (jsonb_build_object(
 'place_id',identity.ai_id,'name',p.name,'city',coalesce(p.city,''),
 'place_type',CASE WHEN c.labels ~ '(hotel|resort|villa|motel|homestay|khách sạn)' THEN 'Hotel'
   WHEN c.labels ~ '(restaurant|cafe|café|nhà hàng|ăn uống|quán ăn|quán cà phê)' THEN 'Restaurant' ELSE 'Attraction' END,
 'address',p.address,'latitude',p.latitude,'longitude',p.longitude,'description',p.description,
 'categories',coalesce(c.names,'[]'::jsonb),'tags',coalesce(t.names,'[]'::jsonb),
 'amenities',coalesce(to_jsonb(p.amenities),'[]'::jsonb),'travel_styles','[]'::jsonb,
 'rating',nullif(p.average_rating,0),'review_count',p.review_count,
 'budget',null,'family_friendly',null,'duration_minutes',p.estimated_visit_duration_minutes,
 'opening_hours',p.opening_times->>'display','weekly_opening_hours',
   CASE WHEN jsonb_typeof(p.opening_times->'weekly')='object' THEN
    (SELECT jsonb_object_agg(left(k,3),v) FROM jsonb_each(p.opening_times->'weekly') AS w(k,v)) ELSE NULL END,
 'suitable_time',null,'closed_days',p.opening_times->>'closed_days','review_summary',null,'image_url',photo.image_url,
 'image_urls',CASE WHEN photo.image_url IS NULL THEN '[]'::jsonb ELSE jsonb_build_array(photo.image_url) END,
 'best_visit_times',coalesce(to_jsonb(p.best_visit_times),'[]'::jsonb),
 'suitable_for',coalesce(to_jsonb(p.suitable_for),'[]'::jsonb),'price',reference_price.price,
 'contact',jsonb_build_object('phone',p.contact_phone,'website',p.contact_website),
 'source',p.source_provider,'data_status','ready','active',p.status='ACTIVE'
 ))::text AS data,e.vector,e.content_hash,e.model,coalesce(e.indexed,0) AS indexed
FROM public.places p
CROSS JOIN LATERAL (SELECT CASE WHEN p.source_provider='AI_CATALOG' THEN coalesce(p.provider_place_id,p.id::text) ELSE p.id::text END AS ai_id) identity
LEFT JOIN ai_service.place_embeddings e ON e.id=identity.ai_id
LEFT JOIN category c ON c.place_id=p.id LEFT JOIN tag t ON t.place_id=p.id LEFT JOIN photo ON photo.place_id=p.id
LEFT JOIN LATERAL (
 SELECT jsonb_build_object('is_free',r.min_price=0 AND r.max_price=0,'min_price',r.min_price,
  'max_price',r.max_price,'currency',r.currency) AS price FROM public.reference_prices r
 WHERE r.place_id=p.id AND r.deleted_at IS NULL
 AND (r.valid_from IS NULL OR r.valid_from<=CURRENT_DATE) AND (r.valid_until IS NULL OR r.valid_until>=CURRENT_DATE)
 ORDER BY CASE WHEN r.cost_type='ADMISSION' THEN 0 ELSE 1 END,r.valid_from DESC NULLS LAST,r.id LIMIT 1
) reference_price ON TRUE
WHERE p.deleted_at IS NULL;
