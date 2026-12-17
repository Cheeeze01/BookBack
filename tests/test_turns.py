import pytest

from server.ai import AIError
from server.discussion import build_graph, PERSONAS
from server.turns import choose_turn


PROFILES = {key: {'name': value[0], 'desc': value[1]} for key, value in PERSONAS.items()}


@pytest.mark.parametrize('question,expected', [
    ('어린왕자야 너는 언제 행복하니?', ['prince']),
    ('어린 왕자야, 너는 언제 행복하니?', ['prince']),
    ('어린왕자에게 질문할게. 언제 행복해?', ['prince']),
    ('어린왕자 언제 행복해?', ['prince']),
    ('조종사는 어떻게 생각해?', ['pilot']),
    ('어린왕자야, 조종사야 각각 말해줘', ['prince', 'pilot']),
    ('도우미야 둘의 의견을 정리해줘', ['guide']),
    ('모두의 의견을 정리해줘', ['guide']),
    ('다들 언제 행복해?', ['pilot', 'prince', 'guide']),
    ('어린왕자가 장미를 떠난 이유는?', ['pilot', 'prince']),
    ('여우와 친구가 되려면?', ['pilot', 'prince']),
])
def test_explicit_turns_and_story_mentions(question, expected):
    turn = choose_turn(question, ['pilot', 'prince'], [], PROFILES)
    assert turn['speakers'] + (['guide'] if turn['include_guide'] else []) == expected


@pytest.mark.parametrize('last_role', ['prince', 'pilot', 'guide'])
def test_followup_keeps_last_speaker(last_role):
    history = [{'role': last_role, 'content': '내 생각이야'}, {'role': 'user', 'content': '왜?'}]
    turn = choose_turn('왜 그렇게 생각해?', ['pilot', 'prince'], history, PROFILES)
    assert turn['speakers'] + (['guide'] if turn['include_guide'] else []) == [last_role]
    # Explicit switching wins over the previous speaker.
    assert choose_turn('조종사야 네 생각은?', ['pilot', 'prince'], history, PROFILES)['speakers'] == ['pilot']


def test_unselected_character_does_not_join_silently():
    with pytest.raises(AIError) as error:
        choose_turn('여우야 너는?', ['pilot', 'prince'], [], PROFILES)
    assert error.value.status_code == 422


def test_generic_custom_book_personas():
    profiles = {'rabbit': {'name': '흰 토끼', 'desc': '서두른다'}}
    assert choose_turn('흰토끼야 어디 가니?', ['rabbit'], [], profiles)['speakers'] == ['rabbit']


def test_graph_routes_calls_and_retrieves_followup_context():
    queries, calls = [], []
    class Index:
        def retrieve(self, query, chapter):
            queries.append((query, chapter))
            return [{'id': 'evidence', 'text': '장면', 'chapter': 1}]
    def generate(state, role):
        calls.append(role)
        assert state['sources'][0]['chapter'] <= state['chapter']
        return '검증 응답'
    graph = build_graph(Index(), generate=generate)
    base = {'chapter': 1, 'personas': ['pilot', 'prince'], 'history': [], 'mode': 'live'}
    result = graph.invoke({**base, 'question': '어린왕자야 너는 언제 행복하니?'})
    assert calls == ['prince']
    assert result['replies'][0]['source_ids'] == ['evidence']
    history = [{'role': 'user', 'content': '어린왕자야 너는 언제 행복하니?'}, *result['replies']]
    graph.invoke({**base, 'question': '왜 그렇게 생각해?', 'history': history})
    assert calls == ['prince', 'prince']
    assert '언제 행복하니' in queries[-1][0]
    graph.invoke({**base, 'question': '모두 의견을 말해줘'})
    assert calls[-3:] == ['pilot', 'prince', 'guide']
    graph.invoke({**base, 'question': '도우미야 정리해줘'})
    assert calls[-1] == 'guide'
