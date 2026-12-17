import pytest
from fastapi.testclient import TestClient
from server.app import app

@pytest.fixture
def client(monkeypatch,tmp_path):
    monkeypatch.setenv('STARBOOK_DATA_DIR',str(tmp_path))
    monkeypatch.setenv('ENABLE_TEST_ACCOUNTS','0')
    monkeypatch.setenv('AI_MODE','demo')
    with TestClient(app) as value:yield value

@pytest.fixture
def shelf_access():
    """Sign in a reader and explicitly add the books used by an API test."""
    def allow(client,*book_ids):
        result=client.post('/api/auth/signup',json={'username':'shelf-tester','password':'ShelfTest!2026','nickname':'테스트 독자'})
        assert result.status_code==200
        for book_id in book_ids:
            assert client.post('/api/me/shelf/'+book_id).status_code==200
    return allow
