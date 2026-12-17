"""Bremen content, chapter boundaries, persona prompts and existing API flow."""
import json
import re
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from server.app import app
from server.catalog import BookPayload
from server.discussion import build_graph
from server.dialogue import dialogue_kind
from server.grounding import character_context
from server.rag import BookIndex
from server.turns import choose_turn

ROOT = Path(__file__).resolve().parents[1]
BOOK = json.loads((ROOT/'data/books/bremen-musicians.json').read_text(encoding='utf-8'))
PROFILES = BOOK['personas']


@pytest.mark.parametrize('question', ['나는 번개가 무서워', '나는 부드러운 베개가 좋아', '나는 학교에서 자기소개를 했어'])
def test_short_dog_name_does_not_capture_everyday_words(question):
    assert dialogue_kind(question, [], PROFILES) == 'personal'


def test_short_dog_subject_and_unrelated_word_are_distinguished():
    assert choose_turn('개는 어떤 마음이었니?', list(PROFILES), [], PROFILES)['speakers'] == ['dog']
    assert choose_turn('베개는 어떤 느낌일까?', list(PROFILES), [], PROFILES)['speakers'] == list(PROFILES)
    assert dialogue_kind('개가 왜 기뻐했어?', [], PROFILES) == 'book'


def test_approved_story_is_preserved_and_catalog_valid():
    parts = re.split(r'(?m)^(\d)장\. (.+)\n', (ROOT/'data/sources/브레멘음악대.txt').read_text(encoding='utf-8'))
    chapters = [{'id': int(parts[i]), 'title': parts[i+1], 'paragraphs': parts[i+2].strip().split('\n\n')}
                for i in range(1, len(parts), 3)]
    assert BOOK['chapters'] == chapters
    validated = BookPayload.model_validate(BOOK)
    assert len(validated.chapters) == 4
    assert [a['answer'] for a in BOOK['activities']] == [True, True, False, False]
    assert next(b for b in json.loads((ROOT/'data/catalog.json').read_text(encoding='utf-8'))
                if b['id'] == BOOK['id']) == BOOK


@pytest.mark.parametrize('role,name', [('donkey','당나귀야'),('dog','개야'),('cat','고양이야'),('rooster','수탉아')])
def test_directly_addressed_animal_is_only_speaker(role, name):
    turn = choose_turn(name+' 그때 어떤 마음이었어?', list(PROFILES), [], PROFILES)
    assert turn['speakers'] == [role]
    assert not turn['include_guide']


def test_anchors_unlock_without_ending_spoilers():
    early = character_context(BOOK, 1, 'dog', PROFILES)
    assert {p['role'] for p in early['identities']} == {'donkey','dog'}
    text = json.dumps(early, ensure_ascii=False)
    assert not any(s in text for s in ['할퀴','불빛','숲속 집'])
    third = json.dumps(character_context(BOOK, 3, 'cat', PROFILES), ensure_ascii=False)
    assert '먼저 살펴보자' in third and '가장 먼저 발견' in third
    assert '할퀴' not in third
    final = json.dumps(character_context(BOOK, 4, 'cat', PROFILES), ensure_ascii=False)
    assert '손등' in final and '진짜 마녀가 아니다' in final and '도착하지 않고' in final


def test_live_prompt_persona_and_personal_followup_without_retrieval(monkeypatch, tmp_path):
    index = BookIndex(tmp_path/'index.sqlite3', ROOT/'data/books/bremen-musicians.json')
    calls = []
    def generate(instructions, content):
        context = json.loads(content)
        calls.append((instructions, context))
        ids = [s['id'] for s in context['book_evidence'][:1]]
        return json.dumps({'reply':'네 마음을 들려줘서 고마워.', 'followup_question':'', 'source_ids':ids})
    monkeypatch.setattr('server.discussion.generate_text', generate)
    graph = build_graph(index, book=BOOK)
    base = {'chapter':4, 'personas':list(PROFILES), 'history':[], 'mode':'live'}
    result = graph.invoke({**base, 'question':'고양이야 왜 도둑의 손등을 할퀴었어?'})
    assert [r['role'] for r in result['replies']] == ['cat']
    instructions, context = calls[-1]
    assert PROFILES['cat']['desc'] in instructions
    assert '쉬운 말' in instructions
    assert context['book_evidence']
    assert any('손등' in s['text'] for s in context['book_evidence'])
    assert all(s['book_id']=='bremen-musicians' and s['chapter']<=4 for s in context['book_evidence'])
    def forbidden(*args):
        raise AssertionError('Personal experience must skip retrieval')
    monkeypatch.setattr(index, 'retrieve', forbidden)
    result = graph.invoke({**base, 'question':'나는 친구들과 힘을 합쳐 교실 청소를 했어',
                           'history':[{'role':'user','content':'고양이야 네 생각은?'},
                                      {'role':'cat','content':'너는 친구들과 함께한 경험이 있어?'}]})
    assert result['dialogue_kind']=='personal'
    assert [r['role'] for r in result['replies']] == ['cat']
    assert calls[-1][1]['book_evidence']==[]
    assert result['replies'][0]['source_ids']==[]
    assert '?' not in result['replies'][0]['content']


def test_bremen_api_shelf_unlocks_sources_and_four_person_discussion(monkeypatch,tmp_path,shelf_access):
    monkeypatch.setenv('STARBOOK_DATA_DIR',str(tmp_path/'catalog'))
    monkeypatch.setenv('AI_MODE','demo')
    with TestClient(app) as client:
        shelf_access(client,'little-prince')
        request={'book_id':'bremen-musicians','chapter':1,'question':'개야 당나귀와 왜 함께 갔어?','personas':['donkey','dog']}
        assert client.post('/api/chat',json=request).status_code==403
        assert client.post('/api/me/shelf/bremen-musicians').status_code==200
        result=client.post('/api/chat',json=request)
        assert result.status_code==200
        assert [r['role'] for r in result.json()['replies']]==['dog']
        assert all(s['book_id']=='bremen-musicians' and s['chapter']==1 for s in result.json()['sources'])
        assert client.post('/api/chat',json={**request,'personas':['cat']}).status_code==422
        assert client.post('/api/chat',json={**request,'personas':['prince']}).status_code==422
        result=client.post('/api/chat',json={**request,'chapter':4,'question':'다들 함께 지낼 집을 찾은 결말에 대해 이야기해줘','personas':list(PROFILES)})
        assert result.status_code==200
        assert [r['role'] for r in result.json()['replies']]==[*PROFILES,'guide']
        assert client.delete('/api/me/shelf/bremen-musicians').status_code==200
        assert client.post('/api/chat',json=request).status_code==403
