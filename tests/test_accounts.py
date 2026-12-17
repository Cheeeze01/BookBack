import sqlite3
import time
import pytest
from fastapi.testclient import TestClient
from server.app import app

@pytest.fixture
def client(monkeypatch,tmp_path):
    monkeypatch.setenv('STARBOOK_DATA_DIR',str(tmp_path))
    monkeypatch.setenv('ENABLE_TEST_ACCOUNTS','1')
    monkeypatch.setenv('AI_MODE','demo')
    with TestClient(app) as client:yield client

def test_signup_login_logout_and_hashes(client):
    data={'username':'alice','password':'AlicePass!123','nickname':'읽는 고양이'}
    result=client.post('/api/auth/signup',json=data)
    assert result.status_code==200 and result.json()['user']['role']=='user'
    assert 'httponly' in result.headers['set-cookie'].lower()
    assert 'samesite=strict' in result.headers['set-cookie'].lower()
    assert client.get('/api/auth/me').json()['user']['nickname']=='읽는 고양이'
    old_cookie=client.cookies.get('chaekdam_session')
    assert client.post('/api/auth/logout').status_code==200
    assert client.get('/api/auth/me').json()['user'] is None
    assert app.state.accounts.identify(old_cookie) is None
    assert client.post('/api/auth/login',json={'username':'alice','password':'wrongpass'}).status_code==401
    assert client.post('/api/auth/login',json={'username':'ALICE','password':data['password']}).status_code==200
    assert client.post('/api/auth/signup',json={**data,'username':'ALICE'}).status_code==409
    assert client.post('/api/auth/signup',json={**data,'username':'elevated','role':'admin'}).status_code==422
    with app.state.accounts.db() as db:
        row=db.execute('SELECT * FROM users WHERE username=?',('alice',)).fetchone()
        assert row['digest']!=data['password'] and len(row['salt'])==32
        db.execute('UPDATE sessions SET expires=?',(int(time.time())-1,))
    assert client.get('/api/auth/me').json()['user'] is None

def test_only_reader_test_account_is_created(client):
    result=client.post('/api/auth/login',json={'username':'reader','password':'ReaderTest!2026'})
    assert result.status_code==200 and result.json()['user']['role']=='user'
    client.post('/api/auth/logout')
    assert client.post('/api/auth/login',json={'username':'admin','password':'AdminTest!2026'}).status_code==401
    with app.state.accounts.db() as db:
        assert [tuple(row) for row in db.execute('SELECT username,role FROM users')]==[('reader','user')]


def test_existing_admin_becomes_user_without_losing_identity_session_or_shelf(monkeypatch,tmp_path):
    from server.accounts import Accounts
    monkeypatch.delenv('ENABLE_TEST_ACCOUNTS',raising=False)
    store=Accounts(tmp_path/'accounts.sqlite3')
    user=store.create('old-admin','MyExistingPass!2026','기존 별명')
    token=store.session(user)
    with store.db() as db:
        db.execute("UPDATE users SET role='admin' WHERE id=?",(user['id'],))
        db.execute('INSERT INTO shelves VALUES (?,?,?)',(user['id'],'little-prince',123))
        before=dict(db.execute('SELECT * FROM users WHERE id=?',(user['id'],)).fetchone())
    reopened=Accounts(store.path)
    assert reopened.login('old-admin','MyExistingPass!2026')==user
    assert reopened.identify(token)==user
    assert reopened.has_book(user['id'],'little-prince')
    with reopened.db() as db:
        after=dict(db.execute('SELECT * FROM users WHERE id=?',(user['id'],)).fetchone())
        assert after=={**before,'role':'user'}
        assert db.execute("SELECT count(*) FROM users WHERE role!='user'").fetchone()[0]==0
    assert Accounts(store.path).identify(token)==user

def test_shelf_is_scoped_to_authenticated_user(client):
    assert client.post('/api/me/shelf/little-prince').status_code==401
    client.post('/api/auth/login',json={'username':'reader','password':'ReaderTest!2026'})
    for _ in range(2):assert client.post('/api/me/shelf/bremen-musicians').status_code==200
    assert client.post('/api/me/shelf/missing').status_code==404
    assert client.get('/api/me/shelf').json()['book_ids']==['bremen-musicians']
    client.post('/api/auth/logout')
    client.post('/api/auth/signup',json={'username':'another','password':'AnotherPass!123','nickname':'다른 독자'})
    assert client.get('/api/me/shelf').json()['book_ids']==[]
    client.post('/api/auth/login',json={'username':'reader','password':'ReaderTest!2026'})
    assert client.get('/api/me/shelf').json()['book_ids']==['bremen-musicians']
    # Shelf and accounts survive reconstructing the database accessor.
    from server.accounts import Accounts
    reopened=Accounts(app.state.accounts.path)
    assert reopened.login('reader','ReaderTest!2026')['role']=='user'

def test_cross_origin_write_rejected(client):
    assert client.post('/api/auth/login',headers={'Origin':'https://untrusted.example'},json={'username':'reader','password':'ReaderTest!2026'}).status_code==403

def test_book_discussion_has_its_own_search_scope(client):
    client.post('/api/auth/login',json={'username':'reader','password':'ReaderTest!2026'})
    client.post('/api/me/shelf/bremen-musicians')
    payload={'book_id':'bremen-musicians','question':'네 친구는 그 집에서 오래오래 함께 살았습니다','chapter':1,'personas':['donkey']}
    chapter=client.post('/api/chat',json={**payload,'scope':'chapter'}).json()
    whole=client.post('/api/chat',json={**payload,'scope':'book'}).json()
    assert chapter['scope']=='chapter' and chapter['chapter_limit']==1
    assert all(s['chapter']==1 for s in chapter['sources'])
    assert whole['scope']=='book' and whole['chapter_limit']==4
    assert any(s['chapter']==4 for s in whole['sources'])
    assert client.post('/api/chat',json={**payload,'scope':'invalid'}).status_code==422


def test_search_and_discussion_require_current_users_shelf(client):
    payload={'book_id':'bremen-musicians','question':'당나귀','chapter':1,'personas':['donkey']}
    search={'book_id':'bremen-musicians','q':'당나귀','chapter':1}
    assert client.get('/api/catalog').status_code==200
    assert client.get('/api/search',params=search).status_code==401
    assert client.post('/api/chat',json=payload).status_code==401
    client.post('/api/auth/login',json={'username':'reader','password':'ReaderTest!2026'})
    assert client.get('/api/search',params=search).status_code==403
    for scope in ('chapter','book'):
        blocked=client.post('/api/chat',json={**payload,'scope':scope})
        assert blocked.status_code==403 and '책장' in blocked.json()['detail']
    client.post('/api/me/shelf/bremen-musicians')
    assert client.get('/api/search',params=search).status_code==200
    for scope in ('chapter','book'):
        assert client.post('/api/chat',json={**payload,'scope':scope}).status_code==200
    client.post('/api/auth/signup',json={'username':'other-reader','password':'OtherPass!2026','nickname':'다른 독자'})
    assert client.get('/api/search',params=search).status_code==403
    assert client.post('/api/chat',json=payload).status_code==403
    client.post('/api/auth/logout')
    assert client.post('/api/chat',json=payload).status_code==401
