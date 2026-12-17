import json
from unittest.mock import patch
from server.app import app
from server.ai import AIError

def prepare(client):
    result=client.post('/api/auth/signup',json={'username':'topic-reader','password':'TopicReader!2026','nickname':'토의 독자'})
    owner=result.json()['user']['id'];assert client.post('/api/me/shelf/bremen-musicians').status_code==200
    return owner

def test_topics_require_login_shelf_and_a_read_chapter(client):
    body={'book_id':'bremen-musicians','chapter':1}
    assert client.post('/api/topics',json=body).status_code==401
    owner=client.post('/api/auth/signup',json={'username':'no-shelf','password':'TopicReader!2026','nickname':'독자'}).json()['user']['id']
    assert client.post('/api/topics',json=body).status_code==403
    client.post('/api/me/shelf/bremen-musicians')
    assert client.post('/api/topics',json={**body,'chapter':2}).status_code==422
    assert client.post('/api/topics',json=body).json()['mode']=='demo'
    client.post('/api/me/progress/import',json={'owner_id':owner,'entries':{json.dumps(['books','bremen-musicians','readThrough'],separators=(',',':')):0}})
    assert client.post('/api/topics',json=body).status_code==200
    assert client.post('/api/topics',json={**body,'chapter':0}).status_code==422

def test_live_topic_calls_ai_with_only_selected_chapter_and_excludes_future_characters(client,monkeypatch):
    prepare(client);monkeypatch.setenv('AI_MODE','live')
    with patch('server.topics.generate_text',return_value='당나귀와 개가 함께 길을 가기로 한 선택을 어떻게 생각하나요?') as generate:
        result=client.post('/api/topics',json={'book_id':'bremen-musicians','chapter':1,'recent':['함께 가면 좋을까?']})
        assert result.status_code==200 and result.json()['mode']=='live'
        instructions,content=generate.call_args.args;payload=json.loads(content)
        assert payload['chapter']==1 and payload['avoid_topics']==['함께 가면 좋을까?']
        assert payload['chapter_text']=='\n'.join(app.state.catalog.books['bremen-musicians']['chapters'][0]['paragraphs'])[:10000]
        assert '고양이' not in content and '수탉' not in content
        assert '이후 장' in instructions and '열린 질문' in instructions

def test_topics_share_the_existing_ai_quota(client,monkeypatch):
    prepare(client);monkeypatch.setenv('PUBLIC_DEPLOYMENT','1');monkeypatch.setenv('CHAT_HOURLY_PER_USER','1')
    assert client.post('/api/topics',json={'book_id':'bremen-musicians','chapter':1}).status_code==200
    body={'book_id':'bremen-musicians','chapter':1,'question':'왜 함께 갔어?','personas':['donkey'],'scope':'chapter'}
    assert client.post('/api/chat',json=body).status_code==429

def test_ai_failure_is_reported_without_leaking_provider_details(client,monkeypatch):
    prepare(client);monkeypatch.setenv('AI_MODE','live')
    for error,code in [(AIError('잠시 후 다시 시도해 주세요.',429),429),(RuntimeError('sensitive-provider-detail'),503)]:
        with patch('server.topics.generate_text',side_effect=error):
            result=client.post('/api/topics',json={'book_id':'bremen-musicians','chapter':1})
            assert result.status_code==code and 'sensitive-provider-detail' not in result.text

def test_topics_only_unlock_after_saved_answer_and_actual_reading(client):
    owner=prepare(client)
    entries={json.dumps(['books','bremen-musicians','readThrough'],separators=(',',':')):2}
    client.post('/api/me/progress/import',json={'owner_id':owner,'entries':entries})
    assert client.post('/api/topics',json={'book_id':'bremen-musicians','chapter':2}).status_code==422
    entries[json.dumps(['books','bremen-musicians','eventAnswers','1','text'],separators=(',',':'))]='생각 저장'
    client.post('/api/me/progress/import',json={'owner_id':owner,'entries':entries})
    assert client.post('/api/topics',json={'book_id':'bremen-musicians','chapter':2}).status_code==200
