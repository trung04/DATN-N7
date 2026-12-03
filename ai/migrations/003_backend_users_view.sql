SET search_path TO ai_service,public;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_class WHERE oid=to_regclass('ai_service.users') AND relkind='r') THEN
  INSERT INTO ai_service.legacy_archive(source_table,source_rowid,data)
   SELECT 'users',row_number() OVER (ORDER BY id),row_to_json(u)::text FROM ai_service.users u
   ON CONFLICT DO NOTHING;
  DROP TABLE ai_service.users;
 END IF;
END $$;
CREATE OR REPLACE VIEW ai_service.users AS
SELECT u.id::text AS id,coalesce((
 SELECT jsonb_agg(names.name ORDER BY names.name) FROM (
  SELECT c.name FROM public.travel_preference_categories p JOIN public.place_categories c ON c.id=p.place_category_id
  WHERE p.travel_preference_user_id=u.id AND p.deleted_at IS NULL AND c.deleted_at IS NULL
  UNION SELECT t.name FROM public.travel_preference_topics p JOIN public.topics t ON t.id=p.topic_id
  WHERE p.travel_preference_user_id=u.id AND p.deleted_at IS NULL AND t.deleted_at IS NULL
 ) names),'[]'::jsonb)::text AS preferences
FROM public.users u WHERE u.deleted_at IS NULL;
