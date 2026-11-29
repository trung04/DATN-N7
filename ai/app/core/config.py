"""Single environment boundary. Secrets are never included in the Settings repr."""
import os
import math
from pathlib import Path
from dataclasses import dataclass, field
from dotenv import load_dotenv

PROJECT_ROOT=Path(__file__).resolve().parents[2]
def load_environment():
    load_dotenv(PROJECT_ROOT / ".env", override=False)
def env(name, default=None):
    return os.getenv(name,default)
load_environment()

@dataclass(frozen=True)
class Settings:
    model_name: str
    qdrant_url: str
    document_collection: str
    recommendation_collection: str
    vector_name: str
    database_backend: str
    database_url: str | None = field(repr=False)
    db_path: str
    api_key: str | None = field(repr=False)
    gemini_api_key: str | None = field(repr=False)
    gemini_model: str | None = None

    @classmethod
    def from_env(cls):
        backend=env('TRIP_BACKEND_URL')
        if backend:
            from urllib.parse import urlsplit
            parsed=urlsplit(backend)
            if parsed.scheme not in ('http','https') or not parsed.hostname or parsed.username or parsed.password or parsed.query or parsed.fragment or parsed.path not in ('','/'):
                raise ValueError('TRIP_BACKEND_URL must be an HTTP(S) origin without credentials')
        database_backend=env("AI_DATABASE_BACKEND","sqlite").strip().lower()
        if database_backend not in ("sqlite","postgres"):
            raise ValueError("AI_DATABASE_BACKEND must be sqlite or postgres")
        database_url=env("DATABASE_URL")
        if database_backend == "postgres" and not database_url:
            raise ValueError("DATABASE_URL is required when AI_DATABASE_BACKEND=postgres")
        service_key=env("RECOMMENDATION_API_KEY")
        if database_backend == "postgres" and not service_key:
            raise ValueError("RECOMMENDATION_API_KEY is required for remote PostgreSQL deployment")
        return cls(env("MODEL_NAME","BAAI/bge-m3"), env("QDRANT_URL","http://localhost:6333"),
            env("QDRANT_COLLECTION_NAME","documents_bge_m3"),env("RECOMMENDATION_COLLECTION","documents_bge_m3"),
            env("RECOMMENDATION_VECTOR_NAME","dense"),database_backend,database_url,
            env("RECOMMENDATION_DB_PATH","data/recommendation.sqlite3"),service_key,
            env("GEMINI_API_KEY"),env("GEMINI_MODEL"))

@dataclass(frozen=True)
class RankingConfig:
    content_weight: float = 0.60
    quality_weight: float = 0.20
    prior_strength: float = 50.0
    candidate_limit: int = 500
    max_interest_groups: int = 3

    def __post_init__(self):
        for name in ("content_weight", "quality_weight"):
            if not math.isfinite(getattr(self, name)) or getattr(self, name) < 0:
                raise ValueError(f"{name} phải hữu hạn và không âm")
        if not math.isfinite(self.prior_strength) or self.prior_strength <= 0:
            raise ValueError("prior_strength phải dương")
        if self.quality_weight <= 0:
            raise ValueError("quality_weight phải dương")
        if self.candidate_limit < 100:
            raise ValueError("candidate_limit >= 100")
        if not 1 <= self.max_interest_groups <= 10:
            raise ValueError("max_interest_groups phải trong [1,10]")

    @classmethod
    def from_env(cls):
        values = {}
        for name, field in cls.__dataclass_fields__.items():
            value = env("REC_" + name.upper())
            if value is not None:
                values[name] = int(value) if isinstance(field.default, int) else float(value)
        return cls(**values)
