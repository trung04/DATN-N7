"""Cross-process turn lock and opt-in replay protection for chat writes."""
import hashlib,json,time,uuid
from app.core.config import env
from app.core.exceptions import Conflict

class ChatExecution:
    def __init__(self,store):self.store=store
    def run(self,body,execute):
        owner=str(uuid.uuid4());now=time.time()
        key=body.conversation_id or ('request:'+body.request_id if body.request_id else owner)
        digest=hashlib.sha256(body.model_dump_json(exclude={'request_id'}).encode()).hexdigest()
        with self.store.connection() as db:
            if not getattr(self.store,'manages_schema',False):
                db.execute('CREATE TABLE IF NOT EXISTS chat_turn_locks(user_id TEXT,conversation_id TEXT,owner TEXT,expires REAL,PRIMARY KEY(user_id,conversation_id))')
                db.execute('CREATE TABLE IF NOT EXISTS chat_turn_replays(user_id TEXT,request_id TEXT,digest TEXT,response TEXT,expires REAL,PRIMARY KEY(user_id,request_id))')
                db.execute('CREATE TABLE IF NOT EXISTS chat_turn_rate(user_id TEXT,minute INTEGER,count INTEGER,PRIMARY KEY(user_id,minute))')
            db.execute('DELETE FROM chat_turn_replays WHERE expires<?',(now,))
            if body.request_id:
                replay=db.execute('SELECT digest,response FROM chat_turn_replays WHERE user_id=? AND request_id=?',(body.user_id,body.request_id)).fetchone()
                if replay:
                    if replay[0]!=digest:raise Conflict('Request ID reused for different input')
                    return json.loads(replay[1])
            minute=int(now//60)
            db.execute('DELETE FROM chat_turn_rate WHERE minute<?',(minute-1,))
            limit=max(1,int(env('CHAT_REQUESTS_PER_MINUTE','60')))
            changed = db.execute(
                'INSERT INTO chat_turn_rate VALUES(?,?,1) ON CONFLICT(user_id,minute) '
                'DO UPDATE SET count=chat_turn_rate.count+1 WHERE chat_turn_rate.count<?',
                (body.user_id, minute, limit),
            ).rowcount
            if not changed:raise Conflict('Chat request rate exceeded')
            db.execute('DELETE FROM chat_turn_locks WHERE expires<?',(now,))
            if not db.execute('INSERT INTO chat_turn_locks VALUES(?,?,?,?) ON CONFLICT(user_id,conversation_id) DO NOTHING',(body.user_id,key,owner,now+600)).rowcount:
                raise Conflict('Conversation already processing a request')
        try:
            from app.llm.telemetry import tool_budget
            with tool_budget():result=execute()
            if body.request_id and result.get('status')!='temporarily_unavailable':
                with self.store.connection() as db:db.execute('INSERT INTO chat_turn_replays VALUES(?,?,?,?,?) ON CONFLICT(user_id,request_id) DO NOTHING',(body.user_id,body.request_id,digest,json.dumps(result,ensure_ascii=False),time.time()+86400))
            return result
        finally:
            with self.store.connection() as db:db.execute('DELETE FROM chat_turn_locks WHERE user_id=? AND conversation_id=? AND owner=?',(body.user_id,key,owner))
