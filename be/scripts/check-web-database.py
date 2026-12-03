"""Local frontend-proxy/backend/PostgreSQL checks. Never calls AI or payment/email providers."""
import json
from pathlib import Path
from urllib.request import Request, build_opener, HTTPCookieProcessor
from urllib.error import HTTPError
from http.cookiejar import CookieJar
from urllib.parse import urlencode

BASE='http://127.0.0.1:8080/api/v1'
rows=[]


def session():return build_opener(HTTPCookieProcessor(CookieJar()))


def call(client,path,method='GET',data=None,expected=(200,)):
    assert '/ai/' not in path and '/payment/' not in path and '/refund' not in path
    request=Request(BASE+path,method=method,data=json.dumps(data).encode() if data is not None else None,
                    headers={'Content-Type':'application/json'})
    try:
        response=client.open(request,timeout=30);status=response.status;raw=response.read()
    except HTTPError as error:status=error.code;raw=error.read()
    value=json.loads(raw) if raw else None
    rows.append({'method':method,'path':path,'http_status':status,'pass':status in expected})
    if status not in expected:raise AssertionError((method,path,status,value))
    return value


def login(username):
    client=session()
    call(client,'/auth/login','POST',{'username':username,'password':'DemoOnly!2026'})
    return client


def main():
    public=session()
    page=call(public,'/places?'+urlencode({'page':1,'limit':2,'status':'ACTIVE','sortBy':'name','sortOrder':'ASC'}))
    assert page['meta']['total']==6311 and len(page['data'])==2
    place=page['data'][0];pid=place['id']
    call(public,'/places/'+pid);call(public,'/places/options')
    call(public,'/places?'+urlencode({'search':'biển','city':'Đà Nẵng','status':'ACTIVE','limit':5}))
    call(public,'/hotels?limit=2');call(public,'/rooms?limit=2')
    call(public,'/users/me',expected=(401,))
    tourist=login('demo.guest.minh');other=login('demo.guest.lan')
    profile=call(tourist,'/users/me');call(tourist,'/auth/me')
    updated=call(tourist,'/users/me','PATCH',{'displayName':'Local database check'})
    assert updated['displayName']=='Local database check'
    call(tourist,'/users/me','PATCH',{'displayName':profile['displayName']})
    call(tourist,'/users/me/preference-options')
    original=call(tourist,'/users/me/preferences')
    saved=call(tourist,'/users/me/preferences','PUT',{'categoryCodes':['ATTRACTION'],'topicCodes':['BEACH'],
               'budget':1000000,'style':'Cân bằng','transport':'Ô tô','destinations':['Đà Nẵng']})
    assert saved['budget']==1000000
    if original:
        call(tourist,'/users/me/preferences','PUT',{'categoryCodes':[x['code'] for x in original['categories']],
             'topicCodes':[x['code'] for x in original['topics']],**{k:original[k] for k in ('budget','style','transport','destinations')}})
    else:call(tourist,'/users/me/preferences','DELETE',expected=(204,))
    favorites=call(tourist,'/users/me/favorites')
    was_saved=any(x['targetId']==pid and x['targetType']=='PLACE' for x in favorites)
    call(tourist,'/users/me/favorites/toggle','POST',{'targetType':'PLACE','targetId':pid},expected=(201,))
    current=call(tourist,'/users/me/favorites')
    assert any(x['targetId']==pid for x in current)!=was_saved
    call(tourist,'/users/me/favorites/toggle','POST',{'targetType':'PLACE','targetId':pid},expected=(201,))
    payload={'name':'Local persistence check','destinationCity':place['city'],'startDate':'2026-12-26','endDate':'2026-12-26',
             'timezone':'Asia/Ho_Chi_Minh','adultCount':2,'childCount':0,'currency':'VND','status':'SAVED','isAiGenerated':False,
             'stopovers':[{'placeId':pid,'stopOrder':1,'arrivalTime':'2026-12-26T09:00:00+07:00','departureTime':'2026-12-26T10:00:00+07:00',
                           'activities':[{'activityOrder':1,'name':'Walk','startTime':'2026-12-26T09:00:00+07:00','endTime':'2026-12-26T09:30:00+07:00','estimatedCost':0,'currency':'VND'}]}]}
    trip=call(tourist,'/itineraries/plan','POST',payload,expected=(201,))
    trip_id=trip['itinerary']['id']
    try:
        detail=call(tourist,'/itineraries/'+trip_id);assert detail['name']==payload['name']
        stops=call(tourist,'/itineraries/'+trip_id+'/stopovers');assert stops['meta']['total']==1
        activities=call(tourist,'/stopovers/'+stops['data'][0]['id']+'/activities');assert activities['meta']['total']==1
        call(other,'/itineraries/'+trip_id,expected=(403,404))
        payload['name']='Updated local persistence check';payload['expectedUpdatedAt']=trip['itinerary']['updatedAt']
        revised=call(tourist,'/itineraries/'+trip_id+'/plan','PUT',payload)
        assert revised['itinerary']['name']==payload['name']
    finally:call(tourist,'/itineraries/'+trip_id,'DELETE',expected=(204,))
    call(tourist,'/itineraries');call(tourist,'/bookings');call(tourist,'/notifications')
    call(tourist,'/users?limit=1',expected=(403,))
    owner=login('demo.owner.danang')
    for path in ('/hotels/mine?limit=1','/rooms/mine?limit=1','/bookings?limit=1','/settlements/mine?limit=1'):
        call(owner,path)
    # Owners must supply a hotel they own. The UI shows an empty state when there are none.
    for kind in ('summary','timeseries'):
        call(owner,'/reports/'+kind+'?from=2026-12-01&to=2026-12-31',expected=(403,))
    admin=login('demo.admin')
    for path in ('/users?limit=1','/hotel-owners?limit=1','/admin/hotels?limit=1','/amenities?limit=1','/place-categories','/topics',
                 '/settlements?limit=1','/admin/settings/bookings','/reports/summary?from=2026-12-01&to=2026-12-31'):
        call(admin,path)


if __name__=='__main__':
    try:main()
    finally:
        out=Path(__file__).resolve().parents[1]/'generated_files';out.mkdir(exist_ok=True)
        report={'scope':'Frontend Nginx -> backend -> local PostgreSQL/Redis; no AI calls, no external payment/email calls',
                'checks':len(rows),'passed':sum(x['pass'] for x in rows),'results':rows}
        (out/'web-database-connection.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
        print(json.dumps({'checks':report['checks'],'passed':report['passed']}))
