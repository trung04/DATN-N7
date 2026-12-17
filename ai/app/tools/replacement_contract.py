"""Model arguments for replacing one existing itinerary stop."""
from pydantic import Field
from app.modules.recommendation.schemas import Contract

class ReplacementArguments(Contract):
    target: str = Field(min_length=1,max_length=300,description='Existing venue name or ordinal reference, never a new venue.')
    query: str = Field(min_length=1,max_length=300,description='Desired replacement name or criteria. A theme is a search query, never add_text.')
    day: int | None = Field(None,ge=1,le=14)
    apply: bool = True
    count: int | None = Field(None,ge=1,le=10,description='Exact number of new stops explicitly requested. Null means choose 1-3 feasible matching stops, never invent an exact count.')
    additional_requests: list[str] = Field(default_factory=list,max_length=5,description='Other actions in the same message, e.g. add hotels; do not silently execute or ignore them.')
