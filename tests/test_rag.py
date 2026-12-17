import json
from pathlib import Path
from server.rag import BookIndex, chunks

ROOT = Path(__file__).resolve().parents[1]


def test_full_book_is_present():
    book = json.loads((ROOT/'data/book.json').read_text(encoding='utf-8'))
    assert [c['id'] for c in book['chapters']] == list(range(1,7))
    assert all(c['paragraphs'] for c in book['chapters'])
    assert '\ufffd' not in json.dumps(book,ensure_ascii=False)


def test_chunk_coverage_and_overlap():
    text = ('첫 번째 줄에 이야기가 있어요.\n두 번째 줄에는 새로운 생각이 있어요.\n')*80
    spans = list(chunks(text))
    covered = set()
    for start,end,body in spans:
        assert body==text[start:end]
        assert len(body)<=650
        covered.update(range(start,end))
    assert len(covered)==len(text)
    assert spans[1][0]<spans[0][1]


def test_retrieval_has_sources_and_no_future_chapters(tmp_path):
    index = BookIndex(tmp_path/'test.sqlite3')
    results = index.retrieve('바오밥나무',2)
    assert results and results[0]['chapter']==2
    assert all(r['chapter']<=2 for r in results)
    assert all(r['text'] and r['id'] and r['end']>r['start'] for r in results)
    # The fox chapter must never leak into early reading.
    assert all(r['chapter']<=2 for r in index.retrieve('여우 길들인다는 것',2))
    assert index.retrieve('zzzzzzzzzz',1)==[]
    assert index.stats()['chapters']==6
    count=index.stats()['chunks']
    index.initialize()
    assert index.stats()['chunks']==count


def test_offsets_match_original(tmp_path):
    index=BookIndex(tmp_path/'test.sqlite3')
    book=json.loads((ROOT/'data/book.json').read_text(encoding='utf-8'))
    for s in index.retrieve('어린 왕자',6):
        full='\n'.join(book['chapters'][s['chapter']-1]['paragraphs'])
        assert full[s['start']:s['end']]==s['text']
