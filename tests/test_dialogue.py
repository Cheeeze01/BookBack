import json

import pytest
from fastapi.testclient import TestClient

from server.ai import AIError
from server.app import app
from server.dialogue import dialogue_kind, parse_answer
from server.discussion import PERSONAS, build_graph

PROFILES = {k: {'name': v[0], 'desc': v[1]} for k, v in PERSONAS.items()}


@pytest.mark.parametrize('question,kind', [
    ('나는 친구들과 등교하는 시간이 제일 재밌어', 'personal'),
    ('나는 등교할 때가 좋아', 'personal'),
    ('친구들과 학교에 갈 때가 가장 행복해', 'personal'),
    ('장미야 나는 친구와 놀 때가 좋아', 'personal'),
    ('나는 책을 읽을 때가 좋아', 'personal'),
    ('난 오늘 급식이 맛있어서 좋았어', 'personal'),
    ('어린왕자랑 장미는 언제 가장 행복하니', 'book'),
    ('어린왕자야 너는 언제 행복하니?', 'book'),
    ('나는 어린왕자가 장미를 떠난 이유가 궁금해', 'book'),
    ('내가 행복할 때와 어린왕자가 행복할 때는 비슷할까?', 'book'),
    ('책에서 근거를 찾아 내 경험과 비교해줘', 'book'),
    ('나는 5장이 제일 좋아', 'book'),
    ('바오밥나무는 왜 위험할까?', 'book'),
    ('제목이 뭐야?', 'book'),
    ('난쟁이는 어떤 기분일까?', 'book'),
])
def test_personal_and_book_intents(question, kind):
    assert dialogue_kind(question, [], PROFILES) == kind


def test_contextual_followups_and_explicit_book_return():
    history = [{'role': 'user', 'content': '나는 등교할 때가 좋아'},
               {'role': 'prince', 'content': '친구와 함께라서 특별한 걸까?'}]
    assert dialogue_kind('왜 그렇게 생각해?', history, PROFILES) == 'personal'
    assert dialogue_kind('도우미야 정리해줘', history, PROFILES) == 'personal'
    assert dialogue_kind('다들 어떻게 생각해?', history, PROFILES) == 'personal'
    continued = history + [{'role': 'user', 'content': '장미야 네 생각은 어때?'},
                           {'role': 'rose', 'content': '마음을 나누니 좋아.'}]
    assert dialogue_kind('왜 그렇게 생각해?', continued, PROFILES) == 'personal'
    assert dialogue_kind('그럼 책 속 여우는 왜 기다렸어?', history, PROFILES) == 'book'
    assert dialogue_kind('바오밥나무는 왜 위험할까?', history, PROFILES) == 'book'
    assert dialogue_kind('어린왕자는 언제 행복해?', history, PROFILES) == 'book'
    assert dialogue_kind('나는 친구가 왜 화났는지 궁금해', history, PROFILES) == 'personal'
    invitation = [{'role': 'user', 'content': '어린왕자는 언제 행복해?'},
                  {'role': 'rose', 'content': '너는 어떤 순간이 즐거웠니?'}]
    assert dialogue_kind('친구들을 만나서!', invitation, PROFILES) == 'personal'
    assert dialogue_kind('책의 근거가 뭐야?', invitation, PROFILES) == 'book'


def test_personal_graph_never_retrieves_and_skips_forced_guide():
    class NoSearch:
        def retrieve(self, *args):
            pytest.fail('personal sharing must not query the book')
    calls = []
    def generate(s, role):
        assert s['dialogue_kind'] == 'personal' and s['sources'] == []
        calls.append(role)
        return '성격에 맞춰 반응해요.'
    base = {'question': '나는 친구들과 등교할 때가 좋아', 'chapter': 5,
            'personas': ['prince', 'rose'], 'history': [], 'mode': 'live'}
    graph = build_graph(NoSearch(), generate=generate)
    result = graph.invoke(base)
    assert calls == ['prince', 'rose']
    assert result['sources'] == [] and all(r['source_ids'] == [] for r in result['replies'])
    assert all('경험 대화' in r['label'] for r in result['replies'])
    calls.clear()
    graph.invoke({**base, 'question': '장미야 나는 등교할 때가 좋아'})
    assert calls == ['rose']


@pytest.mark.parametrize('kind,expected', [('book', ['a', 'b']), ('personal', [])])
def test_model_citations_are_subset_unique_and_limited(kind, expected):
    raw = json.dumps({'reply': '검증 응답', 'source_ids': ['unknown', 'a', 'a', 1, 'b', 'c']})
    result = parse_answer(raw, [{'id': i} for i in 'abc'], kind)
    assert result == {'content': '검증 응답', 'source_ids': expected}


def test_plain_text_and_json_code_fence_fallback_do_not_invent_evidence():
    assert parse_answer('일반 텍스트 답변', [{'id': 'a'}], 'book')['source_ids'] == []
    result = parse_answer('```json\n{"reply":"답변", "source_ids":["a"]}\n```', [{'id': 'a'}], 'book')
    assert result == {'content': '답변', 'source_ids': ['a']}


@pytest.mark.parametrize('raw', ['{"reply":', '{"reply":[]}', '{"reply":""}', '[]'])
def test_broken_structured_answer_is_safe_error(raw):
    with pytest.raises(AIError) as error:
        parse_answer(raw, [], 'book')
    assert error.value.status_code == 502


def test_live_api_personal_then_book_preserves_persona_and_evidence(monkeypatch, tmp_path, shelf_access):
    monkeypatch.setenv('STARBOOK_DATA_DIR', str(tmp_path/'data'))
    monkeypatch.setenv('AI_MODE', 'live')
    monkeypatch.setenv('AI_PROVIDER', 'gemini')
    monkeypatch.setenv('GEMINI_API_KEY', 'mock-not-real')
    calls = []
    def generate(instructions, content):
        context = json.loads(content)
        calls.append(context)
        assert '가장 최근 사용자 질문' in instructions
        assert '본문 사실과 창작/상상' in instructions
        if context['dialogue_kind'] == 'personal':
            assert '인물 설정과 대화 맥락' in instructions
            assert context['book_evidence'] == []
            # Even an incorrectly supplied model citation must not reach the UI.
            return json.dumps({'reply': '함께하는 시간을 소중히 여기는구나.', 'source_ids': ['fake']})
        assert context['book_evidence'] and all(s['chapter'] <= 5 for s in context['book_evidence'])
        return json.dumps({'reply': '책 장면을 함께 생각해 보자.', 'source_ids': [context['book_evidence'][0]['id'], 'fake']})
    monkeypatch.setattr('server.discussion.generate_text', generate)
    with TestClient(app) as client:
        shelf_access(client, 'little-prince')
        data = {'question': '나는 친구들과 등교하는 시간이 제일 재밌어', 'chapter': 5,
                'personas': ['prince', 'rose'], 'history': []}
        personal = client.post('/api/chat', json=data)
        assert personal.status_code == 200
        body = personal.json()
        assert body['sources'] == []
        assert [r['role'] for r in body['replies']] == ['prince', 'rose']
        assert all(r['source_ids'] == [] for r in body['replies'])
        assert len(calls) == 2
        book = client.post('/api/chat', json={**data, 'question': '어린왕자야 책 속 여우는 왜 기다렸어?'})
        assert book.status_code == 200
        body = book.json()
        assert len(body['replies']) == 1 and body['replies'][0]['role'] == 'prince'
        assert body['replies'][0]['source_ids'] == [body['sources'][0]['id']]
