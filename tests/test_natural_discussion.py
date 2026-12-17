import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from server.app import app
from server.dialogue import dialogue_kind, optional_question, parse_answer
from server.discussion import build_graph
from server.grounding import character_context, identity_error
from server.rag import BookIndex
from server.turns import choose_turn

BOOK = next(b for b in json.loads((Path(__file__).resolve().parents[1]/'data/catalog.json').read_text())
            if b['id'] == 'little-prince')
PROFILES = BOOK['personas']


def roles(turn):
    return turn['speakers'] + (['guide'] if turn['include_guide'] else [])


def test_screenshot_conversation_keeps_partner_and_personal_context():
    history = [{'role': 'user', 'content': '장미야 너는 언제가 제일 후회됐어?'},
               {'role': 'rose', 'content': '솔직한 마음을 다 보여주지 못한 때가 후회돼. 너는 후회되는 일이 있을 때 어떻게 하니?'}]
    for question in ('나는 그 일을 잊기 위해서 게임을 해', '게임이 끝나고 나면 그래도 생각을 덜 하게 되는거지',
                     '그래서 기분이 조금 괜찮아져', '그 방법이 나한테는 도움이 돼'):
        kind = dialogue_kind(question, history, PROFILES)
        assert kind == 'personal'
        turn = choose_turn(question, ['prince', 'rose'], history, PROFILES, kind=kind)
        assert roles(turn) == ['rose']
        history += [{'role': 'user', 'content': question}, {'role': 'rose', 'content': '그렇구나. 네게는 도움이 되는 방법이구나.'}]
    assert roles(choose_turn('다들 어떻게 생각해?', ['prince', 'rose'], history, PROFILES, kind='personal')) == ['prince', 'rose', 'guide']
    assert roles(choose_turn('어린왕자야 네 생각은?', ['prince', 'rose'], history, PROFILES, kind='personal')) == ['prince']
    assert dialogue_kind('바오밥나무는 왜 위험할까?', history, PROFILES) == 'book'


@pytest.mark.parametrize('question,expected', [
    ('어린왕자는 그 선택에 대해서 후회 안 해?', ['prince']),
    ('어린 왕자는 조종사를 처음 만났을 때 어떤 생각을 했어?', ['prince']),
    ('장미는 어떤 마음이었니?', ['rose']),
    ('어린왕자가 장미를 떠난 이유는?', ['prince', 'rose']),
    ('이 책에서 기억에 남는 선택은 무엇인가요?', ['prince', 'rose']),
    ('둘의 생각을 비교해줘', ['prince', 'rose', 'guide']),
    ('도우미야 정리해줘', ['guide']),
])
def test_named_subjects_and_guide_participation(question, expected):
    assert roles(choose_turn(question, ['prince', 'rose'], [], PROFILES)) == expected


def test_removed_partner_is_not_silently_added_back():
    history = [{'role': 'user', 'content': '장미야 네 생각은?'}, {'role': 'rose', 'content': '너는 어떤 마음이니?'}]
    assert roles(choose_turn('나는 게임을 해', ['prince'], history, PROFILES, kind='personal')) == ['prince']
    custom = {'rabbit': {'name': '흰 토끼', 'desc': '서두른다'}}
    assert roles(choose_turn('흰 토끼는 그 선택을 후회 안 해?', ['rabbit'], [], custom)) == ['rabbit']


def test_questions_remain_optional_without_any_fallback():
    answer = parse_answer(json.dumps({'reply': '그렇구나. 네게는 도움이 되는구나.', 'followup_question': '', 'source_ids': []}), [], 'personal')
    assert optional_question(answer, 'rose', 'rose', [], [])['content'] == '그렇구나. 네게는 도움이 되는구나.'
    answer = parse_answer(json.dumps({'reply': '같은 장면도 다르게 볼 수 있어.', 'followup_question': '너는 어떤 이유로 그렇게 생각했니?', 'source_ids': []}), [], 'book')
    assert '?' not in optional_question(answer, 'prince', 'rose', [], [])['content']
    asked = optional_question(answer, 'rose', 'rose', [], [])
    assert asked['content'].count('?') == 1
    repeated = optional_question(answer, 'rose', 'rose', [{'role': 'rose', 'content': asked['content']}], [])
    assert '?' not in repeated['content']
    assert '_followup_question' not in asked


def test_optional_followup_is_one_question_and_ignores_invalid_field():
    answer = {'content': '네 생각을 들었어.', 'source_ids': [], '_followup_question': '너는 어떤 마음이었니? 다른 친구는 어땠니?'}
    result = optional_question(answer, 'rose', 'rose', [], [])
    assert result['content'].count('?') == 1
    answer['_followup_question'] = '질문 없음'
    assert optional_question(answer, 'rose', 'rose', [], [])['content'] == '네 생각을 들었어.'


@pytest.mark.parametrize('role,text', [
    ('rose', '나는 내 별을 떠나 다른 별들을 여행하기로 결심했어.'),
    ('rose', '어린왕자가 별을 떠난 것처럼, 나를 아끼던 내 별을 떠나 새로운 세상을 마주하겠다고 결심했어.'),
    ('guide', '어린왕자와 장미가 자신의 별을 떠나 새로운 세상을 마주하기로 한 선택이 인상적이야.'),
])
def test_known_rose_actor_mixup_is_detected(role, text):
    assert identity_error(text, role, BOOK, 6)


