import json
from types import SimpleNamespace

import httpx
import pytest
from fastapi.testclient import TestClient

from server import ai
from server.app import app

SECRET = 'test-key-not-a-real-credential'


@pytest.fixture(autouse=True)
def isolated_ai(monkeypatch):
    for name in ('AI_MODE', 'AI_PROVIDER', 'GEMINI_API_KEY', 'GEMINI_MODEL', 'OPENAI_API_KEY', 'OPENAI_MODEL'):
        monkeypatch.delenv(name, raising=False)


def gemini(monkeypatch):
    monkeypatch.setenv('AI_MODE', 'live')
    monkeypatch.setenv('AI_PROVIDER', 'gemini')
    monkeypatch.setenv('GEMINI_API_KEY', SECRET)


def mock_http(monkeypatch, handler):
    client_class = httpx.Client
    monkeypatch.setattr(ai.httpx, 'Client', lambda **kwargs: client_class(transport=httpx.MockTransport(handler), **kwargs))


def answer(text='테스트 응답'):
    return {'candidates': [{'finishReason': 'STOP', 'content': {'parts': [{'text': text}]}}]}


def test_gemini_api_round_preserves_personas_evidence_history_and_turns(monkeypatch, tmp_path, shelf_access):
    gemini(monkeypatch)
    monkeypatch.setenv('STARBOOK_DATA_DIR', str(tmp_path/'data'))
    calls = []

    def handler(request):
        assert request.url.host == 'generativelanguage.googleapis.com'
        assert request.url.path.endswith('/models/gemini-3.5-flash-lite:generateContent')
        assert request.headers['x-goog-api-key'] == SECRET
        assert SECRET not in str(request.url)
        body = json.loads(request.content)
        instructions = body['systemInstruction']['parts'][0]['text']
        context = json.loads(body['contents'][0]['parts'][0]['text'])
        assert '어린왕자' in instructions and '근거가 부족하면 모른다고' in instructions
        assert context['history'] == [{'role': 'user', 'content': '그림 이야기'}]
        assert context['book_evidence'] and all(s['chapter'] <= 1 for s in context['book_evidence'])
        assert len(context['current_round']) == len(calls)
        calls.append(instructions)
        return httpx.Response(200, json=answer('이전 의견에 답하며 본문을 살펴보자.'))

    with TestClient(app) as client:
        shelf_access(client, 'little-prince')
        mock_http(monkeypatch, handler)
        health = client.get('/api/health').json()
        assert health['ready'] and health['provider'] == 'gemini'
        assert SECRET not in json.dumps(health)
        result = client.post('/api/chat', json={'question': '다들 그림에 대해 이야기해줘', 'chapter': 1, 'personas': ['pilot', 'prince'],
                                               'history': [{'role': 'user', 'content': '그림 이야기'}]})
        assert result.status_code == 200
        assert [r['role'] for r in result.json()['replies']] == ['pilot', 'prince', 'guide']
        assert len(calls) == 3
        profiles = app.state.catalog.books['little-prince']['personas']
        assert profiles['pilot']['desc'] in calls[0] and profiles['prince']['desc'] in calls[1]
        assert '독서 도우미' in calls[2]


def test_demo_never_calls_provider_even_with_key(monkeypatch, tmp_path, shelf_access):
    gemini(monkeypatch)
    monkeypatch.setenv('AI_MODE', 'demo')
    monkeypatch.setenv('STARBOOK_DATA_DIR', str(tmp_path/'data'))
    with TestClient(app) as client:
        shelf_access(client, 'little-prince')
        mock_http(monkeypatch, lambda request: pytest.fail('demo must not call external APIs'))
        assert client.get('/api/health').json()['ready']
        result = client.post('/api/chat', json={'question': '그림', 'chapter': 1, 'personas': ['pilot']})
        assert result.status_code == 200 and result.json()['mode'] == 'demo'


def test_missing_gemini_key_is_reported_without_request(monkeypatch, tmp_path, shelf_access):
    gemini(monkeypatch)
    monkeypatch.delenv('GEMINI_API_KEY')
    monkeypatch.setenv('STARBOOK_DATA_DIR', str(tmp_path/'data'))
    with TestClient(app) as client:
        shelf_access(client, 'little-prince')
        mock_http(monkeypatch, lambda request: pytest.fail('missing key must stop before request'))
        assert not client.get('/api/health').json()['ready']
        result = client.post('/api/chat', json={'question': '그림', 'chapter': 1, 'personas': ['pilot']})
        assert result.status_code == 503 and 'GEMINI_API_KEY' in result.json()['detail']


