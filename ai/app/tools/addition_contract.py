"""Small model-facing addition contract; canonical fields reuse the existing planner."""
from typing import Literal
from pydantic import Field, model_validator
from app.modules.recommendation.schemas import Contract, Text


class AdditionArguments(Contract):
    kind: Literal['venue','experience'] = Field(description='venue inserts a named venue or one matching a place query; experience supplements trip interests and may rebalance optional stops.')
    place_name: Text | None = Field(None,description='Exact named venue explicitly supplied by the user, never a category/theme or invented venue.')
    query: str | None = Field(None,min_length=1,max_length=300,description='Place criteria for venue, or experience theme. Preserve negations and dietary requirements.')
    experiences: list[Text] = Field(default_factory=list,max_length=10,description='New interests only, not previously confirmed interests.')
    place_type: Literal['Attraction','Restaurant'] | None = Field(None,description='Restaurant for dining/food/vegetarian experiences; Attraction for sightseeing. Leave unknown type null.')
    day: int | None = Field(None,ge=1,le=14)
    apply: bool = Field(True,description='False only for explicit advice/proposal without applying.')
    preserve_existing_places: bool = False

    @model_validator(mode='after')
    def target(self):
        if self.kind=='experience':
            if self.place_name or not (self.experiences or self.query):raise ValueError('Experience needs themes, not a venue name')
        elif self.experiences or not (self.place_name or self.query):raise ValueError('Venue needs a name or query')
        return self

    def fields(self):
        themes=list(dict.fromkeys(self.experiences or ([self.query] if self.kind=='experience' else [])))
        return {k:v for k,v in {
            'add_text':self.place_name or self.query or ', '.join(themes),
            'addition_kind':self.kind,'addition_place_name':self.place_name,
            'addition_place_type':self.place_type,'preferences':themes or None,
            'modification_day':self.day,'auto_apply_addition':self.apply,
            'preserve_existing_places':self.preserve_existing_places,
        }.items() if v is not None}


def normalize_addition(fields):
    """Recover current-turn themes emitted as preferences; never copy old draft interests."""
    result=dict(fields)
    if not result.get('remove_text') and not result.get('replacement_query'):
        if not result.get('add_text') and result.get('preferences'):
            result['addition_kind']='experience'
            result['add_text']=', '.join(result['preferences'])
        if result.get('addition_place_name'):
            result['addition_kind']='venue'
            result['add_text']=result['addition_place_name']
    return result
