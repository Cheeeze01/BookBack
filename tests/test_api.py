from fastapi.testclient import TestClient
from server.app import app


def test_api_demo_and_validation(monkeypatch,tmp_path,shelf_access):
    monkeypatch.setenv('STARBOOK_DATA_DIR',str(tmp_path/'catalog'))
    monkeypatch.setenv('AI_MODE','demo')
    with TestClient(app) as client:
        shelf_access(client,'little-prince')
        health=client.get('/api/health').json()
        assert health['mode']=='demo' and health['chapters']==27 and health['books']==6
        assert client.get('/').status_code==200
        assert client.get('/api/search',params={'q':'장미','chapter':2}).status_code==200
        assert client.get('/api/search',params={'q':'장미','chapter':7}).status_code==422
        payload={'question':'어떤 그림이었니?','chapter':1,'personas':['pilot']}
        result=client.post('/api/chat',json=payload)
        assert result.status_code==200
        assert result.json()['mode']=='demo'
        assert [r['role'] for r in result.json()['replies']]==['pilot']
        for patch in ({'personas':['fox']},{'personas':['pilot','pilot']},{'chapter':7},{'question':' '},{'personas':[]}):
            assert client.post('/api/chat',json={**payload,**patch}).status_code==422


def test_live_misconfiguration_is_explicit(monkeypatch,tmp_path,shelf_access):
    monkeypatch.setenv('STARBOOK_DATA_DIR',str(tmp_path/'catalog'))
    monkeypatch.setenv('AI_MODE','live')
    monkeypatch.delenv('OPENAI_API_KEY',raising=False)
    monkeypatch.delenv('OPENAI_MODEL',raising=False)
    with TestClient(app) as client:
        shelf_access(client,'little-prince')
        assert client.get('/api/health').json()['ready'] is False
        result=client.post('/api/chat',json={'question':'그림','chapter':1,'personas':['pilot']})
        assert result.status_code==503
        assert 'Traceback' not in result.text