@pytest.mark.parametrize('code,fragment,status', [(400, '요청이 거절', 503), (401, '인증', 503), (403, '인증', 503),
                                                 (404, '모델', 503), (429, '사용 한도', 429), (503, '서버', 503)])
def test_provider_errors_are_actionable_and_never_echo_response_or_key(monkeypatch, code, fragment, status):
    gemini(monkeypatch)
    mock_http(monkeypatch, lambda request: httpx.Response(code, json={'error': {'message': SECRET}}))
    with pytest.raises(ai.AIError) as error:
        ai.generate_text('설정', '질문')
    assert error.value.status_code == status and fragment in error.value.public_message
    assert SECRET not in str(error.value)


@pytest.mark.parametrize('payload', [
    {'promptFeedback': {'blockReason': 'SAFETY'}}, {},
    {'candidates': [{'finishReason': 'SAFETY', 'content': {'parts': [{'text': '차단 응답'}]}}]},
    {'candidates': [{'finishReason': 'MAX_TOKENS', 'content': {'parts': [{'text': '잘린 응답'}]}}]},
    {'candidates': [{'content': {'parts': [{'thought': True, 'text': '내부 추론'}]}}]},
    {'candidates': [{'content': {'parts': []}}]}, ['malformed'],
])
def test_blocked_empty_and_incomplete_responses_do_not_become_dialogue(monkeypatch, payload):
    gemini(monkeypatch)
    mock_http(monkeypatch, lambda request: httpx.Response(200, json=payload))
    with pytest.raises(ai.AIError) as error:
        ai.generate_text('설정', '질문')
    assert error.value.status_code == 502


def test_only_final_text_parts_are_returned(monkeypatch):
    gemini(monkeypatch)
    payload = answer()
    payload['candidates'][0]['content']['parts'] = [{'thought': True, 'text': '숨긴 추론'}, {'text': '첫 문장'}, {'text': '다음 문장'}]
    mock_http(monkeypatch, lambda request: httpx.Response(200, json=payload))
    assert ai.generate_text('설정', '질문') == '첫 문장\n다음 문장'


@pytest.mark.parametrize('timeout', [True, False])
def test_network_errors_are_sanitized(monkeypatch, timeout):
    gemini(monkeypatch)
    def fail(request):
        error = httpx.ReadTimeout if timeout else httpx.ConnectError
        raise error(SECRET, request=request)
    mock_http(monkeypatch, fail)
    with pytest.raises(ai.AIError) as error:
        ai.generate_text('설정', '질문')
    assert error.value.status_code == (504 if timeout else 503)
    assert SECRET not in str(error.value)


def test_openai_provider_remains_backwards_compatible(monkeypatch):
    monkeypatch.setenv('AI_MODE', 'live')
    monkeypatch.setenv('OPENAI_API_KEY', SECRET)
    monkeypatch.setenv('OPENAI_MODEL', 'previous-model')
    calls = []
    class FakeOpenAI:
        def __init__(self, **kwargs):
            assert kwargs['api_key'] == SECRET
            self.responses = self
        def __enter__(self): return self
        def __exit__(self, *args): pass
        def create(self, **kwargs):
            calls.append(kwargs)
            return SimpleNamespace(output_text=' 기존 OpenAI 응답 ')
    monkeypatch.setattr(ai, 'OpenAI', FakeOpenAI)
    assert ai.generate_text('같은 페르소나', '같은 문맥') == '기존 OpenAI 응답'
    assert calls == [{'model': 'previous-model', 'instructions': '같은 페르소나', 'input': '같은 문맥', 'max_output_tokens': 650, 'store': False}]


def test_bad_provider_and_model_are_rejected_before_network(monkeypatch):
    gemini(monkeypatch)
    monkeypatch.setenv('GEMINI_MODEL', 'models/gemini-3.5-flash-lite')
    assert ai.status()['ready'] and ai.settings().model == ai.GEMINI_DEFAULT_MODEL
    monkeypatch.setenv('GEMINI_MODEL', '../../other?key=leak')
    assert not ai.status()['ready']
    monkeypatch.setenv('AI_PROVIDER', 'unknown')
    assert not ai.status()['ready']
    monkeypatch.setenv('AI_MODE', 'wrong')
    assert not ai.status()['ready']


def test_config_check_does_not_call_ai_or_print_key(monkeypatch, capsys):
    from scripts import check_ai
    gemini(monkeypatch)
    monkeypatch.setattr('sys.argv', ['check_ai', '--config-only'])
    monkeypatch.setattr(check_ai, 'generate_text', lambda *args: pytest.fail('config-only must not call AI'))
    assert check_ai.main() == 0
    assert SECRET not in capsys.readouterr().out
