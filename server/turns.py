"""Deterministic turn selection; routing never spends a model request."""
import re

from .ai import AIError


def _address(question, name):
    # Accept 어린왕자 / 어린 왕자, but do not treat story mentions as calls.
    name_pattern = r'\s*'.join(re.escape(c) for c in name if not c.isspace())
    pattern = (
        rf'(?<![가-힣a-zA-Z0-9]){name_pattern}'
        r'(?:야|아|님|씨|[,:，]|\s+(?:너|넌|네가|당신|언제|왜|어떻게|무엇|뭐)|'
        r'(?:에게|한테)(?:\s*(?:물|묻|질문|말|듣|대답|답))|'
        r'(?:은|는)(?:\s*(?:어떻게\s*생각|어떤\s*생각)))'
    )
    match = re.search(pattern, question)
    return match.start() if match else None


def _subject_address(question, name):
    clean_name = re.sub(r'\s+', '', name)
    compact = question if len(clean_name) == 1 else re.sub(r'\s+', '', question)
    prefix = r'(?<![가-힣a-zA-Z0-9])' if len(clean_name) == 1 else ''
    match = re.search(prefix + re.escape(clean_name) +
                      r'(?:은|는).{0,35}(?:후회|행복|생각|마음|느꼈|느껴|어때)', compact)
    return match.start() if match else None


def active_partner(history, selected, profiles):
    """A reply to a solo speaker stays with that speaker, without a new DB field."""
    last_user = next((i for i in range(len(history)-1, -1, -1) if history[i].get('role') == 'user'), -1)
    exchange = history[last_user+1:]
    roles = list(dict.fromkeys(m.get('role') for m in exchange if m.get('role') in selected))
    if len(roles) == 1 and not any(m.get('role') == 'guide' for m in exchange):
        return roles[0]
    questioners = list(dict.fromkeys(m['role'] for m in exchange
                                   if m.get('role') in selected and re.search(r'[?？]\s*$', m.get('content', ''))))
    if len(questioners) == 1:
        return questioners[0]
    if last_user >= 0 and any(_address(history[last_user]['content'], n) is not None
                              for n in ('독서 도우미', '도우미', '진행자')):
        return 'guide'
    return None


def choose_turn(question, selected, history, profiles, kind=None):
    """Explicit addressees > explicit group > short follow-up > open discussion."""
    addressed = []
    for role, profile in profiles.items():
        position = _address(question, profile['name'])
        if position is None and role in selected:
            position = _subject_address(question, profile['name'])
        if position is not None:
            if role not in selected:
                raise AIError(f'등장인물 설정에서 {profile["name"]}을 먼저 선택해 주세요.', 422)
            addressed.append((position, role))
    guide_positions = [_address(question, name) for name in ('독서 도우미', '도우미', '진행자')]
    addressed.extend((p, 'guide') for p in guide_positions if p is not None)
    if addressed:
        roles = list(dict.fromkeys(role for _, role in sorted(addressed)))
        # A directly requested guide responds after the requested characters.
        return {'speakers': [r for r in roles if r != 'guide'],
                'include_guide': 'guide' in roles, 'turn_type': 'addressed'}

    if re.search(r'(정리|요약)\s*(해\s*줘|해\s*줄|해봐|해\s*볼|부탁|좀|해$|해주세요)', question):
        return {'speakers': [], 'include_guide': True, 'turn_type': 'summary'}
    if re.search(r'(다들|모두|너희|각자|다\s*같이|서로의\s*의견)', question):
        return {'speakers': selected, 'include_guide': True, 'turn_type': 'group'}

    compact = re.sub(r'\s+', '', question).strip('?!.,~？！')
    followup = re.fullmatch(
        r'(왜|왜그래|왜그럴까|왜그렇게생각해|왜그렇게생각하니|왜그랬어|'
        r'어째서|정말|진짜|그때는|그럼너는|너는|넌|그래서|예를들면|'
        r'무슨뜻이야|무슨말이야|좀더설명해줘|더설명해줘|조금더말해줘|'
        r'그게무슨뜻이야|어떤점에서|그렇게생각한이유는|너는어때|넌어때|'
        r'너는어떻게생각해|넌어떻게생각해|그럼너는어때)', compact)
    if followup:
        previous = active_partner(history, selected, profiles) or next((m.get('role') for m in reversed(history)
                         if m.get('role') in {*selected, 'guide'}), None)
        if previous:
            return {'speakers': [] if previous == 'guide' else [previous],
                    'include_guide': previous == 'guide', 'turn_type': 'followup'}
    if kind == 'personal':
        partner = active_partner(history, selected, profiles)
        if partner:
            return {'speakers': [] if partner == 'guide' else [partner],
                    'include_guide': partner == 'guide', 'turn_type': 'continuation'}
    compare = bool(re.search(r'비교|공통점|차이|찬반|서로\s*다른|토론|토의', question))
    return {'speakers': selected, 'include_guide': compare, 'turn_type': 'group' if compare else 'open'}
