"""Mapbox road matrices with directed PostgreSQL cache and bounded requests."""
import json
import math
import threading
import time
from urllib.parse import urlencode
from urllib.request import Request,build_opener,HTTPRedirectHandler
from urllib.error import HTTPError,URLError
from fastapi import HTTPException
from app.core.config import env
from app.database.factory import create_store
from .route_cache import load_cached_pairs,route_cache_ttl_seconds,route_pair_key,save_cached_pairs

_gate=threading.Lock()
_next_call=0.0

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,request,fp,code,message,headers,newurl):return None

def urlopen(request,timeout):
    return build_opener(NoRedirect()).open(request,timeout=timeout)

class MapboxMatrix:
    def __init__(self,store=None):
        self.store=store if store is not None else create_store()

    @staticmethod
    def unavailable():
        return HTTPException(503,{'code':'MAPBOX_MATRIX_UNAVAILABLE','message':'Không lấy được ma trận đường bộ từ Mapbox.'})

    def table(self,coordinates,sources,destinations,profile,deadline):
        global _next_call
        if env('MAPBOX_ENABLED','true').lower()=='false':raise self.unavailable()
        token=env('MAPBOX_ACCESS_TOKEN') or env('VITE_MAPBOX_ACCESS_TOKEN')
        if not token:raise self.unavailable()
        coords=';'.join(f'{lon},{lat}' for lon,lat in coordinates)
        query=urlencode({'annotations':'duration,distance','sources':';'.join(map(str,sources)),
                         'destinations':';'.join(map(str,destinations)),'access_token':token})
        request=Request(f'https://api.mapbox.com/directions-matrix/v1/mapbox/{profile}/{coords}?{query}')
        with _gate:
            for attempt in range(3):
                pause=max(0,_next_call-time.monotonic())
                if time.monotonic()+pause>=deadline:raise self.unavailable()
                if pause:time.sleep(pause)
                _next_call=time.monotonic()+1.05
                try:
                    remaining=deadline-time.monotonic()
                    if remaining<=0:raise TimeoutError()
                    with urlopen(request,timeout=min(15,remaining)) as response:raw=response.read(4_000_001)
                    if len(raw)>4_000_000:raise ValueError('Matrix too large')
                    result=json.loads(raw)
                    if result.get('code')!='Ok':raise ValueError('Invalid matrix status')
                    for name in ('durations','distances'):
                        matrix=result.get(name)
                        if not isinstance(matrix,list) or len(matrix)!=len(sources) or any(not isinstance(row,list) or len(row)!=len(destinations) for row in matrix):raise ValueError('Invalid matrix shape')
                        if any(v is not None and (isinstance(v,bool) or not isinstance(v,(int,float)) or not math.isfinite(v) or v<0) for row in matrix for v in row):raise ValueError('Invalid matrix value')
                    return result
                except HTTPError as exc:
                    if exc.code not in (429,500,502,503,504) or attempt==2:raise self.unavailable() from None
                except (URLError,TimeoutError):
                    if attempt==2:raise self.unavailable() from None
                except (ValueError,TypeError):raise self.unavailable() from None
                _next_call=max(_next_call,time.monotonic()+2**attempt)

    def build(self,locations,transport):
        if env('MAPBOX_ENABLED','true').lower()=='false':raise self.unavailable()
        if transport not in ('driving','walking','cycling'):raise ValueError('Unsupported Mapbox transport')
        if not 1<=len(locations)<=82:raise ValueError('Matrix supports 1–82 locations')
        coordinates=[]
        for point in locations:
            lat,lon=point['latitude'],point['longitude']
            if any(isinstance(v,bool) or not isinstance(v,(int,float)) or not math.isfinite(v) for v in (lat,lon)) or abs(lat)>90 or abs(lon)>180:raise ValueError('Invalid coordinates')
            coordinates.append([lon,lat])
        n=len(locations);now=time.time();ttl=route_cache_ttl_seconds();deadline=time.monotonic()+90
        keys=[[route_pair_key('mapbox-v1',transport,a,b) if i!=j else '' for j,b in enumerate(coordinates)] for i,a in enumerate(coordinates)]
        wanted=list({k for row in keys for k in row if k})
        hits=load_cached_pairs(self.store,wanted,now)
        cached=len(hits)
        # Off-diagonal tiles use at most 12+12=24 unique coordinates; a small
        # full matrix fits in one request. Mapbox's limit is 25, not 25 per axis.
        size=25 if n<=25 else 12
        for row in range(0,n,size):
            for col in range(0,n,size):
                sources=list(range(row,min(row+size,n)));destinations=list(range(col,min(col+size,n)))
                if not any(i!=j and keys[i][j] not in hits for i in sources for j in destinations):continue
                union=list(dict.fromkeys(sources+destinations))
                result=self.table([coordinates[i] for i in union],[union.index(i) for i in sources],[union.index(i) for i in destinations],transport,deadline)
                values=[]
                for x,i in enumerate(sources):
                    for y,j in enumerate(destinations):
                        if i==j or keys[i][j] in hits:continue
                        seconds,meters=result['durations'][x][y],result['distances'][x][y]
                        if seconds is None or meters is None:seconds=meters=None
                        hits[keys[i][j]]=(seconds,meters)
                        values.append((keys[i][j],seconds,meters,time.time()+ttl))
                save_cached_pairs(self.store,values)
        return {'source':'mapbox','estimated':False,'transport':transport,
            'minutes':[[0 if i==j else None if hits[keys[i][j]][0] is None else hits[keys[i][j]][0]/60 for j in range(n)] for i in range(n)],
            'kilometers':[[0 if i==j else None if hits[keys[i][j]][1] is None else hits[keys[i][j]][1]/1000 for j in range(n)] for i in range(n)],
            'place_ids':[p.get('place_id') for p in locations],'cached_pairs':cached,
            'warnings':['Thời gian di chuyển đường bộ từ Mapbox; không sử dụng dữ liệu giao thông thời gian thực.']}
