import json
import uuid
from datetime import datetime,timedelta,timezone
from app.core.exceptions import Conflict,NotFound,PlanningInfeasible


class TripDraftRepository:
    def __init__(self,store):
        self.store=store
        if not getattr(store,'manages_schema',False):
            with store.connection() as db:
                db.execute('CREATE TABLE IF NOT EXISTS trip_previews(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,version INTEGER NOT NULL,data TEXT NOT NULL,expires_at TEXT NOT NULL)')
                db.execute('CREATE TABLE IF NOT EXISTS trip_preview_history(draft_id TEXT,user_id TEXT,version INTEGER,data TEXT NOT NULL,PRIMARY KEY(draft_id,user_id,version))')
    def get(self,draft_id,user_id):
        with self.store.connection() as db:
            row=db.execute('SELECT data FROM trip_previews WHERE id=? AND user_id=? AND expires_at>?',
                           (draft_id,user_id,datetime.now(timezone.utc).isoformat())).fetchone()
        if not row:raise NotFound('Không tìm thấy bản xem trước còn hiệu lực của người dùng')
        return json.loads(row[0])
    def put(self,request,result,draft_id=None,expected_version=None):
        import copy
        result=copy.deepcopy(result)
        from app.modules.trip_planner.output_validation import assert_plan_valid
        assert_plan_valid(self.store,request,result)
        activities=[a for day in result['days'] for a in day['activities']]
        metadata=self.store.place_display_metadata([a['place_id'] for a in activities])
        for activity in activities:activity.update({k:v for k,v in metadata.get(activity['place_id'],{}).items() if v is not None})
        existing=self.get(draft_id,request.user_id) if draft_id else None
        if existing and existing['version']!=expected_version:raise Conflict('Bản xem trước đã đổi; tải lại phiên bản mới')
        if result['unscheduled_required_place_ids']:raise PlanningInfeasible('Không thể xếp các địa điểm bắt buộc: '+', '.join(result['unscheduled_required_place_ids']))
        if not any(day['activities'] for day in result['days']):raise PlanningInfeasible('Không có lịch trình khả thi; bản nháp cũ không bị thay đổi')
        uid=draft_id or str(uuid.uuid4());version=existing['version']+1 if existing else 1
        data={'draft_id':uid,'version':version,'request':request.model_dump(mode='json'),
              'result':{**result,'trip_id':uid,'draft_id':uid,'version':version,'user_id':request.user_id,'preview_only':True,'saved':False}}
        now=datetime.now(timezone.utc);expiry=(now+timedelta(hours=24)).isoformat()
        with self.store.connection() as db:
            db.execute('DELETE FROM trip_previews WHERE expires_at<?',(now.isoformat(),))
            if existing:
                changed=db.execute('UPDATE trip_previews SET version=?,data=?,expires_at=? WHERE id=? AND user_id=? AND version=?',
                                   (version,json.dumps(data,ensure_ascii=False),expiry,uid,request.user_id,expected_version)).rowcount
                if not changed:raise Conflict('Concurrent preview update')
                db.execute('INSERT INTO trip_preview_history VALUES(?,?,?,?) ON CONFLICT(draft_id,user_id,version) DO NOTHING',(uid,request.user_id,existing['version'],json.dumps(existing,ensure_ascii=False)))
                db.execute('DELETE FROM trip_preview_history WHERE draft_id=? AND user_id=? AND version<?',(uid,request.user_id,version-5))
            else:db.execute('INSERT INTO trip_previews VALUES(?,?,?,?,?)',(uid,request.user_id,version,json.dumps(data,ensure_ascii=False),expiry))
        return data

    def restore(self,draft_id,user_id,expected_version):
        from app.modules.trip_planner.schemas import TripRequest
        current=self.get(draft_id,user_id)
        if current['version']!=expected_version:raise Conflict('Stale preview version')
        with self.store.connection() as db:
            row=db.execute('SELECT data FROM trip_preview_history WHERE draft_id=? AND user_id=? AND version=?',(draft_id,user_id,expected_version-1)).fetchone()
        if not row:raise Conflict('No previous preview version')
        previous=json.loads(row[0])
        return self.put(TripRequest.model_validate(previous['request']),previous['result'],draft_id,expected_version)

    def delete(self,draft_id,user_id):
        self.get(draft_id,user_id)
        with self.store.connection() as db:db.execute('DELETE FROM trip_previews WHERE id=? AND user_id=?',(draft_id,user_id))
