DROP TABLE IF EXISTS chat_turn_rate;
DROP TABLE IF EXISTS chat_turn_replays;
DROP TABLE IF EXISTS chat_turn_locks;
DROP TABLE IF EXISTS trip_preview_history;
ALTER TABLE trip_conversations DROP COLUMN IF EXISTS revision;
