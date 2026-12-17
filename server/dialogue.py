"""Conservative, local dialogue routing without an extra model call."""
import json
import re

from .ai import AIError


def dialogue_kind(question, history, profiles):
    """Book questions stay grounded; personal sharing can skip retrieval."""
    compact = re.sub(r'\s+', '', question)
    # These ask for actual book information, even inside a personal sentence.
    explicit_book = re.search(
        r'본문|줄거리|책(?:속|에서|의내용|에나온|에서는)|이책|그책|'
        r'장면|근거|인용|결말|몇장|[0-9]+장|등장인물|주인공|작가|스포일러', compact)
    def narrative_mention(name):
        name = re.sub(r'\s+', '', name)
        # A one-syllable character such as 개 must not match 베개/번개/소개.
        prefix = r'(?<![가-힣a-zA-Z0-9])' if len(name) == 1 else ''
        text = question if len(name) == 1 else compact
        return re.search(prefix + re.escape(name) + r'(?:가|이|를|을|와|과|랑|(?:은|는)(?!\s*어떻게\s*생각|\s*어떤\s*생각))', text)
    narrative = any(narrative_mention(p['name']) for p in profiles.values())
    curious = re.search(r'궁금|알려|설명|모르겠|알고싶', compact)
    if explicit_book or narrative:
        return 'book'

    personal = re.search(r'(?:^|[\s,.!?])(?:(?:나는|저는|내가|제가|나도|저도)(?=\s|[가-힣])|(?:난|전|우리|내|제)(?=\s))', question)
    everyday = re.search(r'등교|학교|친구|가족|엄마|아빠|동생|오늘|어제|주말|운동|게임|급식', compact)
    feeling = re.search(r'좋아|좋았|재밌|재미있|즐거|행복|슬퍼|슬펐|속상|무서|걱정|기뻐|기뻤|싫어|싫었|외로|화났', compact)
    experience_effect = re.search(r'생각.{0,8}(덜|줄|잊)|잊(?:기|어|게)|하고나면|마음.{0,8}(편|가벼|복잡)|도움이(?:돼|되)', compact)
    if (personal and (not curious or everyday)) or (everyday and (feeling or experience_effect)):
        return 'personal'
    if curious:
        return 'book'

    # Short continuations inherit the user's current topic. No stored schema needed.
    if len(compact) <= 160 and history:
        previous = next(((i, m.get('content', '')) for i, m in reversed(list(enumerate(history)))
                         if m.get('role') == 'user' and m.get('content') != question), None)
        previous_kind = dialogue_kind(previous[1], history[:previous[0]], profiles) if previous else 'book'
        continuation = re.search(r'^(왜|그|너|넌|정말|진짜|예를|어째서|어떤점)|정리|요약|다들|모두', compact)
        direct = any(re.search(re.escape(re.sub(r'\s+', '', p['name'])) + r'(야|아|님)', compact)
                     for p in profiles.values())
        if (continuation or direct) and previous_kind == 'personal':
            return 'personal'
        if previous_kind == 'personal' and not re.search(r'[?？]|왜|무엇|뭐|어떻게|언제|누가|어디|어떤', compact):
            return 'personal'
        last_reply = next((m.get('content', '') for m in reversed(history)
                           if m.get('role') != 'user'), '')
        # An answer to an invitation to share an experience is personal too.
        if re.search(r'(너는|넌|너희는|네가|너라면|너에게|네\s*마음|네\s*경험).{0,50}(언제|어떤|무엇|뭐|경험|느낀|좋아|행복|이유|마음)', last_reply.split('\n')[-1]):
            if not re.search(r'왜|어떻게|무슨뜻|정리|요약', compact):
                return 'personal'
    return 'book'


def parse_answer(raw, sources, kind):
    """Only model-selected IDs in this round may become visible evidence."""
    text = raw.strip()
    if text.startswith('```'):
        text = re.sub(r'^```(?:json)?\s*', '', text, flags=re.IGNORECASE)
        text = re.sub(r'\s*```$', '', text)
    try:
        payload = json.loads(text)
    except (ValueError, TypeError):
        # Older models/adapters may answer in plain text; do not invent citations.
        if text.startswith(('{', '[')):
            raise AIError('답변 형식을 확인하지 못했어요. 다시 질문해 주세요.', 502) from None
        return {'content': text, 'source_ids': []}
    if not isinstance(payload, dict) or not isinstance(payload.get('reply'), str) or not payload['reply'].strip():
        raise AIError('답변 형식을 확인하지 못했어요. 다시 질문해 주세요.', 502)
    allowed = {s['id'] for s in sources} if kind == 'book' else set()
    ids = payload.get('source_ids', [])
    if not isinstance(ids, list):
        ids = []
    result = {'content': payload['reply'].strip(),
              'source_ids': list(dict.fromkeys(i for i in ids if isinstance(i, str) and i in allowed))[:2]}
    if isinstance(payload.get('followup_question'), str):
        result['_followup_question'] = payload['followup_question'].strip()[:500]
    return result


def optional_question(answer, role, allowed_role, history, replies):
    """Only a model-chosen, non-repeated question is used. Never append a fallback."""
    result = dict(answer)
    question = result.pop('_followup_question', '')
    tail = re.search(r'(?:^|[.!。！\n])\s*((?:너는|넌|너희는|너라면|네가|그럼\s*너는)[^.!?。！？\n]*[?？])\s*$', result['content'])
    if tail:
        if not question:
            question = tail[1].strip()
        body = result['content'][:tail.start(1)].rstrip()
        if body:
            result['content'] = body
    if role != allowed_role or not question:
        return result
    one = re.match(r'[^?？]*[?？]', question)
    if not one:
        return result
    question = one[0].strip()
    normalized = lambda t: re.sub(r'[\W_]+', '', t)
    recent = normalized(' '.join(m.get('content', '') for m in history[-16:]+replies))
    if normalized(question) not in recent and result['content'][-1:] not in ('?', '？'):
        result['content'] += '\n' + question
    return result
