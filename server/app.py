import os
import logging
import uuid
from contextlib import asynccontextmanager
from pathlib import Path
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse, FileResponse
from typing import Literal
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, model_validator
from .catalog import BookCatalog
from .discussion import build_graph
from .ai import AIError, settings as ai_settings, status as ai_status, validate as validate_ai
from .accounts import Accounts, current_user, require_user, router as account_router
from .limits import ChatLimits
from .progress import router as progress_router
from .topics import router as topics_router
from .conversation_logs import ConversationLogs

logger=logging.getLogger(__name__)

ROOT=Path(__file__).resolve().parents[1]
load_dotenv(ROOT/'.env')

@asynccontextmanager
async def lifespan(app):
    app.state.catalog=BookCatalog()
    app.state.accounts=Accounts(app.state.catalog.directory/'accounts.sqlite3')
    app.state.conversation_logs=ConversationLogs(app.state.catalog.directory/'tester-conversations.sqlite3')
    app.state.chat_limits=ChatLimits()
    yield

app=FastAPI(title='책가방 · 함께 읽는 독서 공간',lifespan=lifespan)
DEFAULT_ORIGINS='http://localhost:8000,http://127.0.0.1:8000,https://localhost,capacitor://localhost'
app.add_middleware(CORSMiddleware,allow_origins=os.getenv('ALLOWED_ORIGINS',DEFAULT_ORIGINS).split(','),allow_methods=['GET','POST','DELETE'],allow_headers=['Content-Type','Authorization'],allow_credentials=True)

@app.middleware('http')
async def protect_cookie_writes(request,call_next):
    if request.url.path.startswith('/api/me/progress') and request.method=='POST':
        if len(await request.body())>5*1024*1024:
            return JSONResponse({'detail':'한 번에 저장할 기록이 너무 많아요.'},status_code=413)
    origin=request.headers.get('origin')
    allowed={str(request.base_url).rstrip('/'),*os.getenv('ALLOWED_ORIGINS',DEFAULT_ORIGINS).split(',')}
    if request.method in {'POST','PUT','PATCH','DELETE'} and origin and origin not in allowed:
        return JSONResponse({'detail':'허용되지 않은 요청 출처입니다.'},status_code=403)
    if os.getenv('PUBLIC_DEPLOYMENT')=='1' and request.method=='POST' and request.url.path in {'/api/chat','/api/topics'}:
        user=current_user(request)
        if user and not request.app.state.chat_limits.allow(user['id'],int(os.getenv('CHAT_HOURLY_PER_USER','30')),int(os.getenv('CHAT_DAILY_TOTAL','1000'))):
            return JSONResponse({'detail':'테스트용 대화 횟수에 도달했어요. 잠시 후 다시 이용해 주세요.'},status_code=429,headers={'Retry-After':'3600'})
    return await call_next(request)

app.include_router(account_router)
app.include_router(progress_router)
app.include_router(topics_router)

class HistoryItem(BaseModel):
    role:str=Field(min_length=1,max_length=40,pattern=r'^[a-zA-Z0-9_-]+$')
    content:str=Field(max_length=3000)

class ChatRequest(BaseModel):
    book_id:str='little-prince'
    question:str=Field(min_length=1,max_length=1200)
    chapter:int=Field(ge=1)
    scope:Literal['chapter','book']='chapter'
    personas:list[str]=Field(min_length=1,max_length=4)
    history:list[HistoryItem]=Field(default_factory=list,max_length=16)
    @model_validator(mode='after')
    def valid_question(self):
        if not self.question.strip() or len(set(self.personas))!=len(self.personas):raise ValueError('Invalid question or duplicate persona')
        return self

def get_book(book_id,chapter=None):
    book=app.state.catalog.books.get(book_id)
    if not book:raise HTTPException(404,'책을 찾을 수 없어요.')
    if chapter is not None and not 1<=chapter<=len(book['chapters']):raise HTTPException(422,'이 책의 장 범위를 확인해 주세요.')
    return book

