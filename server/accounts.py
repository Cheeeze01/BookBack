"""SQLite accounts, salted password hashes, revocable opaque cookie sessions."""
import hashlib
import os
import secrets
import sqlite3
import time
import uuid
from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, Field, ConfigDict

COOKIE='chaekdam_session'
TTL=7*24*3600
router=APIRouter(prefix='/api')

def password_hash(password,salt):
    return hashlib.pbkdf2_hmac('sha256',password.encode(),bytes.fromhex(salt),600000).hex()

class Accounts:
    def __init__(self,path):
        self.path=path
        with self.db() as db:
            db.executescript('''CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,username TEXT UNIQUE NOT NULL,nickname TEXT NOT NULL,salt TEXT NOT NULL,digest TEXT NOT NULL,role TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS sessions(digest TEXT PRIMARY KEY,user_id TEXT NOT NULL,expires INTEGER NOT NULL);
            CREATE TABLE IF NOT EXISTS shelves(user_id TEXT NOT NULL,book_id TEXT NOT NULL,added INTEGER NOT NULL,PRIMARY KEY(user_id,book_id));
            ''')
            # Ver15: preserve account IDs, sessions and shelves; retire elevated roles.
            db.execute("UPDATE users SET role='user' WHERE role!='user'")
            from .progress import initialize
            initialize(db)
        if os.getenv('ENABLE_TEST_ACCOUNTS')=='1':
            for username,password,nickname in [('reader','ReaderTest!2026','책읽는 친구')]:
                with self.db() as db:exists=db.execute('SELECT 1 FROM users WHERE username=?',(username,)).fetchone()
                if not exists:self.create(username,password,nickname)
    def db(self):
        db=sqlite3.connect(self.path,timeout=10);db.row_factory=sqlite3.Row;return db
    def create(self,username,password,nickname):
        role='user'
        salt=secrets.token_hex(16);uid=str(uuid.uuid4())
        try:
            with self.db() as db:db.execute('INSERT INTO users VALUES (?,?,?,?,?,?)',(uid,username.lower(),nickname,salt,password_hash(password,salt),role))
        except sqlite3.IntegrityError:raise HTTPException(409,'이미 사용 중인 아이디예요.') from None
        return {'id':uid,'username':username.lower(),'nickname':nickname,'role':role}
    def login(self,username,password):
        with self.db() as db:row=db.execute('SELECT * FROM users WHERE username=?',(username.lower(),)).fetchone()
        digest=password_hash(password,row['salt'] if row else '0'*32)
        if not row or not secrets.compare_digest(digest,row['digest']):raise HTTPException(401,'아이디 또는 비밀번호를 확인해 주세요.')
        return {key:row[key] for key in ('id','username','nickname','role')}
    def session(self,user):
        token=secrets.token_urlsafe(32)
        with self.db() as db:
            db.execute('DELETE FROM sessions WHERE expires<?',(int(time.time()),))
            db.execute('INSERT INTO sessions VALUES (?,?,?)',(hashlib.sha256(token.encode()).hexdigest(),user['id'],int(time.time())+TTL))
        return token
    def identify(self,token):
        if not token:return None
        with self.db() as db:
            row=db.execute('SELECT u.id,u.username,u.nickname,u.role FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.digest=? AND s.expires>?',(hashlib.sha256(token.encode()).hexdigest(),int(time.time()))).fetchone()
        return dict(row) if row else None
    def has_book(self,user_id,book_id):
        with self.db() as db:return db.execute('SELECT 1 FROM shelves WHERE user_id=? AND book_id=?',(user_id,book_id)).fetchone() is not None
    def revoke(self,token):
        with self.db() as db:db.execute('DELETE FROM sessions WHERE digest=?',(hashlib.sha256(token.encode()).hexdigest(),))

def current_user(request):
    return request.app.state.accounts.identify(request.cookies.get(COOKIE))
def require_user(request):
    user=current_user(request)
    if not user:raise HTTPException(401,'로그인 후 이용해 주세요.')
    return user

class Login(BaseModel):
    model_config=ConfigDict(extra='forbid')
    username:str=Field(min_length=3,max_length=32,pattern=r'^[a-zA-Z0-9_-]+$')
    password:str=Field(min_length=8,max_length=128)
class Signup(Login):
    nickname:str=Field(min_length=1,max_length=30)

def issue(request,response,user):
    old=request.cookies.get(COOKIE)
    if old:request.app.state.accounts.revoke(old)
    token=request.app.state.accounts.session(user)
    # Bundled Android UI is https://localhost; its HTTPS API session is cross-site.
    native_origin=request.headers.get('origin')=='https://localhost'
    response.set_cookie(COOKIE,token,max_age=TTL,httponly=True,samesite='none' if native_origin else 'strict',secure=native_origin or os.getenv('COOKIE_SECURE')=='1',path='/')
    response.headers['Cache-Control']='no-store'
    return {'user':user}

@router.post('/auth/signup')
def signup(payload:Signup,request:Request,response:Response):
    if not payload.nickname.strip():raise HTTPException(422,'별명을 입력해 주세요.')
    return issue(request,response,request.app.state.accounts.create(payload.username,payload.password,payload.nickname.strip()))

@router.post('/auth/login')
def login(payload:Login,request:Request,response:Response):
    return issue(request,response,request.app.state.accounts.login(payload.username,payload.password))

@router.get('/auth/me')
def me(request:Request,response:Response):
    response.headers['Cache-Control']='no-store'
    return {'user':current_user(request)}

@router.post('/auth/logout')
def logout(request:Request,response:Response):
    request.app.state.accounts.revoke(request.cookies.get(COOKIE,''))
    response.delete_cookie(COOKIE,path='/')
    return {'ok':True}

@router.get('/me/shelf')
def shelf(request:Request,response:Response):
    user=require_user(request);response.headers['Cache-Control']='no-store'
    with request.app.state.accounts.db() as db:rows=db.execute('SELECT book_id FROM shelves WHERE user_id=? ORDER BY added,rowid',(user['id'],)).fetchall()
    return {'book_ids':[r['book_id'] for r in rows]}

@router.post('/me/shelf/{book_id}')
def add_to_shelf(book_id:str,request:Request):
    user=require_user(request)
    if book_id not in request.app.state.catalog.books:raise HTTPException(404,'책을 찾을 수 없어요.')
    with request.app.state.accounts.db() as db:db.execute('INSERT OR IGNORE INTO shelves VALUES (?,?,?)',(user['id'],book_id,int(time.time())))
    return {'book_id':book_id,'added':True}


@router.delete('/me/shelf/{book_id}')
def remove_from_shelf(book_id:str,request:Request):
    user=require_user(request)
    with request.app.state.accounts.db() as db:
        db.execute('DELETE FROM shelves WHERE user_id=? AND book_id=?',(user['id'],book_id))
    return {'book_id':book_id,'removed':True}
