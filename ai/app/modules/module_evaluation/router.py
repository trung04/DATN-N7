import json
import os
import subprocess
import sys
import threading
import uuid
from pathlib import Path
from typing import Literal
from datetime import datetime,timezone
from fastapi import APIRouter,Depends,HTTPException
from pydantic import BaseModel
from app.core.auth import authorize
from app.core.config import env
from app.api.dependencies import service
from .cases import LLM_CASES,PLANNER_CASES
from .metrics import normalize_report

router=APIRouter(prefix='/api/v1/module-evaluations',tags=['LLM & Planner evaluation'],dependencies=[Depends(authorize)])
lock=threading.Lock()
from .report_store import save,root,read_reports,read_report

class RunRequest(BaseModel):kind:Literal['llm','planner']

@router.get('/cases')
def cases():return {'llm':LLM_CASES,'planner':PLANNER_CASES}

@router.get('')
def reports():
    items=[]
    for report_id,raw,saved_at in read_reports():
        try:
            d=normalize_report(raw)
            rows=d.get('rows',[])
            items.append({'id':report_id,'kind':d['kind'],'name':d.get('name'),'status':d['status'],'summary':d.get('summary'),
                'saved_at':d.get('completed_at') or d.get('updated_at') or saved_at,
                'case_count':len(rows),'passed':sum(r.get('status')=='PASS' if d['kind']=='trip_constraints' else bool(r.get('success') if d['kind']=='llm' else r.get('task_success')) for r in rows)})
        except (ValueError,KeyError):continue
    return {'items':items}

@router.get('/{id}')
def report(id:uuid.UUID):
    data=read_report(id)
    if data is None:raise HTTPException(404,'Report not found')
    return normalize_report(data)

@router.post('')
def start(body:RunRequest,svc=Depends(service)):
    if not lock.acquire(blocking=False):raise HTTPException(409,'Một bộ đánh giá đang chạy; chờ hoàn tất trước khi chạy tiếp.')
    id=str(uuid.uuid4());path=root()/(id+'.json');save(path,{'kind':body.kind,'status':'running','rows':[]})
    def work():
        try:
            if body.kind=='llm':
                process=subprocess.run([sys.executable,'-m','app.modules.module_evaluation.llm_runner',str(path)],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=900)
                if process.returncode:raise RuntimeError('evaluation process failed')
            else:
                from .planner import run
                data=run(svc.content.embedding);data.update(kind='planner',status='completed');save(path,data)
        except Exception:
            try:d=json.loads(path.read_text(encoding='utf-8'))
            except Exception:d={'kind':body.kind}
            d.update(status='failed',error='Không hoàn tất đánh giá; kiểm tra provider/cấu hình hoặc log server. Kết quả trước đó được giữ.');save(path,d)
        finally:lock.release()
    threading.Thread(target=work,daemon=True).start()
    return {'id':id,'status':'running'}
