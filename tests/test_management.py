import hashlib
import json
import sqlite3
import pytest
from pydantic import ValidationError
from fastapi.testclient import TestClient
from server.app import app
from server.catalog import BookCatalog,BookPayload

PNG='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a1XkAAAAASUVORK5CYII='

@pytest.fixture
def client(monkeypatch,tmp_path):
    monkeypatch.setenv('STARBOOK_DATA_DIR',str(tmp_path/'runtime'))
    monkeypatch.setenv('ENABLE_TEST_ACCOUNTS','1')
    monkeypatch.setenv('AI_MODE','demo')
    with TestClient(app) as client:yield client

def login(client,username='reader'):
    assert client.post('/api/auth/login',json={'username':username,'password':'ReaderTest!2026'}).status_code==200

def book(book_id='image-book',cover=PNG):
    return {'id':book_id,'title':'이미지 표지 책','author':'새 작가','coverImage':cover,'chapters':[{'id':1,'title':'첫 장','paragraphs':['친구는 도서관에서 책을 읽었습니다.']} ]}

def test_shelf_removal_only_affects_current_user_and_revokes_activity_access(client):
    endpoint='/api/me/shelf/bremen-musicians'
    assert client.delete(endpoint).status_code==401
    login(client,'reader');reader_id=client.get('/api/auth/me').json()['user']['id']
    client.post(endpoint)
    client.post('/api/auth/signup',json={'username':'second-reader','password':'SecondPass!2026','nickname':'다른 독자'})
    other_id=client.get('/api/auth/me').json()['user']['id'];client.post(endpoint)
    login(client,'reader')
    assert client.delete(endpoint).status_code==200
    assert client.delete(endpoint).status_code==200
    assert client.get('/api/me/shelf').json()['book_ids']==[]
    assert not app.state.accounts.has_book(reader_id,'bremen-musicians')
    assert app.state.accounts.has_book(other_id,'bremen-musicians')
    assert 'bremen-musicians' in app.state.catalog.books
    payload={'book_id':'bremen-musicians','question':'당나귀','chapter':1,'personas':['donkey']}
    assert client.post('/api/chat',json=payload).status_code==403
    client.post(endpoint)
    assert client.post('/api/chat',json=payload).status_code==200


def test_legacy_registered_books_metadata_and_tombstones_survive_restart(client):
    directory=app.state.catalog.directory
    edited={**app.state.catalog.books['little-prince'],'title':'이전에 수정한 제목','author':'이전 작가','gradeMin':2,'gradeMax':4,'estimatedMinutes':20,'tags':['우정','배려'],'coverImage':PNG}
    custom=book('legacy-custom-book')
    # Construct storage written by Ver14; Ver15 exposes no management API.
    with sqlite3.connect(app.state.catalog.state_db) as db:
        for item in [edited,custom]:db.execute('INSERT OR IGNORE INTO registered_books VALUES (?)',(item['id'],))
        db.execute("INSERT INTO deleted_books VALUES ('bremen-musicians')")
    for item in [edited,custom]:
        key=hashlib.sha256(item['id'].encode()).hexdigest()[:24]
        (directory/(key+'.json')).write_text(json.dumps(item,ensure_ascii=False),encoding='utf-8')
    for _ in range(2):
        restored=BookCatalog(directory)
        assert 'bremen-musicians' not in restored.books
        assert restored.books['little-prince']==BookPayload.model_validate(edited).model_dump()
        assert custom['id'] not in restored.books
        custom_path=directory/(hashlib.sha256(custom['id'].encode()).hexdigest()[:24]+'.json')
        assert json.loads(custom_path.read_text(encoding='utf-8'))==custom

@pytest.mark.parametrize('cover',['https://example.com/cover.png','javascript:alert(1)','data:image/svg+xml;base64,PHN2Zy8+','data:image/png;base64,bm90IGFuIGltYWdlIGZpbGU=','data:image/png;base64,!!!!'])
def test_invalid_catalog_cover_rejected(cover):
    with pytest.raises(ValidationError):BookPayload.model_validate(book(cover=cover))

@pytest.mark.parametrize('changes',[
    {'gradeMin':0,'gradeMax':2},{'gradeMin':5,'gradeMax':3},
    {'gradeMin':1,'gradeMax':7},{'gradeMin':1.5,'gradeMax':2},{'gradeMin':3},
    {'estimatedMinutes':0},{'estimatedMinutes':1.5},{'estimatedMinutes':True},
    {'title':' '},{'title':None},{'author':None},{'coverImage':None},
    {'tags':['']},{'tags':['x'*31]},{'tags':['태그']*11},{'tags':None}
])
def test_catalog_metadata_still_validated(changes):
    with pytest.raises(ValidationError):BookPayload.model_validate({**book(),**changes})


def test_catalog_metadata_defaults_and_manual_time():
    payload=book(cover='');payload.update(gradeMin=1,gradeMax=2,estimatedMinutes=12,tags=[' 우정 ','우정','모험'])
    result=BookPayload.model_validate(payload)
    assert result.tags==['우정','모험'] and result.estimatedMinutes==12
    payload=book('legacy-book',cover='');payload['category']='기존 주제'
    result=BookPayload.model_validate(payload)
    assert result.gradeMin is None and result.tags==['기존 주제']
    assert result.coverImage=='' and result.coverKind=='type'
