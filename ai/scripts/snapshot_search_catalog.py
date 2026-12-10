"""Read-only snapshot of the running AI catalog. Never prints credentials."""
import concurrent.futures
import hashlib
import json
import os
from collections import Counter
from pathlib import Path
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'ai/evaluation/datasets/place-search-v2-120'

def api(path, body=None):
    from dotenv import dotenv_values
    settings = dotenv_values(ROOT / '.env')
    key = os.getenv('AI_SERVICE_API_KEY') or settings.get('AI_SERVICE_API_KEY') or settings.get('RECOMMENDATION_API_KEY')
    headers = {'Content-Type': 'application/json'}
    if key: headers['X-API-Key'] = key
    req = Request('http://127.0.0.1:9002' + path, headers=headers,
                  data=None if body is None else json.dumps(body).encode())
    with urlopen(req, timeout=180) as response: return json.load(response)

def main():
    first = api('/api/v1/places?limit=100&offset=0')
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        pages = list(pool.map(lambda offset: api(f'/api/v1/places?limit=100&offset={offset}'), range(100, first['total'], 100)))
    rows = first['items'] + [p for page in pages for p in page['items']]
    assert all(page['total'] == first['total'] for page in pages)
    assert len(rows) == len({p['place_id'] for p in rows}) == first['total']
    rows.sort(key=lambda p: p['place_id'])
    OUT.mkdir(parents=True, exist_ok=True)
    raw = ''.join(json.dumps(p, ensure_ascii=False, sort_keys=True) + '\n' for p in rows)
    (OUT/'catalog_snapshot.jsonl').write_text(raw, encoding='utf-8')
    report = {'places':len(rows), 'sha256':hashlib.sha256(raw.encode()).hexdigest(),
              'types':dict(Counter(p['place_type'] for p in rows)),
              'cities':dict(Counter(p['city'] for p in rows)),
              'amenities':Counter(a for p in rows for a in p.get('amenities',[])).most_common(25),
              'categories':Counter(a for p in rows for a in p.get('categories',[])).most_common(35)}
    print(json.dumps(report, ensure_ascii=True))
    wanted = ('Mỹ Khê','Mân Thái','Linh Ứng','Ngũ Hành Sơn','Chợ Hàn','Bảo tàng','Bà Nà', 'Furama', 'Hyatt', 'Mì Quảng', 'Hải Sản Bé', 'Pizza', 'La Maison', 'InterContinental')
    examples = [p for p in rows if any(w.casefold() in p['name'].casefold() for w in wanted)]
    print(json.dumps([{k:p.get(k) for k in ('place_id','name','city','place_type','categories','tags','amenities','description')} for p in examples[:30]],ensure_ascii=True))

if __name__=='__main__':main()
