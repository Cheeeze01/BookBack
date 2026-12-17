"""Decode the supplied text, preserve paragraphs, and produce portable browser data."""
import json
import re
import sys
from pathlib import Path
try:
    from .chapter_layout import combine_chapters
except ImportError:
    from chapter_layout import combine_chapters

ROOT = Path(__file__).resolve().parents[1]
TITLES = ['모자일까, 보아뱀일까?', '사막에서 만난 작은 친구', '어느 별에서 왔니?', '아주 작은 별 B612', '바오밥나무를 조심해', '해 지는 풍경', '꽃 한 송이의 소중함', '장미의 마음', '여행을 떠나는 아침', '왕이 사는 별', '박수를 좋아하는 사람', '슬픔에 갇힌 사람', '별을 세는 실업가', '가로등을 켜는 사람', '지리학자의 책', '일곱 번째 별, 지구', '사막에서 만난 뱀', '작은 꽃과의 대화', '메아리가 들리는 산', '장미가 가득한 정원', '여우가 알려 준 비밀', '사람들은 어디로 갈까?', '시간을 아끼는 알약', '함께 찾는 우물', '마음으로 마시는 물', '별이 웃는 밤', '다시 별을 바라보며']


def prepare(source):
    raw = Path(source).read_bytes()
    try:
        text = raw.decode('utf-8-sig')
        encoding = 'utf-8'
    except UnicodeDecodeError:
        text = raw.decode('cp949')
        encoding = 'cp949'
    text = text.replace('\r', '').strip()
    pieces = re.split(r'(?m)^\s*(\d{1,2})\s*$', text)
    assert pieces[1::2] == [str(i) for i in range(2, 28)], 'Expected original chapter markers 2–27'
    chapters = []
    for idx, body in enumerate(pieces[::2], 1):
        paragraphs = [line.strip() for line in body.split('\n') if line.strip()]
        chapters.append({'id': idx, 'title': TITLES[idx-1], 'paragraphs': paragraphs, 'minutes': max(1, round(len(body)/550))})
    chapters, mapping = combine_chapters(chapters)
    book = {'chapterLayoutVersion': 2, 'chapterMapping': mapping, 'id': 'little-prince', 'title': '어린왕자', 'author': '앙투안 드 생텍쥐페리', 'sourceEncoding': encoding, 'editorialNote': '원작의 27개 장을 이야기 흐름에 따라 6개 읽기 장으로 묶었습니다. 본문은 생략하지 않았으며 장 제목과 독서 활동은 이 앱에서 덧붙였습니다. 본문은 첨부 텍스트를 사용하며 원본의 그림은 포함되어 있지 않습니다.', 'chapters': chapters}
    payload = json.dumps(book, ensure_ascii=False, indent=2)
    (ROOT/'data/book.json').write_text(payload, encoding='utf-8')
    (ROOT/'web/book.js').write_text('window.STARBOOK = '+payload+';\n', encoding='utf-8')
    (ROOT/'data/source.txt').write_text(text, encoding='utf-8')
    print(f'Prepared {len(chapters)} chapters, {sum(len(c["paragraphs"]) for c in chapters)} paragraphs ({encoding})')


if __name__ == '__main__':
    prepare(sys.argv[1] if len(sys.argv)>1 else ROOT/'data/source.txt')
