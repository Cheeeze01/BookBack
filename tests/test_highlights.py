import json
from fastapi.testclient import TestClient
from server.app import app

def test_highlight_quote_colors_memo_and_deletion_follow_the_account(client):
    data={'username':'highlight-reader','password':'HighlightReader!2026','nickname':'형광펜 독자'}
    result=client.post('/api/auth/signup',json=data);assert result.status_code==200;owner=result.json()['user']['id']
    record={'id':'highlight-a','chapter':1,'ranges':[{'paragraph':0,'start':0,'end':3,'quote':'옛날에'},{'paragraph':1,'start':0,'end':3,'quote':'당나귀'}],'quote':'옛날에\n당나귀','color':'pink','memo':'이 문구에 남긴 나의 생각','createdAt':1,'updatedAt':1}
    entries={json.dumps(['books','bremen-musicians','highlights','highlight-a',field],ensure_ascii=False,separators=(',',':')):value for field,value in record.items()}
    assert client.post('/api/me/progress',json={'owner_id':owner,'revision':0,'changes':[{'op':'set','key':k,'value':v} for k,v in entries.items()]}).status_code==200
    with TestClient(app,base_url='https://testserver') as other:
        assert other.post('/api/auth/login',headers={'Origin':'https://localhost'},json={k:v for k,v in data.items() if k!='nickname'}).status_code==200
        seen=other.get('/api/me/progress',params={'owner_id':owner});assert seen.status_code==200 and seen.json()['entries']==entries
        edited=dict(entries);memo=next(k for k in entries if json.loads(k)[-1]=='memo');color=next(k for k in entries if json.loads(k)[-1]=='color');edited[memo]='다른 기기에서 수정한 메모';edited[color]='blue'
        assert other.post('/api/me/progress',json={'owner_id':owner,'revision':1,'changes':[{'op':'set','key':memo,'value':edited[memo]},{'op':'set','key':color,'value':'blue'}]}).status_code==200
    assert client.get('/api/me/progress',params={'owner_id':owner}).json()['entries']==edited
    deleted=client.post('/api/me/progress',json={'owner_id':owner,'revision':2,'changes':[{'op':'delete','key':k} for k in entries]});assert deleted.status_code==200
    old_import=client.post('/api/me/progress/import',json={'owner_id':owner,'entries':entries}).json();assert old_import['entries']=={} and len(old_import['deleted'])==len(entries)
