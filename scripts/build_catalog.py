"""Build the browser and server catalog from book files. No service or API key."""
import json
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]

def build():
    prince=json.loads((ROOT/'data/book.json').read_text(encoding='utf-8'))
    prince.update(json.loads((ROOT/'data/little-prince-extra.json').read_text(encoding='utf-8')))
    books=[prince]
    for path in sorted((ROOT/'data/books').glob('*.json')):
        books.append(json.loads(path.read_text(encoding='utf-8')))
    assert len({b['id'] for b in books})==len(books),'Duplicate book ID'
    payload=json.dumps(books,ensure_ascii=False,indent=2)
    (ROOT/'data/catalog.json').write_text(payload,encoding='utf-8')
    (ROOT/'web/catalog.js').write_text('window.BOOK_CATALOG = '+payload+';\n',encoding='utf-8')
    print(f'Built {len(books)} books')

if __name__=='__main__':build()
