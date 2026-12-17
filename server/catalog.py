"""A validated book catalog; one SQLite retrieval index per book."""
import base64
import binascii
import sqlite3
import hashlib
import json
import os
import threading
from pathlib import Path
from pydantic import BaseModel, Field, model_validator
from .rag import BookIndex

ROOT=Path(__file__).resolve().parents[1]
RESERVED={'user','guide','__proto__','constructor','prototype'}
MAX_COVER_BYTES=2*1024*1024
PUBLISHED_BOOKS={'little-prince','bremen-musicians','giving-tree','dog-poop','moon-lost-smile','prince-and-swallow'}

def validate_cover(value):
    if not value:return ''
    if value in {'assets/giving-tree/cover.png','assets/dog-poop/cover.webp','assets/moon-lost-smile/cover.webp','assets/prince-and-swallow/cover.webp'}:return value
    import re
    match=re.fullmatch(r'data:image/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)',value)
    if not match:raise ValueError('Cover must be an embedded PNG, JPEG or WebP image')
    try:body=base64.b64decode(match[2],validate=True)
    except (ValueError,binascii.Error):raise ValueError('Invalid cover encoding') from None
    if not 12<=len(body)<=MAX_COVER_BYTES:raise ValueError('Cover exceeds 2MB or is empty')
    kind=match[1]
    valid=(kind=='png' and body.startswith(b'\x89PNG\r\n\x1a\n')) or (kind=='jpeg' and body.startswith(b'\xff\xd8\xff')) or (kind=='webp' and body[:4]==b'RIFF' and body[8:12]==b'WEBP')
    if not valid:raise ValueError('Cover image type does not match its contents')
    return value

class Chapter(BaseModel):
    id:int=Field(ge=1)
    title:str=Field(min_length=1,max_length=150)
    paragraphs:list[str]=Field(min_length=1,max_length=50000)
    minutes:int=1

class Persona(BaseModel):
    name:str=Field(min_length=1,max_length=40)
    emoji:str=Field(default='책',max_length=8)
    intro:int=Field(default=1,ge=1)
    desc:str=Field(default='함께 책을 읽는 친구',max_length=300)

def check_grades(low,high):
    if (low is None)!=(high is None) or (low is not None and low>high):
        raise ValueError('권장 학년의 시작과 끝을 함께 지정하고 순서를 확인해 주세요.')

def clean_tags(tags):
    cleaned=[]
    for tag in tags:
        tag=tag.strip()
        if not tag or len(tag)>30:raise ValueError('주제 태그는 비어 있지 않은 30자 이내 문자열이어야 합니다.')
        if tag not in cleaned:cleaned.append(tag)
    return cleaned

class PreviousChapter(BaseModel):
    oldChapter:int=Field(ge=1,le=27)
    chapter:int=Field(ge=1,le=6)
    paragraphOffset:int=Field(ge=0)
    paragraphCount:int=Field(ge=1)
    textOffset:int=Field(ge=0)


