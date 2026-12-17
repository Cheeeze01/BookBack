import json
from fastapi.testclient import TestClient
from server.app import app

def test_book_time_sessions_merge_between_devices_and_keep_existing_notes(client):
    credentials={'username':'time-reader','password':'TimeReader!2026'}
    owner=client.post('/api/auth/signup',json={**credentials,'nickname':'시간 독자'}).json()['user']['id']
    def key(*path):return json.dumps(path,separators=(',',':'))
    note=key('books','bremen-musicians','notes','existing')
    entries={note:{'item':{'id':'existing','text':'이전 메모'},'order':0},key('books','bremen-musicians','timeSessions','web','readingMs'):60000,key('books','bremen-musicians','timeSessions','web','activityMs'):30000}
    assert client.post('/api/me/progress',json={'owner_id':owner,'revision':0,'changes':[{'op':'set','key':k,'value':v} for k,v in entries.items()]}).status_code==200
    with TestClient(app,base_url='https://testserver') as native:
        assert native.post('/api/auth/login',json=credentials,headers={'Origin':'https://localhost'}).status_code==200
        more={key('books','bremen-musicians','timeSessions','android','readingMs'):30000,key('books','bremen-musicians','timeSessions','android','activityMs'):15000}
        assert native.post('/api/me/progress',json={'owner_id':owner,'revision':1,'changes':[{'op':'set','key':k,'value':v} for k,v in more.items()]}).status_code==200
    data=client.get('/api/me/progress',params={'owner_id':owner}).json()
    assert all(data['entries'][k]==v for k,v in {**entries,**more}.items())
    assert client.post('/api/me/progress',json={'owner_id':owner,'revision':1,'changes':[{'op':'set','key':key('books','bremen-musicians','timeSessions','web','readingMs'),'value':1}]}).status_code==409
