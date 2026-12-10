from app.core.config import env
from app.core.config import load_environment
import logging

from sentence_transformers import SentenceTransformer

logger=logging.getLogger(__name__)


class EmbeddingService:
    
    def __init__(self):
        load_environment()
        self.model_name = env(
           "MODEL_NAME","BAAI/bge-m3"
        )
        
        self.device =  "cpu"
        
        logger.info("Loading model %s on %s",self.model_name,self.device)
        
        self.model = SentenceTransformer(self.model_name, device=self.device)
        dimension_getter=getattr(self.model,"get_embedding_dimension",None) or self.model.get_sentence_embedding_dimension
        self.dimensions = dimension_getter()
        self.batch_size = int(env("BATCH_SIZE", 16))
        self.max_text_length = int(env("MAX_TEXT_LENGTH", 8000))
        from app.core.embedding_cache import EmbeddingCache
        self.text_cache=EmbeddingCache()
        
        logger.info("Model loaded; embedding dimensions=%s",self.dimensions)
     
    def _validate_text(self,text:str) -> str:
        text = text.strip()
        if not text:
            raise ValueError("Chuỗi văn bản không được rỗng.")
        if len(text)>self.max_text_length:
            raise ValueError(f"Chuỗi văn bản vượt quá độ dài tối đa {self.max_text_length} ký tự.")
        return text 
    
    def embed_text(self, text: str) -> list[float]:
        text = self._validate_text(text=text)
        def compute():
            return self.model.encode(text,normalize_embeddings=True,convert_to_numpy=True,show_progress_bar=False).tolist()
        return self.text_cache.get_or_compute(text,compute)
    
    def embed_batch(self, texts: list[str]) -> list[list[float]]:
        
        texts = [self._validate_text(text) for text in texts]
        embeddings = self.model.encode(texts, batch_size=self.batch_size, normalize_embeddings=True, convert_to_numpy=True)
        
        return embeddings.tolist()


MINILM_MODEL_NAME = "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2"

class MiniLMEmbeddingService:
    def __init__(self, device: str = "cpu"):
        self.model_name = MINILM_MODEL_NAME
        self.device = device
        logger.info("Loading lightweight model %s on %s", self.model_name, self.device)
        self.model = SentenceTransformer(self.model_name, device=self.device)
        dimension_getter = getattr(self.model, "get_embedding_dimension", None) or self.model.get_sentence_embedding_dimension
        self.dimensions = dimension_getter()
        self.batch_size = 32
        self.max_text_length = 8000
        logger.info("MiniLM model loaded; dimensions=%s", self.dimensions)

    def _validate_text(self, text: str) -> str:
        text = text.strip()
        if not text:
            raise ValueError("Chuỗi văn bản không được rỗng.")
        if len(text) > self.max_text_length:
            raise ValueError(f"Chuỗi văn bản vượt quá độ dài tối đa {self.max_text_length} ký tự.")
        return text

    def embed_text(self, text: str) -> list[float]:
        text = self._validate_text(text)
        embedding = self.model.encode(text, normalize_embeddings=True, convert_to_numpy=True)
        return embedding.tolist()

    def embed_batch(self, texts: list[str]) -> list[list[float]]:
        texts = [self._validate_text(t) for t in texts]
        embeddings = self.model.encode(texts, batch_size=self.batch_size, normalize_embeddings=True, convert_to_numpy=True)
        return embeddings.tolist()


_minilm_service_instance = None

def get_minilm_service(device: str = "cpu") -> MiniLMEmbeddingService:
    global _minilm_service_instance
    if _minilm_service_instance is None:
        _minilm_service_instance = MiniLMEmbeddingService(device=device)
    return _minilm_service_instance

       
        
        