def require_shelf(request,book_id):
    user=require_user(request)
    if not request.app.state.accounts.has_book(user['id'],book_id):
        raise HTTPException(403,'먼저 이 책을 내 책장에 담아 주세요.')
    return user

@app.get('/api/health')
def health():
    config=ai_status()
    catalog=app.state.catalog
    stats=[index.stats() for index in catalog.indexes.values()]
    return {**config,'orchestration':'LangGraph','retrieval':'book-scoped SQLite + Korean n-gram BM25','catalog_version':2,'book_ids':list(catalog.books),'books':len(catalog.books),'chapters':sum(s['chapters'] for s in stats),'chunks':sum(s['chunks'] for s in stats)}

@app.get('/api/books')
def books():
    return {'books':[{'id':b['id'],'title':b['title'],'author':b['author'],'coverImage':b.get('coverImage',''),'chapters':len(b['chapters']),'gradeMin':b.get('gradeMin'),'gradeMax':b.get('gradeMax'),'estimatedMinutes':b.get('estimatedMinutes'),'tags':b.get('tags',[]),'readingMinutes':b.get('estimatedMinutes') or sum(c['minutes'] for c in b['chapters'])} for b in app.state.catalog.books.values()]}

@app.get('/api/catalog')
def public_catalog():
    # Project catalog plus preserved books from earlier versions; no editing API.
    return {'books':app.state.catalog.public_books()}

@app.get('/api/search')
def search(request:Request,q:str='',chapter:int=1,book_id:str='little-prince'):
    get_book(book_id,chapter)
    require_shelf(request,book_id)
    if not 1<=len(q)<=1200:raise HTTPException(422,'검색어를 확인해 주세요.')
    return {'book_id':book_id,'sources':app.state.catalog.indexes[book_id].retrieve(q,chapter)}

@app.post('/api/chat')
def chat(request:ChatRequest,http_request:Request):
    book=get_book(request.book_id,request.chapter)
    user=require_shelf(http_request,request.book_id)
    limit=len(book['chapters']) if request.scope=='book' else request.chapter
    profiles=book['personas']
    if any(p not in profiles or profiles[p]['intro']>limit for p in request.personas):raise HTTPException(422,'이 책의 현재 장에 등장하는 등장인물를 선택해 주세요.')
    if any(h.role not in {'user','guide',*profiles} for h in request.history):raise HTTPException(422,'다른 책의 등장인물가 대화 기록에 포함되어 있어요.')
    config=ai_settings();mode=config.mode
    try:
        validate_ai(config)
        graph=build_graph(app.state.catalog.indexes[request.book_id],book=book)
        state=graph.invoke({'question':request.question,'chapter':limit,'scope':request.scope,'personas':request.personas,'history':[h.model_dump() for h in request.history],'sources':[],'replies':[],'cursor':0,'mode':mode},config={'recursion_limit':12})
    except AIError as error:
        raise HTTPException(error.status_code,error.public_message) from None
    except Exception:
        raise HTTPException(503,'AI 응답을 받지 못했어요. 서버의 키·모델 설정과 연결 상태를 확인해 주세요.') from None
    if os.getenv('CONVERSATION_LOG_ENABLED','1')=='1':
        try:
            http_request.app.state.conversation_logs.record(
                turn_id=str(uuid.uuid4()),user_id=user['id'],book_id=request.book_id,
                chapter=request.chapter,scope=request.scope,question=request.question,
                replies=state['replies'])
        except Exception:
            logger.exception('Could not save tester dialogue')
    return {'book_id':request.book_id,'scope':request.scope,'chapter_limit':limit,'mode':mode,'replies':state['replies'],'sources':state['sources']}

@app.get('/download',include_in_schema=False)
def download_apk():
    path=ROOT/'downloads'/'Starbook-Ver28-Tester.apk'
    if not path.is_file():raise HTTPException(404,'설치 파일을 준비 중입니다.')
    return FileResponse(path,media_type='application/vnd.android.package-archive',filename=path.name)

app.mount('/',StaticFiles(directory=ROOT/'web',html=True),name='web')
