"""Unit tests for BullMQ -> AI catalog-sync endpoint and direct PostgreSQL outbox polling worker."""
import os
import unittest
from datetime import datetime, timezone
from unittest.mock import MagicMock, patch
from fastapi.testclient import TestClient

from app.indexing.config import Config
from app.indexing.worker import IndexFailure, handle_poll
from app.main import create_app


class FakePollRepo:
    def __init__(self):
        self.finished = []
        self.retried = []

    @staticmethod
    def envelope(row):
        return {
            'schemaVersion': 1,
            'eventId': str(row['event_id']),
            'placeId': row['place_id'],
            'backendPlaceId': str(row['backend_place_id']),
            'revision': row['revision'],
            'operation': row['operation'],
            'occurredAt': row['created_at'].isoformat(),
        }

    def finish(self, eid, attempt, status, api_ms, result=None, error=None):
        self.finished.append((eid, attempt, status, error, result))

    def retry_poll(self, eid, attempt, delay_sec, api_ms, error):
        self.retried.append((eid, attempt, delay_sec, error))


class CatalogSyncAndPollTests(unittest.TestCase):
    def setUp(self):
        self.config = Config(
            database_url='postgresql://u:p@localhost:5432/ai',
            rabbit_url='',
            api_url='http://ai:9000',
            api_key='secret-key',
            max_attempts=3,
            retry_ms=5000,
            timeout=60,
        )
        self.row = {
            'event_id': '11111111-1111-4111-8111-111111111111',
            'place_id': '22222222-2222-4222-8222-222222222222',
            'backend_place_id': '22222222-2222-4222-8222-222222222222',
            'revision': 2,
            'operation': 'TEXT_UPSERT',
            'processing_attempts': 1,
            'created_at': datetime(2026, 12, 10, 12, 0, tzinfo=timezone.utc),
        }

    def test_poll_config_does_not_require_rabbitmq_url(self):
        with patch.dict(
            os.environ,
            {
                'INDEXING_DATABASE_URL': 'postgresql://u:p@localhost:5432/ai',
                'AI_SERVICE_API_KEY': 'secret-key',
                'INDEXING_AI_URL': 'http://ai:9000',
                'RABBITMQ_URL': '',
            },
            clear=False,
        ):
            cfg = Config.load(broker=False, require_api_key=True)
            self.assertEqual(cfg.api_url, 'http://ai:9000')
            self.assertEqual(cfg.rabbit_url, '')

    def test_handle_poll_marks_succeeded_on_valid_sync_response(self):
        repo = FakePollRepo()
        status = handle_poll(
            repo,
            self.config,
            7,
            self.row,
            invoke_fn=lambda _cfg, _ev: {'status': 'SUCCEEDED', 'revision': 2, 'timings_ms': {'QDRANT_WRITE': 5.0}},
        )
        self.assertEqual(status, 'SUCCEEDED')
        self.assertEqual(len(repo.finished), 1)
        self.assertEqual(repo.finished[0][2], 'SUCCEEDED')
        self.assertEqual(repo.retried, [])

    def test_handle_poll_schedules_retry_then_dead_on_exhaustion(self):
        repo = FakePollRepo()
        def fail(_cfg, _ev):
            raise IndexFailure('AI_HTTP_503', retryable=True)

        status1 = handle_poll(repo, self.config, 1, self.row, invoke_fn=fail)
        self.assertEqual(status1, 'RETRY')
        self.assertEqual(len(repo.retried), 1)
        self.assertEqual(repo.retried[0][3], 'AI_HTTP_503')

        exhausted = {**self.row, 'processing_attempts': 3}
        status2 = handle_poll(repo, self.config, 3, exhausted, invoke_fn=fail)
        self.assertEqual(status2, 'DEAD')
        self.assertEqual(repo.finished[0][2], 'DEAD')

    def test_catalog_sync_endpoint_delegates_to_standalone_store(self):
        with patch.dict(os.environ, {'RECOMMENDATION_API_KEY': 'test-key'}, clear=False):
            app = create_app(
                db_path=':memory:',
                embedding=MagicMock(model_name='m', device='cpu', dimensions=4),
                qdrant=MagicMock(),
                clip_embedding=MagicMock(model_name='clip', device='cpu', dimensions=4),
            )
            with TestClient(app) as client:
                mock_sync = MagicMock(return_value={
                    'status': 'ENQUEUED',
                    'place_id': '22222222-2222-4222-8222-222222222222',
                    'backend_place_id': '22222222-2222-4222-8222-222222222222',
                    'revision': 4,
                    'operation': 'TEXT_UPSERT',
                    'event_id': '11111111-1111-4111-8111-111111111111',
                })
                app.state.recommendation.store.sync_catalog_place = mock_sync
                payload = {
                    'backend_place_id': '22222222-2222-4222-8222-222222222222',
                    'revision': 4,
                    'operation': 'TEXT_UPSERT',
                    'place': {
                        'place_id': '22222222-2222-4222-8222-222222222222',
                        'name': 'Bãi biển Mỹ Khê',
                        'place_type': 'Attraction',
                        'city': 'Đà Nẵng',
                        'latitude': 16.059,
                        'longitude': 108.245,
                        'active': True,
                    },
                }
                resp = client.post('/api/v1/indexing/catalog-sync', json=payload, headers={'X-API-Key': 'test-key'})
                self.assertEqual(resp.status_code, 200, resp.text)
                self.assertEqual(resp.json()['status'], 'ENQUEUED')
                mock_sync.assert_called_once()


if __name__ == '__main__':
    unittest.main()
