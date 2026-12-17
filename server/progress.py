"""Account-owned, revision-checked records. Local caches never select another owner."""
import json
from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field
from typing import Any, Literal
from .accounts import require_user

router=APIRouter(prefix='/api/me/progress')
MAX_BYTES=4*1024*1024
FORBIDDEN={'__proto__','prototype','constructor'}

def initialize(db):
    db.execute('CREATE TABLE IF NOT EXISTS account_progress(user_id TEXT PRIMARY KEY,revision INTEGER NOT NULL,entries TEXT NOT NULL,deleted TEXT NOT NULL)')

def path_parts(key):
    try:parts=json.loads(key)
    except (ValueError,TypeError):raise HTTPException(422,'저장 항목의 경로를 확인해 주세요.') from None
    if not isinstance(parts,list) or not 1<=len(parts)<=12 or any(not isinstance(p,str) or not p or len(p)>180 or p in FORBIDDEN for p in parts) or parts[0] not in {'books','reading','activeBook','listSort','version','imported'}:
        raise HTTPException(422,'저장 항목의 경로를 확인해 주세요.')
    return parts

def authorize(request,owner_id):
    user=require_user(request)
    if user['id']!=owner_id:raise HTTPException(403,'계정이 변경됐어요. 다시 로그인해 주세요.')
    return user

def snapshot(db,user_id):
    row=db.execute('SELECT revision,entries,deleted FROM account_progress WHERE user_id=?',(user_id,)).fetchone()
    return {'revision':row['revision'],'entries':json.loads(row['entries']),'deleted':json.loads(row['deleted'])} if row else {'revision':0,'entries':{},'deleted':{}}

class Change(BaseModel):
    model_config=ConfigDict(extra='forbid')
    key:str=Field(min_length=1,max_length=1500)
    op:Literal['set','delete']
    value:Any=None

class Patch(BaseModel):
    model_config=ConfigDict(extra='forbid')
    owner_id:str=Field(max_length=80)
    revision:int=Field(ge=0)
    changes:list[Change]=Field(max_length=12000)

class Import(BaseModel):
    model_config=ConfigDict(extra='forbid')
    owner_id:str=Field(max_length=80)
    entries:dict[str,Any]

def persist(db,user_id,data):
    try:entries=json.dumps(data['entries'],ensure_ascii=False,separators=(',',':'),allow_nan=False)
    except (ValueError,TypeError):raise HTTPException(422,'저장할 기록의 형식을 확인해 주세요.') from None
    deleted=json.dumps(data['deleted'],separators=(',',':'))
    if len(entries.encode())+len(deleted.encode())>MAX_BYTES:raise HTTPException(413,'계정 저장 공간이 가득 찼어요. 오래된 기록을 정리해 주세요.')
    db.execute('INSERT INTO account_progress VALUES (?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET revision=excluded.revision,entries=excluded.entries,deleted=excluded.deleted',(user_id,data['revision'],entries,deleted))

@router.get('')
def get_progress(owner_id:str,request:Request,response:Response):
    user=authorize(request,owner_id);response.headers['Cache-Control']='no-store'
    with request.app.state.accounts.db() as db:return snapshot(db,user['id'])

@router.post('')
def patch_progress(payload:Patch,request:Request,response:Response):
    user=authorize(request,payload.owner_id);response.headers['Cache-Control']='no-store'
    for change in payload.changes:path_parts(change.key)
    with request.app.state.accounts.db() as db:
        db.execute('BEGIN IMMEDIATE');data=snapshot(db,user['id'])
        if payload.revision!=data['revision']:
            response.status_code=409;return data
        if not payload.changes:return data
        data['revision']+=1
        for change in payload.changes:
            if change.op=='delete':
                data['entries'].pop(change.key,None);data['deleted'][change.key]=data['revision']
            else:
                data['entries'][change.key]=change.value;data['deleted'].pop(change.key,None)
        persist(db,user['id'],data)
    return data

@router.post('/import')
def import_legacy(payload:Import,request:Request,response:Response):
    user=authorize(request,payload.owner_id);response.headers['Cache-Control']='no-store'
    if len(payload.entries)>12000:raise HTTPException(413,'한 번에 옮길 기록이 너무 많아요.')
    paths={key:path_parts(key) for key in payload.entries}
    with request.app.state.accounts.db() as db:
        db.execute('BEGIN IMMEDIATE');data=snapshot(db,user['id']);changed=False
        for key,value in payload.entries.items():
            # Deletions on another device must survive an old installation's first import.
            if key in data['deleted']:continue
            if key not in data['entries']:
                data['entries'][key]=value;changed=True
            elif paths[key][-1]=='readThrough' and isinstance(value,int) and not isinstance(value,bool) and isinstance(data['entries'][key],int) and value>data['entries'][key]:
                data['entries'][key]=value;changed=True
            elif paths[key][-1]=='started' and value is True and data['entries'][key] is False:
                data['entries'][key]=True;changed=True
        if changed:data['revision']+=1;persist(db,user['id'],data)
    return data
