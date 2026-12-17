import json
from fastapi.testclient import TestClient
from server.app import app
from server.progress import snapshot

def key(*path):return json.dumps(path,separators=(',',':'),ensure_ascii=False)
def login(client,name='sync-reader'):
    result=client.post('/api/auth/signup',json={'username':name,'password':'SyncReader!2026','nickname':'동기화 독자'})
    assert result.status_code==200
    return result.json()['user']['id']
def patch(client,owner,revision,changes):return client.post('/api/me/progress',json={'owner_id':owner,'revision':revision,'changes':changes})
def change(k,value):return {'key':k,'op':'set','value':value}

def test_account_records_follow_login_on_another_browser_and_persist(client):
    owner=login(client)
    fields={key('books','bremen-musicians','notes','note-a'):{'item':{'id':'note-a','text':'내 생각'},'order':1},key('books','bremen-musicians','bookmarks','1:2'):{'item':{'chapter':1,'paragraph':2},'order':0},key('books','bremen-musicians','readThrough'):2,key('books','bremen-musicians','positions','2','paragraph'):3,key('books','bremen-musicians','drafts','note'):'초안',key('books','bremen-musicians','chats','1','msg-a'):{'item':{'id':'msg-a','content':'대화'},'order':1},key('reading','font'):24}
    first=patch(client,owner,0,[change(k,v) for k,v in fields.items()]);assert first.status_code==200
    with TestClient(app,base_url='https://testserver') as other:
        assert other.get('/api/me/progress',params={'owner_id':owner}).status_code==401
        assert other.post('/api/auth/login',json={'username':'sync-reader','password':'SyncReader!2026'},headers={'Origin':'https://localhost'}).status_code==200
        data=other.get('/api/me/progress',params={'owner_id':owner}).json()
        assert data['entries']==fields and data['revision']==1
    with app.state.accounts.db() as db:assert snapshot(db,owner)['entries']==fields

def test_other_account_and_late_old_account_write_are_rejected(client):
    first=login(client);patch(client,first,0,[change(key('reading','font'),26)])
    second=login(client,'another-reader')
    assert client.get('/api/me/progress',params={'owner_id':first}).status_code==403
    assert patch(client,first,1,[change(key('reading','font'),14)]).status_code==403
    assert client.get('/api/me/progress',params={'owner_id':second}).json()['entries']=={}

def test_revision_conflict_cannot_overwrite_newer_notes(client):
    owner=login(client);k=key('books','little-prince','notes','a')
    assert patch(client,owner,0,[change(k,{'item':{'id':'a','text':'첫 기기'},'order':1})]).status_code==200
    stale=patch(client,owner,0,[change(key('reading','font'),22)])
    assert stale.status_code==409 and k in stale.json()['entries']
    assert patch(client,owner,1,[change(key('reading','font'),22)]).status_code==200
    assert k in client.get('/api/me/progress',params={'owner_id':owner}).json()['entries']

def test_legacy_import_is_additive_and_deleted_records_do_not_return(client):
    owner=login(client);note=key('books','little-prince','notes','old');bookmark=key('books','little-prince','bookmarks','1:0');font=key('reading','font')
    records={note:{'item':{'id':'old','text':'이전 기기 노트'},'order':0},bookmark:{'item':{'chapter':1,'paragraph':0},'order':0},font:20}
    imported=client.post('/api/me/progress/import',json={'owner_id':owner,'entries':records});assert imported.status_code==200
    assert patch(client,owner,1,[{'key':note,'op':'delete'},{'key':bookmark,'op':'delete'},change(font,28)]).status_code==200
    again=client.post('/api/me/progress/import',json={'owner_id':owner,'entries':records}).json()
    assert note not in again['entries'] and bookmark not in again['entries'] and again['entries'][font]==28
    assert again['revision']==2
    # An intentional new bookmark remains possible after deletion.
    assert patch(client,owner,2,[change(bookmark,records[bookmark])]).json()['entries'][bookmark]==records[bookmark]

def test_legacy_read_progress_keeps_the_furthest_read_chapter(client):
    owner=login(client);k=key('books','little-prince','readThrough')
    patch(client,owner,0,[change(k,2)])
    data=client.post('/api/me/progress/import',json={'owner_id':owner,'entries':{k:5}}).json()
    assert data['entries'][k]==5

def test_invalid_paths_and_oversize_transaction_leave_prior_data_intact(client):
    owner=login(client);font=key('reading','font');patch(client,owner,0,[change(font,21)])
    for bad in ['broken',key('books','__proto__','x'),key('sessions','secret'),key('reading','constructor')]:
        assert patch(client,owner,1,[change(font,30),change(bad,'x')]).status_code==422
    assert patch(client,owner,1,[change(key('books','little-prince','drafts','note'),'가'*(1500000))]).status_code==413
    data=client.get('/api/me/progress',params={'owner_id':owner}).json();assert data['revision']==1 and data['entries']=={font:21}

def test_cookie_write_origin_is_checked_for_account_progress(client):
    owner=login(client)
    assert client.post('/api/me/progress',json={'owner_id':owner,'revision':0,'changes':[]},headers={'Origin':'https://untrusted.example'}).status_code==403
    assert client.get('/api/me/progress',params={'owner_id':owner}).headers['cache-control']=='no-store'
