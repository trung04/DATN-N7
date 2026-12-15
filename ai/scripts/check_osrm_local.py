"""Read-only regional OSRM check; optional AI adapter check writes only route cache."""
import argparse
import json
import math
from pathlib import Path
from urllib.request import Request, urlopen
from dotenv import dotenv_values


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--url',default='http://127.0.0.1:5000')
    parser.add_argument('--ai-base')
    parser.add_argument('--env-file',default='.env')
    args=parser.parse_args()
    locations=[{'latitude':16.4637,'longitude':107.5909},
        {'latitude':16.0678,'longitude':108.2208},
        {'latitude':15.8801,'longitude':108.3380}]
    coordinates=';'.join(f"{p['longitude']},{p['latitude']}" for p in locations)
    with urlopen(args.url.rstrip('/')+'/table/v1/driving/'+coordinates+'?annotations=duration,distance',timeout=15) as response:
        matrix=json.load(response)
    assert matrix.get('code')=='Ok'
    for key in ('durations','distances'):
        assert len(matrix[key])==3 and all(len(row)==3 for row in matrix[key])
        assert all(isinstance(v,(int,float)) and math.isfinite(v) and v>=0 for row in matrix[key] for v in row)
    assert 70000 < matrix['distances'][0][1] < 200000
    assert 10000 < matrix['distances'][1][2] < 60000
    assert 90000 < matrix['distances'][0][2] < 220000
    report={'cities':['Hue','Da Nang','Hoi An'],'osrm_matrix_verified':True,'driving_only':True,
        'distances_km':[[round(v/1000,2) for v in row] for row in matrix['distances']],
        'durations_minutes':[[round(v/60,2) for v in row] for row in matrix['durations']]}
    if args.ai_base:
        config=dotenv_values(args.env_file)
        key=config.get('AI_API_KEY') or config.get('AI_SERVICE_API_KEY') or config.get('RECOMMENDATION_API_KEY')
        body=json.dumps({'locations':locations,'transport':'driving','allow_estimates':False}).encode()
        results=[]
        for _ in range(2):
            request=Request(args.ai_base.rstrip('/')+'/api/v1/trips/route-matrix',data=body,
                headers={'Content-Type':'application/json','X-API-Key':key})
            with urlopen(request,timeout=30) as response:result=json.load(response)
            assert result['source']=='osrm' and result['estimated'] is False
            assert result['minutes'][0][1]>0 and result['kilometers'][0][1]>70
            results.append(result)
        assert results[1]['cached_pairs']>=6
        report.update(ai_adapter_verified=True,directed_cache_verified=True,cached_pairs=results[1]['cached_pairs'])
    output=Path('outputs/osrm-local')
    output.mkdir(parents=True,exist_ok=True)
    (output/'.gitignore').write_text('*\n')
    (output/'verification.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
    print(json.dumps(report,indent=2))


if __name__=='__main__':
    main()
