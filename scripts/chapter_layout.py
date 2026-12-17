"""Six reading sections; retain every source paragraph in its original order."""
GROUPS = [
    (1, 4, '사막에서 만난 어린왕자'),
    (5, 9, '작은 별과 소중한 장미'),
    (10, 15, '여섯 별을 여행하다'),
    (16, 20, '지구에서 만난 풍경과 외로움'),
    (21, 25, '여우의 비밀과 사막의 우물'),
    (26, 27, '작별, 그리고 웃는 별'),
]


def combine_chapters(original):
    assert [c['id'] for c in original] == list(range(1, 28))
    chapters, mapping = [], []
    for new_id, (start, end, title) in enumerate(GROUPS, 1):
        paragraphs, text_offset = [], 0
        for old in original[start-1:end]:
            mapping.append({'oldChapter': old['id'], 'chapter': new_id,
                            'paragraphOffset': len(paragraphs),
                            'paragraphCount': len(old['paragraphs']),
                            'textOffset': text_offset})
            paragraphs.extend(old['paragraphs'])
            text_offset += len('\n'.join(old['paragraphs'])) + 1
        chapters.append({'id': new_id, 'title': title, 'paragraphs': paragraphs,
                         'minutes': max(1, round(sum(map(len, paragraphs))/550))})
    return chapters, mapping
