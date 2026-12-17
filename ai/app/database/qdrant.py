from app.core.config import env
from qdrant_client import QdrantClient
from urllib.parse import urlsplit


class QdrantService:
    def __init__(self):
        
        self.collection_name = env("QDRANT_COLLECTION_NAME","documents_bge_m3")

        if not self.collection_name:
            raise ValueError("Chưa cấu hình QDRANT_COLLECTION trong .env")

        url = env('QDRANT_URL', 'http://localhost:6333').strip()
        key = env('QDRANT_API_KEY', '').strip() or None
        parsed = urlsplit(url)
        if parsed.scheme not in ('http', 'https') or not parsed.hostname or parsed.username or parsed.password or parsed.query or parsed.fragment:
            raise ValueError('QDRANT_URL must be an HTTP(S) endpoint without credentials')
        if key and parsed.scheme != 'https':
            raise ValueError('Qdrant API key requires an HTTPS endpoint')
        self.client = QdrantClient(
            url = url,
            api_key = key,
            prefer_grpc = env('QDRANT_PREFER_GRPC', 'false').lower() == 'true',
            timeout = 30
        )

    def get_collection_info(self):
        info = self.client.get_collection(self.collection_name)

        return {
            "collection_name": self.collection_name,
            "status": info.status,
            "points_count": info.points_count,
            "vectors": info.config.params.vectors,
        }

    def close(self):
        self.client.close()