class BookPayload(BaseModel):
    id:str=Field(min_length=1,max_length=80,pattern=r'^[a-zA-Z0-9_-]+$')
    title:str=Field(min_length=1,max_length=150)
    author:str=Field(default='작자 미상',max_length=150)
    description:str=Field(default='나의 책장에서 만나는 새로운 이야기',max_length=1000)
    category:str=Field(default='동화',max_length=30)
    gradeMin:int|None=Field(default=None,ge=1,le=6,strict=True)
    gradeMax:int|None=Field(default=None,ge=1,le=6,strict=True)
    readingLevel:int|None=Field(default=None,ge=1,le=5,strict=True)
    estimatedMinutes:int|None=Field(default=None,ge=1,le=10000,strict=True)
    tags:list[str]=Field(default_factory=list,max_length=10)
    recommendation:str=Field(default='책 속의 다양한 마음을 만나 보세요.',max_length=300)
    coverColor:str=Field(default='#526c78',pattern=r'^#[0-9a-fA-F]{6}$')
    coverKind:str='type'
    coverImage:str=Field(default='',max_length=2800000)
    editorialNote:str=Field(default='별도 활동이 없으면 열린 질문을 제공합니다.',max_length=1000)
    chapterLayoutVersion:int=Field(default=1,ge=1,le=2)
    chapterMapping:list[PreviousChapter]=Field(default_factory=list,max_length=27)
    chapters:list[Chapter]=Field(min_length=1,max_length=500)
    personas:dict[str,Persona]=Field(default_factory=dict,max_length=8)
    activities:list[dict]=Field(default_factory=list,max_length=500)

    @model_validator(mode='after')
    def check_contents(self):
        import re
        self.coverImage=validate_cover(self.coverImage)
        check_grades(self.gradeMin,self.gradeMax)
        # Existing catalogs used category as their single topic tag.
        self.tags=clean_tags(self.tags if 'tags' in self.model_fields_set else ([self.category] if self.category else []))
        if self.id in RESERVED or not self.title.strip():raise ValueError('Invalid book id/title')
        if [c.id for c in self.chapters]!=list(range(1,len(self.chapters)+1)):raise ValueError('Chapter IDs must be sequential')
        if self.chapterLayoutVersion==2:
            if self.id!='little-prince' or len(self.chapters)!=6 or [m.oldChapter for m in self.chapterMapping]!=list(range(1,28)):
                raise ValueError('Invalid six-chapter layout')
            for chapter in self.chapters:
                entries=[m for m in self.chapterMapping if m.chapter==chapter.id]
                paragraph_offset=text_offset=0
                if not entries:raise ValueError('Missing chapter mapping')
                for entry in entries:
                    if entry.paragraphOffset!=paragraph_offset or entry.textOffset!=text_offset:raise ValueError('Invalid chapter offsets')
                    section=chapter.paragraphs[paragraph_offset:paragraph_offset+entry.paragraphCount]
                    if len(section)!=entry.paragraphCount:raise ValueError('Invalid paragraph count')
                    paragraph_offset+=entry.paragraphCount
                    text_offset+=len('\n'.join(section))+1
                if paragraph_offset!=len(chapter.paragraphs):raise ValueError('Incomplete chapter mapping')
        if sum(len(p) for c in self.chapters for p in c.paragraphs)>500000:raise ValueError('Book exceeds 500000 characters')
        for chapter in self.chapters:
            if any(not p.strip() for p in chapter.paragraphs):raise ValueError('Empty paragraph')
            chapter.minutes=max(1,round(sum(len(p) for p in chapter.paragraphs)/550))
        if not self.personas:self.personas={'reader':Persona(name='읽기 친구',desc='제공된 본문을 살펴보며 함께 질문하는 독서 친구')}
        for key,p in self.personas.items():
            if not re.fullmatch(r'[a-zA-Z0-9_-]{1,40}',key) or key in RESERVED or p.intro>len(self.chapters):raise ValueError('Invalid persona')
        # Only these known, bounded editorial activity fields are persisted.
        allowed={'chapter','ox','answer','explanation','question','imagine','persona'}
        self.activities=[{k:v for k,v in a.items() if k in allowed} for a in self.activities]
        if len(json.dumps(self.activities,ensure_ascii=False))>200000:raise ValueError('Activities too large')
        return self


