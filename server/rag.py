"""Local Korean character-ngram BM25 RAG. No paid embedding service required.

Chunks and source offsets are persisted in SQLite. This is lexical retrieval,
not semantic embeddings; replace retrieve() to introduce a vector database.
"""
import hashlib
import json
import math
import re
import sqlite3
from collections import Counter
from contextlib import contextmanager
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def terms(text):
    words = re.findall(r'[가-힣a-zA-Z0-9]+', text.lower())
    return [g for w in words for g in ([w] + [w[i:i+2] for i in range(len(w)-1)])]


def chunks(text, size=650, overlap=100):
    start = 0
    while start < len(text):
        end = min(start+size, len(text))
        if end < len(text):
            boundary = text.rfind('\n', start+size//2, end)
            if boundary > start:
                end = boundary+1
        yield start, end, text[start:end]
        if end == len(text):
            break
        start = max(start+1, end-overlap)


class BookIndex:
    def __init__(self, db=None, book=None):
        self.db = Path(db or ROOT/'data/book.sqlite3')
        self.book_path = Path(book or ROOT/'data/book.json')
        self.db.parent.mkdir(parents=True, exist_ok=True)
        self.initialize()

    @contextmanager
    def connect(self):
        conn = sqlite3.connect(self.db)
        conn.row_factory = sqlite3.Row
        try:
            with conn:
                yield conn
        finally:
            conn.close()

    def initialize(self):
        raw = self.book_path.read_bytes()
        self.book_id = json.loads(raw)['id']
        digest = hashlib.sha256(raw).hexdigest()
        with self.connect() as db:
            db.execute('CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY,value TEXT)')
            db.execute('CREATE TABLE IF NOT EXISTS chunks (id TEXT PRIMARY KEY,chapter INTEGER,title TEXT,start INTEGER,end INTEGER,text TEXT,terms TEXT,length INTEGER)')
            previous = db.execute("SELECT value FROM meta WHERE key='source_sha256'").fetchone()
            if previous and previous[0] == digest:
                return
            db.execute('DELETE FROM chunks')
            for ch in json.loads(raw)['chapters']:
                for n, (start, end, text) in enumerate(chunks('\n'.join(ch['paragraphs']))):
                    count = Counter(terms(text))
                    db.execute('INSERT INTO chunks VALUES (?,?,?,?,?,?,?,?)', (f'{self.book_id}-ch{ch["id"]}-{n+1}', ch['id'], ch['title'], start, end, text, json.dumps(count, ensure_ascii=False), sum(count.values())))
            db.execute("INSERT OR REPLACE INTO meta VALUES ('source_sha256',?)", (digest,))

    def retrieve(self, query, through_chapter, limit=4):
        with self.connect() as db:
            rows = [dict(r) for r in db.execute('SELECT * FROM chunks WHERE chapter<=?', (through_chapter,))]
        if not rows:
            return []
        frequencies = [json.loads(r['terms']) for r in rows]
        query_terms = set(terms(query))
        average = sum(r['length'] for r in rows)/len(rows)
        df = Counter(t for f in frequencies for t in f)
        for row, freq in zip(rows, frequencies):
            row['book_id'] = self.book_id
            score = 0.0
            for term in query_terms:
                tf = freq.get(term, 0)
                if tf:
                    idf = math.log(1+(len(rows)-df[term]+0.5)/(df[term]+0.5))
                    score += idf*tf*2.5/(tf+1.5*(0.25+0.75*row['length']/average))
            row['score'] = round(score, 4)
            del row['terms'], row['length']
        ranked = sorted((r for r in rows if r['score']>0), key=lambda r:r['score'], reverse=True)
        return ranked[:limit]

    def stats(self):
        with self.connect() as db:
            return dict(db.execute('SELECT count(*) AS chunks,count(DISTINCT chapter) AS chapters FROM chunks').fetchone())
