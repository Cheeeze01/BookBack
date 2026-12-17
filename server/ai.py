"""Server-only AI providers. The browser never receives an API key."""
import os
import re
from dataclasses import dataclass, field

import httpx
from openai import OpenAI

GEMINI_DEFAULT_MODEL = 'gemini-3.5-flash-lite'
GEMINI_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models/'


class AIError(RuntimeError):
    """Only fixed, non-sensitive messages may be shown to clients."""
    def __init__(self, message, status_code=503):
        super().__init__(message)
        self.public_message = message
        self.status_code = status_code


@dataclass(frozen=True)
class AISettings:
    mode: str
    provider: str
    model: str
    key: str = field(repr=False)


def settings():
    # Default preserves installations that previously configured OpenAI only.
    provider = os.getenv('AI_PROVIDER', 'openai').strip().lower()
    gemini = provider == 'gemini'
    model = os.getenv('GEMINI_MODEL', GEMINI_DEFAULT_MODEL).strip() if gemini else os.getenv('OPENAI_MODEL', '').strip()
    if gemini and model.startswith('models/'):
        model = model[7:]
    key = os.getenv('GEMINI_API_KEY', '').strip() if gemini else os.getenv('OPENAI_API_KEY', '').strip()
    return AISettings(os.getenv('AI_MODE', 'demo').strip().lower(), provider, model, key)


def validate(config):
    if config.mode not in {'demo', 'live'}:
        raise AIError('AI_MODE는 demo 또는 live로 설정해 주세요.')
    if config.mode == 'demo':
        return
    if config.provider not in {'gemini', 'openai'}:
        raise AIError('AI_PROVIDER는 gemini 또는 openai로 설정해 주세요.')
    prefix = 'GEMINI' if config.provider == 'gemini' else 'OPENAI'
    if not config.key or config.key.startswith(('YOUR_', 'PASTE_')):
        raise AIError(f'서버의 .env에 {prefix}_API_KEY를 입력하고 서버를 재시작해 주세요.')
    if not config.model or not re.fullmatch(r'[A-Za-z0-9_.:-]{1,120}', config.model):
        raise AIError(f'서버의 .env에서 {prefix}_MODEL 이름을 확인해 주세요.')


def status():
    config = settings()
    try:
        validate(config)
        ready, message = True, ''
    except AIError as error:
        ready, message = False, error.public_message
    # Configuration readiness only; this endpoint performs no paid API call.
    return {'mode': config.mode, 'provider': config.provider, 'model': config.model,
            'ready': ready, 'configuration_error': message}


def gemini_generate(config, instructions, content):
    payload = {
        'systemInstruction': {'parts': [{'text': instructions}]},
        'contents': [{'role': 'user', 'parts': [{'text': content}]}],
        'generationConfig': {'candidateCount': 1, 'maxOutputTokens': 4096},
    }
    try:
        with httpx.Client(timeout=30) as client:
            response = client.post(
                GEMINI_ENDPOINT + config.model + ':generateContent',
                headers={'x-goog-api-key': config.key}, json=payload,
            )
    except httpx.TimeoutException:
        raise AIError('Gemini 응답 시간이 초과됐어요. 잠시 후 다시 시도해 주세요.', 504) from None
    except httpx.RequestError:
        raise AIError('Gemini 서버에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.') from None
    code = response.status_code
    if code == 429:
        raise AIError('Gemini 사용 한도에 도달했어요. AI Studio의 사용량·할당량을 확인한 뒤 다시 시도해 주세요.', 429)
    if code in {401, 403}:
        raise AIError('Gemini 인증 또는 접근 권한을 확인해 주세요. API 키의 프로젝트·사용 제한·이용 가능 지역을 확인해 주세요.')
    if code == 404:
        raise AIError('Gemini 모델을 찾을 수 없어요. .env의 GEMINI_MODEL을 AI Studio에서 이용 가능한 모델로 바꿔 주세요.')
    if code == 400:
        raise AIError('Gemini 요청이 거절됐어요. .env의 API 키·모델 이름과 해당 프로젝트의 이용 가능 여부를 확인해 주세요.')
    if not 200 <= code < 300:
        raise AIError('Gemini 서버에서 응답을 받지 못했어요. 잠시 후 다시 시도해 주세요.')
    try:
        data = response.json()
        if data.get('promptFeedback', {}).get('blockReason'):
            raise AIError('Gemini 안전 필터로 답변이 제한됐어요. 질문을 바꿔 다시 시도해 주세요.', 502)
        candidates = data.get('candidates') or []
        if not candidates:
            raise AIError('Gemini가 답변을 반환하지 않았어요. 질문을 바꿔 다시 시도해 주세요.', 502)
        candidate = candidates[0]
        if candidate.get('finishReason') not in {None, 'STOP'}:
            raise AIError('Gemini 답변이 완성되지 않았거나 제한됐어요. 질문을 줄이거나 바꿔 다시 시도해 주세요.', 502)
        parts = candidate.get('content', {}).get('parts', [])
        text = '\n'.join(p['text'] for p in parts if isinstance(p.get('text'), str) and not p.get('thought')).strip()
    except (ValueError, TypeError, KeyError, AttributeError):
        raise AIError('Gemini 응답 형식을 읽지 못했어요. 잠시 후 다시 시도해 주세요.', 502) from None
    if not text:
        raise AIError('Gemini가 빈 답변을 반환했어요. 질문을 바꿔 다시 시도해 주세요.', 502)
    return text


def generate_text(instructions, content):
    config = settings()
    validate(config)
    if config.mode != 'live':
        raise AIError('실제 AI를 호출하려면 AI_MODE=live로 실행해 주세요.')
    if config.provider == 'gemini':
        return gemini_generate(config, instructions, content)
    try:
        with OpenAI(api_key=config.key, timeout=25, max_retries=0) as client:
            response = client.responses.create(model=config.model, instructions=instructions,
                                               input=content, max_output_tokens=650, store=False)
        text = response.output_text.strip()
    except Exception:
        raise AIError('OpenAI 응답을 받지 못했어요. API 키·모델·사용량과 연결 상태를 확인해 주세요.') from None
    if not text:
        raise AIError('OpenAI가 빈 답변을 반환했어요. 다시 시도해 주세요.', 502)
    return text
