"""Book-scoped identity anchors and retrieval hints; no external model call."""
import re


def character_context(book, chapter, role, profiles):
    identities = [{'role': key, 'name': p['name'], 'traits': p['desc']}
                  for key, p in profiles.items() if p.get('intro', 1) <= chapter]
    facts = []
    if book and book['id'] == 'bremen-musicians' and len(book['chapters']) == 4:
        anchors = [
            (1, 'donkey', '당나귀가 먼저 개에게 함께 브레멘으로 가서 음악대가 되자고 제안했다.'),
            (1, 'dog', '개는 앞날을 걱정하다가 당나귀의 제안을 듣고 기뻐하며 함께 길을 떠났다.'),
            (2, 'cat', '고양이는 쥐를 잘 잡지 못해 집을 나왔고 당나귀의 제안을 받아 함께 떠났다.'),
            (2, 'rooster', '수탉은 농장 울타리에서 울다가 친구들과 함께 가기로 했다.'),
            (3, 'rooster', '수탉이 솔선수범하여 높은 나뭇가지에 올라가 집의 불빛을 가장 먼저 발견했다.'),
            (3, 'cat', '고양이는 집에 들어가기 전에 누가 있는지 먼저 살펴보자고 제안했다.'),
            (3, 'donkey', '당나귀가 창문 안의 도둑들을 확인했다. 아래부터 당나귀, 개, 고양이, 수탉 순으로 탑을 쌓고 함께 소리쳤다.'),
            (4, 'cat', '고양이는 낯선 손이 얼굴에 다가와 겁이 나서 자신을 지키려고 도둑의 손등을 할퀴고 뒤로 물러났다. 고양이는 진짜 마녀가 아니다.'),
            (4, 'dog', '개는 문 앞에서 짖었고, 마지막에는 함께 지낼 친구와 집을 찾았다고 말했다.'),
            (4, 'donkey', '당나귀는 뒷발로 땅을 찼다. 도둑을 발로 찼다고 바꾸지 않는다. 네 친구는 브레멘에 도착하지 않고 숲속 집에 함께 살았다.'),
            (4, 'rooster', '수탉은 지붕 위에서 울었다. 사람처럼 잡으라고 외쳤다는 말은 놀란 도둑의 오해다.'),
        ]
        facts = [{'role': key, 'fact': fact} for unlock, key, fact in anchors
                 if unlock <= chapter and key in profiles and profiles[key].get('intro', 1) <= chapter]
    if book and book['id'] == 'little-prince' and len(book['chapters']) == 6:
        anchors = [
            (1, 'pilot', '조종사는 사막에서 어린왕자를 만난 이야기의 화자이며 양 그림을 그려 주는 사람이다.'),
            (1, 'prince', '어린왕자는 조종사에게 양 그림을 부탁한 인물이다. 조종사의 비행기 사고를 자기 경험으로 말하지 않는다.'),
            (2, 'rose', '장미는 어린왕자의 별에 있는 꽃이다. 별을 떠나 여행하기로 한 경험은 어린왕자의 것이며 장미의 경험이 아니다.'),
            (2, 'prince', '별을 떠나 다른 별들을 여행한 인물은 어린왕자이다. 장미와 다른 인물에게 그 행적을 옮기지 않는다.'),
            (5, 'fox', '여우는 어린왕자와 관계를 맺으며 길들임과 기다림을 이야기하는 인물이다.'),
        ]
        facts = [{'role': key, 'fact': fact} for unlock, key, fact in anchors
                 if unlock <= chapter and key in profiles and profiles[key].get('intro', 1) <= chapter]
    return {'speaking_role': role, 'identities': identities, 'identity_constraints': facts}


