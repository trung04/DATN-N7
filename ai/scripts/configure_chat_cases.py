"""Declarative assertions; not production rules. Inputs come verbatim from supplied cases."""
import json
from pathlib import Path
p=Path(__file__).resolve().parents[1]/'evaluation/chat-orchestration/cases.json'
cases=json.loads(p.read_text(encoding='utf-8'))
base={'city':'Đà Nẵng','days':3,'start_date':'2026-12-01','preferences':['biển'],'party_size':2,'transport':'driving','daily_window':{'start':'09:00','end':'18:00'}}
for c in cases:
    n=int(c['id'][2:])
    for s in c['steps']:s['expect']={'forbid_tools':['optimize_trip','update_trip']}
    e=c['steps'][0]['expect']
    if n in list(range(31,41))+[42,43,44,76,77,78,79,80]:e.update(intents=['general_chat'],no_tools=True)
    if n in [38,39,40]:c['context']={'city':'Đà Nẵng','days':3}
    if n in [41,47]:e.update(intents=['place_search','recommendation'],any_tool=['semantic_search','recommend'])
    if n in [45,46]+list(range(51,71))+[71,72,73,74,75]:e.update(intents=['trip_planning'],no_tools=True)
    if n in [48,73,74]:e['intents']=['trip_planning','general_chat']
    if n==45:e['no_date']=True
    if n==48:e['fields']={'excluded_preferences':['biển']}
    if n==49:e['intents']=['travel_qa'];e.pop('no_tools',None)
    if n==50:e.update(intents=['place_search'],any_tool=['semantic_search'])
    if n==51:e['fields']={'city':'Đà Nẵng','days':3}
    if n==52:e['intents']=['trip_planning','general_chat']
    if n==53:e['clarify']=True;e['no_date']=True
    if n in [53,68,69]:e['no_fields']=['days']
    if n in [54,55,56]:e['fields']={'party_size':{54:2,55:4,56:1}[n]}
    if n in [57,70]:e['fields']={'daily_window':{'start':'09:00','end':'17:00' if n==57 else '18:00'}}
    if n in [58,59]:e['fields']={'transport':'driving' if n==58 else 'cycling'}
    if n==60:e['fields']={'city':'Đà Nẵng','days':3}
    if n==61:e['fields']={'start_date':'2026-11-25'}
    if n in [62,64,65,66,68,69]:e['clarify']=True
    if n in [64,65]:e['no_date']=True
    if n==63:e['fields']={'start_date':'2026-12-01','days':3}
    if n==67:e['fields']={'days':14}
    if n in [71,72,73]:c['context']={k:v for k,v in base.items() if k not in ['start_date','daily_window']}
    if n==71:e.update(fields={'city':'Nha Trang'},retain={'days':3,'party_size':2})
    if n==72:e.update(fields={'party_size':3},retain={'city':'Đà Nẵng','days':3})
    if n==73:e.update(preferences=['núi'],absent_preferences=['biển'])
    if n==74:e['preferences']=['biển','núi']
    if n==74:e['negative_interest']=True
    if n==75:e['answer_contains']=['4']
    if n in [77,78]:c['context']={'city':'Đà Nẵng','required_place_names':['Bà Nà Hills']}
    if n==78:
        e['intents']=['general_chat','travel_qa']
        e.pop('no_tools',None)
    if n==81:
        for s in c['steps'][:-1]:s['expect']={'intents':['trip_planning'],'no_tools':True}
        c['steps'][-1]['expect']={'intents':['trip_planning'],'fields':base,'any_tool':['optimize_trip']}
        c['steps'][-1]['expect']['fields']={k:v for k,v in base.items() if k!='party_size'}
        c['steps'][-1]['expect']['fields']['party_size']=1
        c['steps'][-1]['expect']['fields'].pop('preferences');c['steps'][-1]['expect']['preferences']=['biển','ẩm thực']
    if n==82:
        c['steps'][1]['expect']={'no_tools':True,'answer_contains':['25'],'retain':{'city':'Đà Nẵng','days':3}}
        c['steps'][-1]['expect']={'any_tool':['optimize_trip'],'fields':{'city':'Đà Nẵng','days':3,'start_date':'2026-12-01'}}
    if n==83:
        for s in c['steps']:s['expect']={'any_tool':['optimize_trip']}
        c['steps'][1]['expect']['fields']={'city':'Đà Lạt','days':3}
        c['steps'][2]['expect']['fields']={'city':'Đà Lạt','days':4}
        c['steps'][3]['expect'].update(preferences=['núi'],absent_preferences=['biển'])
        c['steps'][-1]['expect']['fields']={'city':'Đà Lạt','days':4,'transport':'cycling'}
    if n==84:
        for s in c['steps'][:-1]:s['expect']={'intents':['place_search','recommendation'],'any_tool':['semantic_search','recommend'],'forbid_tools':['optimize_trip']}
        c['steps'][-1]['expect']={'no_tools':True}
    if n==85:
        c['steps'][1]['expect']['fields']={'days':2}
        c['steps'][2]['expect']['fields']={'days':2,'party_size':2}
        c['steps'][-1]['expect'].update(fields={'transport':'walking'},retain={'city':'Đà Nẵng','days':2,'party_size':2})
p.write_text(json.dumps(cases,ensure_ascii=False,indent=2),encoding='utf-8')
