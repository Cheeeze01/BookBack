from fastapi.testclient import TestClient
from server.app import app
from server.limits import ChatLimits


def test_chat_quota_is_per_user_and_has_a_global_budget():
    limits=ChatLimits()
    assert limits.allow('one',hourly=1,daily=2,now=10)
    assert not limits.allow('one',hourly=1,daily=2,now=11)
    assert limits.allow('two',hourly=1,daily=2,now=12)
    assert not limits.allow('three',hourly=1,daily=2,now=13)
    assert not limits.allow('one',hourly=1,daily=2,now=3610)
    assert limits.allow('one',hourly=1,daily=2,now=86410)
    assert len(limits.counts)==2


def test_android_origin_can_sign_up_and_reuse_secure_session(monkeypatch,tmp_path):
    monkeypatch.setenv('STARBOOK_DATA_DIR',str(tmp_path))
    monkeypatch.setenv('ENABLE_TEST_ACCOUNTS','0')
    monkeypatch.setenv('COOKIE_SECURE','1')
    monkeypatch.setenv('PUBLIC_DEPLOYMENT','1')
    monkeypatch.setenv('CHAT_HOURLY_PER_USER','1')
    monkeypatch.setenv('AI_MODE','demo')
    with TestClient(app,base_url='https://testserver') as client:
        response=client.post('/api/auth/signup',headers={'Origin':'https://localhost'},json={'username':'mobile-reader','password':'MobileReader!2026','nickname':'모바일 독자'})
        assert response.status_code==200
        assert 'Secure' in response.headers['set-cookie']
        assert client.get('/api/auth/me').json()['user']['username']=='mobile-reader'
        assert client.post('/api/me/shelf/little-prince',headers={'Origin':'https://localhost'}).status_code==200
        payload={'book_id':'little-prince','question':'비행사는 누구야?','chapter':1,'personas':['pilot'],'scope':'chapter','history':[]}
        assert client.post('/api/chat',json=payload).status_code==200
        assert client.post('/api/chat',json=payload).status_code==429
        assert client.post('/api/auth/logout',headers={'Origin':'https://unexpected.example'}).status_code==403
