import json
import hashlib
import sqlite3
from fastapi.testclient import TestClient
from server.app import app
from server.catalog import BookCatalog

def test_legacy_catalog_order_survives_restart(tmp_path):
    catalog=BookCatalog(tmp_path)
    for book_id in ('new-z','new-a'):
        value={'id':book_id,'title':book_id,'chapters':[{'id':1,'title':'첫 장','paragraphs':['이전에 등록한 본문입니다.']}]}
        with sqlite3.connect(catalog.state_db) as db:
            db.execute('INSERT INTO registered_books VALUES (?)',(book_id,))
            db.execute('INSERT INTO book_order(id) VALUES (?)',(book_id,))
        key=hashlib.sha256(book_id.encode()).hexdigest()[:24]
        (tmp_path/(key+'.json')).write_text(json.dumps(value),encoding='utf-8')
    first={b['id']:b['addedOrder'] for b in BookCatalog(tmp_path).public_books()}
    assert set(first)=={'little-prince','bremen-musicians','giving-tree','dog-poop','moon-lost-smile','prince-and-swallow'}
    with sqlite3.connect(catalog.state_db) as db:
        saved=dict(db.execute('SELECT id,sequence FROM book_order'))
    assert saved['new-z']<saved['new-a']
    assert all((tmp_path/(hashlib.sha256(i.encode()).hexdigest()[:24]+'.json')).exists() for i in ('new-z','new-a'))
    assert {b['id']:b['addedOrder'] for b in BookCatalog(tmp_path).public_books()}==first

def test_personal_shelf_order_breaks_equal_timestamp_ties_and_readdition_moves_to_end(monkeypatch,tmp_path):
    monkeypatch.setenv('STARBOOK_DATA_DIR',str(tmp_path))
    monkeypatch.setenv('ENABLE_TEST_ACCOUNTS','1')
    with TestClient(app) as client:
        client.post('/api/auth/login',json={'username':'reader','password':'ReaderTest!2026'})
        for book_id in ['little-prince','bremen-musicians']:
            assert client.post('/api/me/shelf/'+book_id).status_code==200
        # Deliberately tie timestamps so sequence does not depend on clock resolution.
        with app.state.accounts.db() as db:db.execute('UPDATE shelves SET added=10')
        assert client.get('/api/me/shelf').json()['book_ids']==['little-prince','bremen-musicians']
        client.delete('/api/me/shelf/little-prince')
        client.post('/api/me/shelf/little-prince')
        assert client.get('/api/me/shelf').json()['book_ids']==['bremen-musicians','little-prince']