@pytest.mark.parametrize('text', [
    '나는 어린왕자가 내 별을 떠나던 날이 기억나.',
    '나는 별을 떠나 여행한 적이 없어.',
    '만약 내가 다른 별로 여행한다면 어떤 마음일까?',
    '나는 다른 별로 여행하고 싶어.',
    '장미가 별을 떠났다는 것은 잘못된 설명이야.',
])
def test_true_actor_negation_and_imagination_are_not_blocked(text):
    assert not identity_error(text, 'rose', BOOK, 6)
    assert not identity_error('나는 별을 떠나 여행했어.', 'rose', {**BOOK, 'id': 'different-story'}, 6)


def test_identity_anchors_respect_chapter_unlocks():
    context = character_context(BOOK, 1, 'prince', PROFILES)
    assert 'rose' not in {p['role'] for p in context['identities']}
    assert not any(f['role'] == 'rose' for f in context['identity_constraints'])
    assert any(f['role'] == 'rose' for f in character_context(BOOK, 2, 'rose', PROFILES)['identity_constraints'])


def test_real_retrieval_finds_first_meeting_and_character_actions(tmp_path):
    source = tmp_path/'source.json';source.write_text(json.dumps(BOOK, ensure_ascii=False))
    index = BookIndex(tmp_path/'book.sqlite3', source)
    captured = []
    def generate(s, role):
        captured.append(s['sources'])
        return '검증 응답'
    graph = build_graph(index, generate=generate, book=BOOK)
    base = {'chapter': 6, 'personas': ['prince', 'rose'], 'history': [], 'mode': 'live'}
    result = graph.invoke({**base, 'question': '어린왕자는 조종사를 처음 만났을 때 어떤 생각을 했어?'})
    assert [r['role'] for r in result['replies']] == ['prince']
    assert result['sources'] and all(s['chapter'] == 1 for s in result['sources'])
    assert any('양 한 마리' in s['text'] and '그려' in s['text'] for s in result['sources'])
    followup = graph.invoke({**base, 'question': '다들 그 장면을 어떻게 생각해?',
                             'history': [{'role': 'user', 'content': '어린왕자는 조종사를 처음 만났을 때 어떤 생각을 했어?'}, *result['replies']]})
    assert all(s['chapter'] == 1 for s in followup['sources'])
    result = graph.invoke({**base, 'question': '이 책에서 가장 기억에 남는 선택은 무엇인가요?'})
    assert any('용서해' in s['text'] or '내가 어리석었어' in s['text'] for s in result['sources'])
    assert len(result['sources']) <= 6 and all(s['chapter'] <= 6 for s in result['sources'])
    result = graph.invoke({**base, 'chapter': 1, 'personas': ['prince'], 'question': '어린왕자야 너는 언제 행복하니?'})
    assert all(s['chapter'] <= 1 for s in result['sources'])


@pytest.mark.parametrize('correct_on_retry', [True, False])
def test_actor_mixup_retries_once_and_never_reaches_next_speaker(correct_on_retry):
    calls = []
    class Index:
        def retrieve(self, *args):
            return [{'id': 'source', 'chapter': 2, 'text': '본문'}]
    def generate(s, role):
        calls.append((role, bool(s.get('repair_note'))))
        if role == 'rose':
            if s.get('repair_note') and correct_on_retry:
                return '내 마음을 솔직하게 말하지 못했던 선택을 돌아보게 돼.'
            return '나는 내 별을 떠나 다른 별들을 여행하기로 결심했어.'
        assert not any('다른 별들을 여행하기로' in r['content'] for r in s['replies'])
        return '확인된 장면을 기준으로 서로의 관점을 보자.'
    result = build_graph(Index(), generate=generate, book=BOOK).invoke(
        {'question': '모두 기억에 남는 선택을 말해줘', 'chapter': 6,
         'personas': ['rose', 'prince'], 'history': [], 'mode': 'live'})
    assert calls == [('rose', False), ('rose', True), ('prince', False), ('guide', False)]
    assert not any('다른 별들을 여행하기로' in r['content'] for r in result['replies'])


def test_api_accepts_user_experience_and_does_not_force_question(monkeypatch, tmp_path, shelf_access):
    monkeypatch.setenv('STARBOOK_DATA_DIR', str(tmp_path/'data'))
    monkeypatch.setenv('AI_MODE', 'live');monkeypatch.setenv('AI_PROVIDER', 'gemini')
    monkeypatch.setenv('GEMINI_API_KEY', 'mock-not-real')
    calls = []
    def generate(instructions, content):
        context = json.loads(content);calls.append(context)
        assert context['book_evidence'] == []
        assert context['character_identity']['speaking_role'] == 'rose'
        return json.dumps({'reply': '그렇구나. 네게는 게임을 하고 나서도 생각이 줄어드는구나.', 'followup_question': '', 'source_ids': []})
    monkeypatch.setattr('server.discussion.generate_text', generate)
    history = [{'role': 'user', 'content': '나는 그 일을 잊기 위해서 게임을 해'},
               {'role': 'rose', 'content': '잠깐 쉬어 가는 방법이 되는구나.'}]
    with TestClient(app) as client:
        shelf_access(client, 'little-prince')
        result = client.post('/api/chat', json={'question': '게임이 끝나고 나면 그래도 생각을 덜 하게 되는거지',
                          'chapter': 6, 'personas': ['prince', 'rose'], 'history': history})
        assert result.status_code == 200
        body = result.json()
        assert [r['role'] for r in body['replies']] == ['rose']
        assert body['sources'] == [] and body['replies'][0]['source_ids'] == []
        assert '?' not in body['replies'][0]['content']
        assert len(calls) == 1 and calls[0]['dialogue_kind'] == 'personal'
