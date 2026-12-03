"""Live FE proxy -> authenticated backend -> AI check; bounded Gemini use.
No automatic retry of a failed LLM call. Test saved itinerary is deleted afterward.
"""
import json,time,uuid
from pathlib import Path
import requests

BASE='http://127.0.0.1:8080/api/v1'
session=requests.Session()
report=[]
def chat(message,**context):
    payload={'intent':'trip_planning','message':message,'requestId':str(uuid.uuid4()),**context}
    started=time.perf_counter()
    response=session.post(BASE+'/ai/chat',json=payload,timeout=135)
    data=response.json()
    report.append({'step':'chat','http':response.status_code,'status':data.get('status'),
                   'seconds':round(time.perf_counter()-started,2),'message':data.get('message') or data.get('detail')})
    print(json.dumps(report[-1],ensure_ascii=True),flush=True)
    response.raise_for_status()
    return data,payload

try:
    response=session.post(BASE+'/auth/login',json={'username':'demo.guest.minh','password':'DemoOnly!2026'},timeout=15)
    response.raise_for_status()
    first,payload=chat('Xin chào')
    replay=session.post(BASE+'/ai/chat',json=payload,timeout=20)
    assert replay.status_code==200 and replay.json()==first,'Replay differs'
    report.append({'step':'idempotent_replay','passed':True})
    result,_=chat('Lập lịch Đà Nẵng 1 ngày khởi hành ngày 26/12/2026, 2 người lớn, đi ô tô, mỗi ngày từ 09:00 đến 18:00. Thích biển và ẩm thực. Ưu tiên dành nhiều thời gian hơn cho biển; các mục khác dùng mặc định.',conversationId=first['conversationId'])
    preview=result['result']['preview']
    if not preview:
        report.append({'step':'create_preview','passed':False,'reason':'AI asked for clarification; not claiming success'})
    else:
        assert preview['stops']
        for stop in preview['stops']:
            assert session.get(BASE+'/places/'+stop['placeId'],timeout=15).status_code==200
        report.append({'step':'create_preview','passed':True,'stops':len(preview['stops'])})
        edited,_=chat('Bỏ điểm đầu tiên ngày 1, giữ nguyên các yêu cầu khác.',conversationId=result['conversationId'],draftId=preview['draftId'],expectedVersion=preview['draftVersion'])
        updated=edited['result']['preview']
        if updated:
            assert updated['draftVersion']>preview['draftVersion']
            preview=updated
            report.append({'step':'edit_preview','passed':True,'version':preview['draftVersion']})
        else: report.append({'step':'edit_preview','passed':False,'reason':'No updated preview'})
        trip=preview['trip']
        save={'name':'Integration check - removable','destinationCity':trip['city'],
              'startDate':trip['startDate'],'endDate':trip['endDate'],'timezone':'Asia/Ho_Chi_Minh',
              'adultCount':trip['adults'],'childCount':trip['children'],'status':'SAVED','isAiGenerated':True,
              'stopovers':[{'placeId':stop['placeId'],'stopOrder':i+1,'arrivalTime':stop['start'],
                  'departureTime':stop['end'],'activities':[]} for i,stop in enumerate(preview['stops'])]}
        saved=session.post(BASE+'/itineraries/plan',json=save,timeout=30)
        saved.raise_for_status()
        itinerary_id=saved.json()['itinerary']['id']
        try:
            assert session.get(BASE+'/itineraries/'+itinerary_id,timeout=15).status_code==200
            report.append({'step':'save_and_read','passed':True})
        finally:
            session.delete(BASE+'/itineraries/'+itinerary_id,timeout=15).raise_for_status()
except Exception as error:
    report.append({'step':'failure','error':str(error)[:180]})
    print(type(error).__name__,str(error)[:180],flush=True)
finally:
    path=Path(__file__).resolve().parents[1]/'generated_files'/'planner-integration-live.json'
    path.write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
