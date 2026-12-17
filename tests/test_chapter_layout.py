import copy
import hashlib
import json
import re
import sqlite3
from pathlib import Path

from server.catalog import BookCatalog, BookPayload

ROOT=Path(__file__).resolve().parents[1]


def prince():
    return next(b for b in json.loads((ROOT/'data/catalog.json').read_text(encoding='utf-8')) if b['id']=='little-prince')


def original_book():
    book=copy.deepcopy(prince())
    chapters=[]
    for entry in book['chapterMapping']:
        body=book['chapters'][entry['chapter']-1]['paragraphs']
        start=entry['paragraphOffset']
        chapters.append({'id':entry['oldChapter'],'title':f"이전 {entry['oldChapter']}장",'paragraphs':body[start:start+entry['paragraphCount']],'minutes':1})
    book['chapters']=chapters
    book.pop('chapterMapping');book.pop('chapterLayoutVersion')
    for name,p in book['personas'].items():p['intro']={'pilot':1,'prince':2,'rose':8,'fox':21}[name]
    return book


def test_six_sections_keep_every_original_paragraph_and_artifact_in_sync():
    book=prince()
    source=(ROOT/'data/source.txt').read_text(encoding='utf-8').replace('\r','').strip()
    pieces=re.split(r'(?m)^\s*(\d{1,2})\s*$',source)
    expected=[line.strip() for body in pieces[::2] for line in body.split('\n') if line.strip()]
    assert len(pieces[::2])==27
    corrections=json.loads((ROOT/'web/prince-corrections.json').read_text(encoding='utf-8'))
    recovered=[]
    for ch in book['chapters']:
        for i,p in enumerate(ch['paragraphs']):
            edit=corrections.get(f"{ch['id']}:{i}")
            if edit:
                assert p==edit['after']
                recovered.append(edit['before'])
            else:recovered.append(p)
    assert recovered==expected
    assert len(book['chapters'])==6
    assert [a['chapter'] for a in book['activities']]==list(range(1,7))
    assert all(1<=p['intro']<=6 for p in book['personas'].values())
    raw=json.loads((ROOT/'data/book.json').read_text(encoding='utf-8'))
    browser=json.loads((ROOT/'web/book.js').read_text(encoding='utf-8').removeprefix('window.STARBOOK = ').strip().removesuffix(';'))
    browser_catalog=json.loads((ROOT/'web/catalog.js').read_text(encoding='utf-8').removeprefix('window.BOOK_CATALOG = ').strip().removesuffix(';'))
    assert raw==browser
    assert raw['chapters']==book['chapters']==browser_catalog[0]['chapters']
    BookPayload.model_validate(book)


def test_existing_registered_seed_upgrades_and_keeps_admin_metadata_on_restart(tmp_path):
    catalog=BookCatalog(tmp_path)
    with sqlite3.connect(catalog.state_db) as db:db.execute("INSERT INTO registered_books VALUES ('little-prince')")
    original=original_book();original.update(title='나의 어린왕자',tags=['기존 태그'])
    key=hashlib.sha256(b'little-prince').hexdigest()[:24]
    (tmp_path/(key+'.json')).write_text(json.dumps(original,ensure_ascii=False),encoding='utf-8')
    restored=BookCatalog(tmp_path)
    book=restored.books['little-prince']
    assert len(book['chapters'])==6
    assert book['title']=='나의 어린왕자' and book['tags']==['기존 태그']
    assert book['chapterLayoutVersion']==2
    assert restored.indexes['little-prince'].stats()['chapters']==6
    assert restored.indexes['little-prince'].retrieve('여우 길들인다는 것',5)[0]['chapter']==5
    assert len(BookCatalog(tmp_path).books['little-prince']['chapters'])==6


def test_re_registered_custom_text_and_deleted_seed_are_not_overwritten(tmp_path):
    catalog=BookCatalog(tmp_path)
    custom=original_book();custom['chapters'][0]['paragraphs'][0]='관리자가 다시 등록한 별도의 본문'
    with sqlite3.connect(catalog.state_db) as db:db.execute("INSERT INTO registered_books VALUES ('little-prince')")
    key=hashlib.sha256(b'little-prince').hexdigest()[:24]
    (tmp_path/(key+'.json')).write_text(json.dumps(custom,ensure_ascii=False),encoding='utf-8')
    restored=BookCatalog(tmp_path)
    assert len(restored.books['little-prince']['chapters'])==27
    assert restored.books['little-prince']['chapters'][0]['paragraphs'][0]=='관리자가 다시 등록한 별도의 본문'
    with sqlite3.connect(catalog.state_db) as db:db.execute("INSERT INTO deleted_books VALUES ('little-prince')")
    assert 'little-prince' not in BookCatalog(tmp_path).books


def test_registered_prior_text_receives_copyedit_without_losing_custom_metadata(tmp_path):
    catalog=BookCatalog(tmp_path)
    previous=copy.deepcopy(prince());previous['title']='기존에 바꾼 제목'
    edits=json.loads((ROOT/'web/prince-corrections.json').read_text(encoding='utf-8'))
    for ch in previous['chapters']:
        ch['paragraphs']=[edits.get(f"{ch['id']}:{i}",{}).get('before',p) for i,p in enumerate(ch['paragraphs'])]
    offset=0
    for ch in previous['chapters']:
        offset=0
        for entry in [m for m in previous['chapterMapping'] if m['chapter']==ch['id']]:
            entry['textOffset']=offset
            offset+=len('\n'.join(ch['paragraphs'][entry['paragraphOffset']:entry['paragraphOffset']+entry['paragraphCount']]))+1
    with sqlite3.connect(catalog.state_db) as db:db.execute("INSERT INTO registered_books VALUES ('little-prince')")
    key=hashlib.sha256(b'little-prince').hexdigest()[:24]
    (tmp_path/(key+'.json')).write_text(json.dumps(previous,ensure_ascii=False),encoding='utf-8')
    restored=BookCatalog(tmp_path).books['little-prince']
    assert restored['title']=='기존에 바꾼 제목'
    assert restored['chapters']==BookPayload.model_validate(prince()).model_dump()['chapters']
