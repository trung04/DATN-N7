import pytest
from app.database import qdrant


def test_cloud_api_key_is_passed_to_client(monkeypatch):
    monkeypatch.setenv('QDRANT_URL','https://cluster.example:6333')
    monkeypatch.setenv('QDRANT_API_KEY','test-only-token')
    captured = {}
    monkeypatch.setattr(qdrant,'QdrantClient',lambda **kwargs: captured.update(kwargs))
    qdrant.QdrantService()
    assert captured == {'url':'https://cluster.example:6333','api_key':'test-only-token','timeout':30}


def test_local_connection_still_works_without_key(monkeypatch):
    monkeypatch.setenv('QDRANT_URL','http://localhost:6333')
    monkeypatch.delenv('QDRANT_API_KEY',raising=False)
    captured = {}
    monkeypatch.setattr(qdrant,'QdrantClient',lambda **kwargs: captured.update(kwargs))
    qdrant.QdrantService()
    assert captured['api_key'] is None


def test_key_is_not_sent_over_plain_http(monkeypatch):
    monkeypatch.setenv('QDRANT_URL','http://cluster.example:6333')
    monkeypatch.setenv('QDRANT_API_KEY','test-only-token')
    with pytest.raises(ValueError,match='HTTPS'):
        qdrant.QdrantService()
