"""Select the indexed text without changing the BM25 factual document."""
from app.core.config import env
from .place_document import DOCUMENT_VERSION, clean_text, place_document, validate_encoding


def document_version():
    mode = env('AI_EMBEDDING_TEXT', 'facts')
    if mode not in ('facts', 'description'):
        raise ValueError('AI_EMBEDDING_TEXT must be facts or description')
    return 'description-v1' if mode == 'description' else DOCUMENT_VERSION


def embedding_document(place, max_length=8000):
    if document_version() != 'description-v1':
        return place_document(place, max_length)
    text = validate_encoding(clean_text(place.get('description') or ''))
    if not text:
        raise ValueError('Description-only indexing requires a nonempty description')
    if len(text) > max_length:
        raise ValueError('Description exceeds embedding text limit; refusing silent truncation')
    return text
