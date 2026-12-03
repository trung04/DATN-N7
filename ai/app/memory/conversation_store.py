import json
import uuid
import sqlite3
from app.core.exceptions import NotFound,Conflict

class ConversationStore:
    def __init__(self,store):
        self.store=store
        if not getattr(store,'manages_schema',False):
            with store.connection() as db:
                db.execute("CREATE TABLE IF NOT EXISTS trip_conversations (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, data TEXT NOT NULL)")
                columns={row[1] for row in db.execute('PRAGMA table_info(trip_conversations)')}
                if 'revision' not in columns:
                    try:db.execute('ALTER TABLE trip_conversations ADD COLUMN revision INTEGER NOT NULL DEFAULT 0')
                    except sqlite3.OperationalError:
                        if 'revision' not in {row[1] for row in db.execute('PRAGMA table_info(trip_conversations)')}:raise
    def get(self, conversation_id, user_id):
        if not conversation_id:
            return {"conversation_id":str(uuid.uuid4()),"draft":{},"messages":[],"trip_id":None}
        with self.store.connection() as db:
            row = db.execute("SELECT data,revision FROM trip_conversations WHERE id=? AND user_id=?",(conversation_id,user_id)).fetchone()
        if not row:
            raise NotFound("Không tìm thấy hội thoại của người dùng")
        return {**json.loads(row[0]),'_revision':row[1]}

    def save(self, user_id, data):
        expected=data.get('_revision')
        payload = {k:v for k,v in data.items() if k!='_revision'}
        payload['messages']=payload['messages'][-40:]
        with self.store.connection() as db:
            if expected is None:
                changed=db.execute('INSERT INTO trip_conversations(id,user_id,data,revision) VALUES(?,?,?,1) ON CONFLICT(id) DO NOTHING',(data['conversation_id'],user_id,json.dumps(payload,ensure_ascii=False))).rowcount
            else:
                changed=db.execute('UPDATE trip_conversations SET data=?,revision=revision+1 WHERE id=? AND user_id=? AND revision=?',(json.dumps(payload,ensure_ascii=False),data['conversation_id'],user_id,expected)).rowcount
            if not changed:raise Conflict('Conversation changed concurrently')
        data['_revision']=1 if expected is None else expected+1