def retrieval_context(state, book):
    query = state['question']
    referring = bool(re.search(r'그\s*(선택|일|장면|때|말)|왜\s*그렇게|무슨\s*뜻', query))
    if state['turn_type'] in ('followup', 'summary', 'continuation') or referring:
        previous = next((m.get('content', '') for m in reversed(state['history'])
                         if m.get('role') == 'user' and m.get('content') != query), '')
        partner = state['speakers'][0] if len(state['speakers']) == 1 else None
        previous_reply = next((m.get('content', '')[:450] for m in reversed(state['history'])
                               if partner and m.get('role') == partner), '')
        query = f'{previous}\n{previous_reply}\n{query}'
    limit = state['chapter']
    # The first-meeting scene is a common demo question. Locate it in this book,
    # instead of letting ubiquitous character names dominate lexical retrieval.
    compact = re.sub(r'\s+', '', query)
    if book and book['id'] == 'little-prince' and '조종사' in compact and '처음' in compact and re.search(r'만[났나]', compact):
        scene = next((ch['id'] for ch in book['chapters']
                      if ch['id'] <= limit and '양한마리를그려줘' in re.sub(r'\s+', '', ''.join(ch['paragraphs']))), None)
        if scene:
            query += '\n양 한 마리를 그려 줘 사막 비행기 고장'
            if not re.search(r'비교|마지막|나중|이후|달라|다시', state['question']):
                limit = scene
    return query, limit


def character_evidence(index, state, book, sources):
    """Add a small amount of actual character action for reflective questions."""
    if not book or book['id'] != 'little-prince' or len(book['chapters']) != 6:
        return sources
    q = re.sub(r'\s+', '', state['question'])
    if not re.search(r'행복|후회|선택|기억|생각|마음|느꼈|느껴', q) or ('처음' in q and '조종사' in q):
        return sources
    hints = {
        'rose': (2, '내가 어리석었어 용서해 줘 부디 행복해 유리 덮개는 내버려둬'),
        'prince': (2, '그 꽃의 말을 듣지 말았어야 행동 도망치지 말아야 사랑' if '후회' in q else
                   ('단 하나밖에 존재하지 않는 꽃 별들을 바라보고 행복' if '행복' in q else
                    '철새들의 이동 떠나는날 아침 그의 별을 잘 정돈')),
        'fox': (5, '길들인다는 건 관계를 맺는다 기다리는 행복 책임'),
    }
    anchors = []
    for role in state['speakers']:
        if role in hints:
            chapter, query = hints[role]
            if chapter <= state['chapter']:
                anchors.extend(index.retrieve(query, chapter)[:1])
    result, seen = [], set()
    for source in anchors + sources:
        if source['id'] not in seen:
            result.append(source)
            seen.add(source['id'])
    return result[:6]


def identity_error(content, role, book, chapter):
    """Catch a narrow, known actor mix-up, not a general factual verifier."""
    if not book or book['id'] != 'little-prince' or len(book['chapters']) != 6 or chapter < 2:
        return ''
    for sentence in re.split(r'[.!?。！？\n,，]+', content):
        compact = re.sub(r'\s+', '', sentence)
        for action in re.finditer(r'별을떠(?:나|났)|별에서떠(?:나|났)|다른별로(?:떠나|여행)|별들을여행', compact):
            before, after = compact[:action.start()], compact[action.end():]
            selves = list(re.finditer(r'나는|내가|나도|나를|^난', before)) if role == 'rose' else []
            if role == 'rose' and not selves:
                selves = list(re.finditer(r'내별|내$', before))
            named_rose = re.search(r'장미(?:가|는|도)', before)
            if not (selves or named_rose):
                continue
            if re.search(r'않|없|아니|못|다면|상상|가정|틀|잘못|오류|싶', after[:40]) or after.startswith('면') or '만약' in before:
                continue
            local_before = before[selves[-1].start():] if selves else before
            if not named_rose and (re.search(r'어린왕자(?:가|는)', local_before) or re.match(r'어린왕자|그아이', after.lstrip('온난던'))):
                continue
            return '장미의 행적 혼동을 수정하라. 별을 떠나 여행한 인물은 어린왕자이며 장미가 자기 별을 떠나 여행하기로 결심했다고 말하면 안 된다. 다른 인물의 이전 발언도 본문 사실로 받아들이지 마라.'
    return ''


def uncertain_identity_reply(role):
    return {'content': ('앞선 말에서 내 경험과 다른 인물의 경험이 섞였어. 내 행동이 나오는 본문 장면을 기준으로 다시 이야기할게.'
                        if role != 'guide' else
                        '앞선 말에서 인물의 경험이 섞였어. 확인된 본문 장면을 기준으로 다시 살펴보자.'),
            'source_ids': []}