class BookCatalog:
    def __init__(self, directory=None):
        self.directory=Path(directory or os.getenv('STARBOOK_DATA_DIR',str(ROOT/'data/runtime-v3')))
        self.directory.mkdir(parents=True,exist_ok=True)
        self.books={};self.indexes={};self.lock=threading.RLock()
        self.state_db=self.directory/'catalog-state.sqlite3'
        with sqlite3.connect(self.state_db) as db:
            db.execute('CREATE TABLE IF NOT EXISTS deleted_books(id TEXT PRIMARY KEY)')
            db.execute('CREATE TABLE IF NOT EXISTS registered_books(id TEXT PRIMARY KEY)')
            db.execute('CREATE TABLE IF NOT EXISTS book_order(sequence INTEGER PRIMARY KEY AUTOINCREMENT,id TEXT UNIQUE NOT NULL)')
            registered={row[0] for row in db.execute('SELECT id FROM registered_books')}
            deleted={row[0] for row in db.execute('SELECT id FROM deleted_books')}
        seeds=[book for book in json.loads((ROOT/'data/catalog.json').read_text(encoding='utf-8')) if book['id'] in PUBLISHED_BOOKS]
        six_prince=next((b for b in seeds if b['id']=='little-prince' and b.get('chapterLayoutVersion')==2),None)
        corrections_path=ROOT/'web/prince-corrections.json'
        corrections=json.loads(corrections_path.read_text(encoding='utf-8')) if corrections_path.exists() else {}
        original_prince=[corrections.get(f"{c['id']}:{i}",{}).get('before',p) for c in six_prince['chapters'] for i,p in enumerate(c['paragraphs'])] if six_prince else []
        for raw in seeds:
            if raw['id'] not in deleted and raw['id'] not in registered:self._load_book(BookPayload.model_validate(raw))
        for path in self.directory.glob('*.json'):
            value=json.loads(path.read_text(encoding='utf-8'))
            # Keep legacy books on disk for recovery, but do not publish them.
            if value.get('id') not in PUBLISHED_BOOKS:continue
            # Upgrade an original 27-section seed even after metadata edits.
            # A re-registered book with different text keeps its own contents.
            if six_prince and value.get('id')=='little-prince' and len(value.get('chapters',[]))==27:
                old_text=[p for ch in value['chapters'] for p in ch['paragraphs']]
                new_text=[p for ch in six_prince['chapters'] for p in ch['paragraphs']]
                if old_text==new_text or old_text==original_prince:
                    mapping={m['oldChapter']:m['chapter'] for m in six_prince['chapterMapping']}
                    for persona in value.get('personas',{}).values():persona['intro']=mapping[persona['intro']]
                    for field in ('chapters','activities','chapterLayoutVersion','chapterMapping','editorialNote'):
                        value[field]=six_prince[field]
            elif six_prince and value.get('id')=='little-prince' and len(value.get('chapters',[]))==6:
                old_text=[p for ch in value['chapters'] for p in ch['paragraphs']]
                if old_text==original_prince:
                    # A metadata-only registration still receives the reviewed copyedit.
                    # A reader's separately edited body must remain their own version.
                    value['chapters']=six_prince['chapters'];value['chapterMapping']=six_prince['chapterMapping']
            if value.get('id')=='dog-poop':value['readingLevel']=3
            raw=BookPayload.model_validate(value)
            if raw.id not in deleted and raw.id not in self.books:self._load_book(raw)

    def _load_book(self,payload):
        value=payload.model_dump()
        with self.lock:
            if payload.id in self.books:
                # Compare book identity/text/personas; display-only fields may differ.
                previous=self.books[payload.id]
                for field in ('title','author','chapters','personas'):
                    if previous[field]!=value[field]:raise ValueError('BOOK_ID_CONFLICT')
                return self.books[payload.id]
            key=hashlib.sha256(payload.id.encode()).hexdigest()[:24]
            source=self.directory/(key+'.json')
            temporary=source.with_suffix('.tmp')
            temporary.write_text(json.dumps(value,ensure_ascii=False),encoding='utf-8')
            temporary.replace(source)
            index=BookIndex(self.directory/(key+'.sqlite3'),source)
            with sqlite3.connect(self.state_db) as db:
                db.execute('DELETE FROM deleted_books WHERE id=?',(payload.id,))
                db.execute('INSERT OR IGNORE INTO book_order(id) VALUES (?)',(payload.id,))
            self.books[payload.id]=value;self.indexes[payload.id]=index
            return value

    def public_books(self):
        with self.lock, sqlite3.connect(self.state_db) as db:
            order=dict(db.execute('SELECT id,sequence FROM book_order'))
            return [{**book,'addedOrder':order[book_id]} for book_id,book in self.books.items()]

