"""Ver16 published-book scope and Android WebView login contract."""
import json
from pathlib import Path
from fastapi.testclient import TestClient
from server.app import app


def test_only_finished_books_are_published_even_with_legacy_runtime(monkeypatch, tmp_path):
    data_dir = tmp_path / 'runtime'
    data_dir.mkdir()
    legacy = json.loads((Path(__file__).resolve().parents[1] / 'data/book.json').read_text(encoding='utf-8'))
    legacy['id'] = 'yellow-umbrella'
    (data_dir / 'legacy.json').write_text(json.dumps(legacy, ensure_ascii=False), encoding='utf-8')
    monkeypatch.setenv('STARBOOK_DATA_DIR', str(data_dir))
    with TestClient(app) as client:
        ids = {book['id'] for book in client.get('/api/catalog').json()['books']}
        assert ids == {'little-prince', 'bremen-musicians', 'giving-tree', 'dog-poop','moon-lost-smile','prince-and-swallow'}
        assert client.get('/api/health').json()['books'] == 6
        assert client.get('/api/books/yellow-umbrella').status_code in (404, 405)
    assert (data_dir / 'legacy.json').exists()


def test_android_origin_can_log_in_with_cross_site_secure_cookie(monkeypatch, tmp_path):
    monkeypatch.setenv('STARBOOK_DATA_DIR', str(tmp_path))
    monkeypatch.setenv('ENABLE_TEST_ACCOUNTS', '1')
    with TestClient(app) as client:
        response = client.post('/api/auth/login', headers={'Origin': 'https://localhost'}, json={'username': 'reader', 'password': 'ReaderTest!2026'})
        assert response.status_code == 200
        cookie = response.headers['set-cookie'].lower()
        assert 'samesite=none' in cookie and 'secure' in cookie and 'httponly' in cookie
        assert response.headers['access-control-allow-origin'] == 'https://localhost'
        session_cookie = response.headers['set-cookie'].split(';', 1)[0]
        assert client.get('/api/auth/me', headers={'Origin': 'https://localhost', 'Cookie': session_cookie}).json()['user'] is not None
