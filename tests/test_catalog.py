from fastapi.testclient import TestClient
from server.app import app
from server.catalog import BookPayload
import json
import subprocess
from pathlib import Path
import pytest

def test_book_scoped_search_and_personas(monkeypatch,tmp_path,shelf_access):
    monkeypatch.setenv('STARBOOK_DATA_DIR',str(tmp_path/'catalog'))
    monkeypatch.setenv('AI_MODE','demo')
    with TestClient(app) as client:
        shelf_access(client,'little-prince','bremen-musicians')
        prince=client.get('/api/search',params={'q':'당나귀','book_id':'little-prince','chapter':6}).json()
        post=client.get('/api/search',params={'q':'당나귀','book_id':'bremen-musicians','chapter':3}).json()
        assert post['sources']
        assert all(s['book_id']=='bremen-musicians' for s in post['sources'])
        assert all(s['book_id']=='little-prince' for s in prince['sources'])
        assert not ({s['id'] for s in prince['sources']}&{s['id'] for s in post['sources']})
        request={'book_id':'bremen-musicians','chapter':1,'question':'당나귀와 개는 왜 집을 떠났니?','personas':['donkey','dog']}
        response=client.post('/api/chat',json=request)
        assert response.status_code==200
        assert [r['name'] for r in response.json()['replies']]==['당나귀','개']
        assert client.post('/api/chat',json={**request,'personas':['fox']}).status_code==422
        assert client.post('/api/chat',json={**request,'chapter':5}).status_code==422
        assert client.post('/api/chat',json={**request,'book_id':'missing'}).status_code==404


def test_browser_normalized_project_catalog_remains_valid(monkeypatch,tmp_path):
    root=Path(__file__).resolve().parents[1]
    script="const L=require('./web/library.js');const fs=require('fs');process.stdout.write(JSON.stringify(JSON.parse(fs.readFileSync('data/catalog.json','utf8')).map(L.validateBook)));"
    books=json.loads(subprocess.check_output(['node','-e',script],cwd=root,encoding='utf-8'))
    for book in books:BookPayload.model_validate(book)
    monkeypatch.setenv('STARBOOK_DATA_DIR',str(tmp_path))
    with TestClient(app) as client:
        public=client.get('/api/catalog')
        assert public.status_code==200
        assert {b['id'] for b in public.json()['books']}=={b['id'] for b in books}
        assert client.get('/api/books').status_code==200

@pytest.mark.parametrize('identity',['guest','reader','legacy-admin'])
def test_book_management_routes_and_files_are_removed(monkeypatch,tmp_path,identity):
    monkeypatch.setenv('STARBOOK_DATA_DIR',str(tmp_path))
    monkeypatch.setenv('ENABLE_TEST_ACCOUNTS','1')
    monkeypatch.setenv('ADMIN_TOKEN','old-token-must-not-restore-admin-privileges')
    with TestClient(app) as client:
        if identity!='guest':
            assert client.post('/api/auth/login',json={'username':'reader','password':'ReaderTest!2026'}).status_code==200
        if identity=='legacy-admin':
            # Even an old session/role cannot recreate removed endpoints.
            with app.state.accounts.db() as db:db.execute("UPDATE users SET role='admin' WHERE username='reader'")
            client.headers['Authorization']='Bearer old-token-must-not-restore-admin-privileges'
        before=client.get('/api/catalog').json()
        for method,path in [('GET','/api/admin/session'),('GET','/admin.html'),('GET','/admin.js'),('POST','/api/books'),('GET','/api/books/cloud-seed'),('PATCH','/api/books/cloud-seed'),('DELETE','/api/books/cloud-seed')]:
            response=client.request(method,path,json={'title':'cannot change'})
            assert response.status_code in (404,405),(method,path,response.status_code)
        assert client.get('/api/catalog').json()==before
        schema=client.get('/openapi.json').json()['paths']
        assert not any('/admin' in path for path in schema)
        assert set(schema['/api/books'])=={'get'}
        assert '/api/books/{book_id}' not in schema
        assert 'delete' in schema['/api/me/shelf/{book_id}']
