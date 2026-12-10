"""Replay recorded real-LLM outputs through deterministic extraction, no API calls."""
import json,sys
from pathlib import Path
from types import SimpleNamespace
ROOT=Path(__file__).resolve().parents[1];sys.path.insert(0,str(ROOT))
from app.modules.trip_planner.requirement_extractor import RequirementExtractor
from app.modules.trip_planner.edit_references import resolve_fields
source=ROOT/'evaluation/planner-audit/llm-after.json';data=json.loads(source.read_text(encoding='utf-8'));cases=[]
corrected=ROOT/'evaluation/planner-audit/llm-after-holdout.json'
if corrected.exists():data['cases']=[row for row in data['cases'] if not row['test_id'].startswith('HOLD')]+json.loads(corrected.read_text(encoding='utf-8'))['cases']
for row in data['cases']:
 if row['status']=='BLOCKED':continue
 try:
  extracted=RequirementExtractor(SimpleNamespace(places=lambda:[])).extract(row['input'],row['initial_state']['draft'],fields_override=row['actual_requirements'])
  fields,_=resolve_fields(row['input'],extracted['fields'],None,[])
  matches={key:fields.get(key,extracted['draft'].get(key))==value for key,value in row['expected_requirements'].items()}
  cases.append({'test_id':row['test_id'],'expected_requirements':row['expected_requirements'],'raw_field_matches':row.get('field_matches',{}),'validated_field_matches':matches,'fields':fields})
 except Exception as error:cases.append({'test_id':row['test_id'],'error_type':type(error).__name__})
values=[v for row in cases for v in row.get('validated_field_matches',{}).values()]
report={'summary':{'selected_field_accuracy_after_deterministic_extraction':sum(values)/len(values) if values else None,'evaluated_fields':len(values),'additional_llm_calls':0,'note':'Only recorded selected-field recovery; not end-to-end task success or a broad generalization claim.'},'cases':cases}
(ROOT/'evaluation/planner-audit/llm-pipeline.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8');print(json.dumps(report['summary']))
