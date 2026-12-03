"""Compare live frontend proxy results with AI rank and PostgreSQL detail endpoints."""
import hashlib,json,uuid
from pathlib import Path
from urllib.request import Request,urlopen
from dotenv import dotenv_values

ROOT=Path(__file__).resolve().parents[2]
key=dotenv_values(ROOT/'.env')['AI_SERVICE_API_KEY']
rows=[]
def post(url,body,secret=False):
    request=Request(url,data=json.dumps(body).encode(),headers={'Content-Type':'application/json',**({'X-API-Key':key} if secret else {})})
    with urlopen(request,timeout=125) as response:return json.load(response)

for query in ['bãi biển đẹp','địa điểm tâm linh','cà phê']:
    for page in (1,2):
        be=post('http://127.0.0.1:8080/api/v1/ai/places/search',{'search':query,'city':'Đà Nẵng','page':page,'limit':5,'relevance':True,'sortBy':'name','sortOrder':'ASC'})
        ai=post('http://127.0.0.1:9002/api/v1/search/places',{'query':query,'method':'hybrid','filters':{'city':'Đà Nẵng'},'sort_by':'relevance','sort_order':'asc','offset':(page-1)*5,'limit':5},True)
        assert be['searchMode']=='semantic' and len(be['data'])==len(ai['results'])
        assert be['data'],'Expected actual hits for this smoke scenario'
        mapped=0
        for a,b in zip(ai['results'],be['data']):
            assert a['name']==b['name'] and uuid.UUID(b['id']).version==4
            with urlopen('http://127.0.0.1:8080/api/v1/places/'+b['id'],timeout=20) as response:assert json.load(response)['id']==b['id']
            mapped+=a['place_id']!=b['id']
        rows.append({'query':query,'page':page,'count':len(be['data']),'total':be['meta']['total'],'mapped_ids':mapped,'same_rank':True,'detail_links_valid':True})
        print(json.dumps(rows[-1],ensure_ascii=True),flush=True)
out=ROOT/'be/generated_files/semantic-search-live.json'
out.write_text(json.dumps({'cases':rows,'passed':len(rows),'scope':'Real frontend proxy, backend, AI hybrid retrieval and PostgreSQL. No LLM calls.'},ensure_ascii=False,indent=2),encoding='utf-8')
