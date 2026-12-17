const {test}=require('node:test');
const assert=require('node:assert/strict');
const L=require('../web/library.js');
const fs=require('node:fs');
const path=require('node:path');
const catalog=JSON.parse(fs.readFileSync(path.join(__dirname,'../data/catalog.json'),'utf8')).map(L.validateBook);

test('sorting uses catalogue registration order or personal addition order without changing the input',()=>{
  const books=[{id:'a',title:'나무',author:'박',addedOrder:30},{id:'b',title:'가을',author:'김',addedOrder:10},{id:'c',title:'바다',author:'이',addedOrder:20}];
  const ids=value=>value.map(b=>b.id);
  assert.deepEqual(ids(L.sortBooks(books,{by:'added',direction:'asc'})),['b','c','a']);
  assert.deepEqual(ids(L.sortBooks(books,{by:'added',direction:'desc'})),['a','c','b']);
  assert.deepEqual(ids(L.sortBooks(books,{by:'added',direction:'asc'},['c','a','b'])),['c','a','b']);
  assert.deepEqual(ids(L.sortBooks(books,{by:'added',direction:'desc'},['c','a','b'])),['b','a','c']);
  assert.deepEqual(ids(books),['a','b','c']);
});

test('Korean title and author sorting reverse correctly, including filtered subsets and numeric titles',()=>{
  const books=[{id:'a',title:'동화 10',author:'이'},{id:'b',title:'가을',author:'박'},{id:'c',title:'동화 2',author:'김'}];
  const ids=value=>value.map(b=>b.id);
  assert.deepEqual(ids(L.sortBooks(books,{by:'title',direction:'asc'})),['b','c','a']);
  assert.deepEqual(ids(L.sortBooks(books,{by:'title',direction:'desc'})),['a','c','b']);
  assert.deepEqual(ids(L.sortBooks(books,{by:'author',direction:'asc'})),['c','b','a']);
  assert.deepEqual(ids(L.sortBooks(books.filter(b=>b.id!=='b'),{by:'title',direction:'asc'})),['c','a']);
});

test('each book owns independent progress, notes, chat, bookmark and draft data',()=>{
  const store=L.migrate(null),a=L.progressFor(store,catalog[0].id),b=L.progressFor(store,catalog[1].id);
  a.notes.push({text:'첫 책의 노트'});a.chats[1]=[{role:'user',content:'첫 책의 질문'}];a.bookmarks.push({chapter:1,paragraph:4});a.completed.push(1);a.drafts.note='초안';
  assert.equal(b.notes.length,0);assert.deepEqual(b.chats,{});assert.equal(b.bookmarks.length,0);assert.equal(b.completed.length,0);assert.deepEqual(b.drafts,{});
  const reloaded=JSON.parse(JSON.stringify(store));assert.equal(L.progressFor(reloaded,catalog[0].id).notes[0].text,'첫 책의 노트');
});
test('legacy records migrate only to the Little Prince',()=>{
  const old={chapter:5,page:2,notes:[{text:'기존 생각'}],completed:[1,2],chats:{1:[{content:'기존 대화'}]},bookmarks:[{chapter:2,page:0},{chapter:2,page:1}],font:23,theme:'sepia'};
  const store=L.migrate(old);assert.equal(store.books['little-prince'].notes[0].text,'기존 생각');assert.deepEqual(store.books['little-prince'].bookmarks,[{chapter:2,paragraph:0}]);assert.equal(store.reading.font,23);assert.equal(L.progressFor(store,'starlight-post').notes.length,0);assert.equal(old.bookmarks.length,2);
});
test('TXT imports split explicit chapters and preserve all paragraphs',()=>{
  const book=L.parseText('제1장 시작\n첫 문단\n다음 문단\n\n제2장 여행\n마지막 문단','새 책','new-book');assert.equal(book.chapters.length,2);assert.deepEqual(book.chapters.flatMap(c=>c.paragraphs),['첫 문단','다음 문단','마지막 문단']);assert.ok(book.personas.reader);assert.equal(L.parseText('문단 하나\n문단 둘','책','x').chapters.length,1);
});
test('local retrieval stays inside the selected book and chapter',()=>{
  const post=catalog.find(b=>b.id==='bremen-musicians');const results=L.localSearch(post,'당나귀',1);assert.ok(results.length);assert.ok(results.every(s=>s.book_id===post.id&&s.chapter===1));
});
test('invalid imports do not create unsafe IDs or fabricated quizzes',()=>{
  assert.throws(()=>L.parseText('','책','x'));assert.throws(()=>L.validateBook({id:'__proto__',title:'책',chapters:[]}));const b=L.parseText('새로운 본문','책','x');assert.equal(b.activities.length,0);
});

test('chapter discussions and the whole-book room keep independent histories after reload',()=>{
  const progress=L.freshProgress();
  progress.chats[1]=[{role:'user',content:'기존 1장 대화'}];
  L.discussionRoom(progress,'book',1).push({role:'user',content:'전체 주제'});
  L.discussionRoom(progress,'chapter',2).push({role:'user',content:'2장 장면'});
  const restored=JSON.parse(JSON.stringify(progress));
  assert.deepEqual(L.discussionRoom(restored,'chapter',1).map(x=>x.content),['기존 1장 대화']);
  assert.deepEqual(L.discussionRoom(restored,'chapter',2).map(x=>x.content),['2장 장면']);
  assert.deepEqual(L.discussionRoom(restored,'book',2).map(x=>x.content),['전체 주제']);
});


test('uploaded covers round-trip and replace only the generated cover markup',()=>{
  const cover='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a1XkAAAAASUVORK5CYII=';
  const b=L.validateBook({...catalog[0],coverImage:cover,author:'입력한 작가'});
  assert.equal(b.coverImage,cover);assert.equal(b.author,'입력한 작가');
  assert.match(L.coverHTML(b),/uploaded-cover-image/);assert.doesNotMatch(L.coverHTML(b),/<b>|prince.svg/);
  const fallback=L.validateBook({...b,coverImage:''});assert.match(L.coverHTML(fallback),/prince.svg/);
  assert.match(L.coverHTML(L.validateBook({...catalog[1],coverImage:''})),/type-cover/);
  for(const invalid of ['https://example.com/x.png','javascript:alert(1)','data:image/svg+xml;base64,PHN2Zz4=','data:image/png;base64,bm90YW5pbWFnZWRhdGE='])assert.throws(()=>L.validateBook({...b,coverImage:invalid}));
});

test('discovery combines query, overlapping grade bands, length boundaries and tags',()=>{
  const make=(id,fields)=>L.validateBook({id,title:'동화 '+id,author:'김 작가',chapters:[{paragraphs:['본문']}],...fields});
  const books=[make('short',{gradeMin:1,gradeMax:3,estimatedMinutes:10,tags:['우정','배려']}),make('medium',{gradeMin:3,gradeMax:4,estimatedMinutes:11,tags:['성장']}),make('long',{gradeMin:5,gradeMax:6,estimatedMinutes:31,tags:['우정']}),make('unknown',{})];
  assert.deepEqual(L.filterBooks(books,{query:'김 우정',grade:'1-2',length:'short',tag:'배려'}).map(b=>b.id),['short']);
  assert.deepEqual(L.filterBooks(books,{grade:'3-4'}).map(b=>b.id),['short','medium']);
  assert.deepEqual(L.filterBooks(books,{length:'medium'}).map(b=>b.id),['medium']);
  assert.deepEqual(L.filterBooks(books,{grade:'5-6',length:'long',tag:'우정'}).map(b=>b.id),['long']);
  assert.equal(L.filterBooks(books,{query:'없는책'}).length,0);
  assert.equal(L.gradeLabel(books[3]),'읽기 단계 미지정');assert.equal(L.readingMinutes(books[3]),1);
  assert.deepEqual(books[3].tags,['동화']);
  assert.deepEqual(make('clear',{tags:[]}).tags,[]);
  assert.throws(()=>make('bad',{gradeMin:5,gradeMax:2}));assert.throws(()=>make('bad',{estimatedMinutes:0}));
});

test('six-chapter Little Prince migrates progress, exact bookmark paragraphs and source offsets once',()=>{
  const book=L.validateBook(catalog.find(b=>b.id==='little-prince'));
  assert.equal(book.chapters.length,6);assert.equal(book.activities.length,6);
  assert.deepEqual(Object.values(book.personas).map(p=>p.intro),[1,1,2,5]);
  const oldMap=book.chapterMapping.find(m=>m.oldChapter===21),current=book.chapterMapping.find(m=>m.oldChapter===25);
  const originalText=book.chapters[oldMap.chapter-1].paragraphs[oldMap.paragraphOffset];
  const old={chapter:25,started:true,completed:[1,2,3,4,5],bookmarks:[{chapter:21,paragraph:0},{chapter:25,paragraph:1}],notes:[{chapter:21,text:'여우와 친구'}],positions:{25:{paragraph:1,offset:7,top:false}},answers:{21:true},drafts:{'activity-21':'친구를 기다려요',note:'메모'},chats:{21:[{role:'fox',content:'관계',sources:[{id:'old-source',book_id:'little-prince',chapter:21,title:'여우',start:0,end:originalText.length,text:originalText}]}]},bookChat:[{role:'user',content:'전체 대화'}]};
  const store={books:{'little-prince':old,'yellow-umbrella':{chapter:2,notes:[{text:'다른 책'}]}}};
  const other=JSON.stringify(store.books['yellow-umbrella']);
  assert.equal(L.migrateChapterLayout(store,book),true);
  assert.equal(old.chapter,5);assert.deepEqual(old.completed,[1]);
  assert.deepEqual(old.bookmarks,[{chapter:5,paragraph:oldMap.paragraphOffset},{chapter:5,paragraph:current.paragraphOffset+1}]);
  assert.equal(old.notes[0].chapter,5);assert.equal(old.positions[5].paragraph,current.paragraphOffset+1);assert.equal(old.positions[5].offset,7);
  assert.deepEqual(old.answers,{});assert.equal(old.legacy27.answers[21],true);
  assert.equal(old.drafts['activity-5'],'친구를 기다려요');assert.equal(old.drafts.note,'메모');
  const source=old.chats[5][0].sources[0];assert.equal(source.chapter,5);
  const full=book.chapters[4].paragraphs.join('\n');assert.equal(full.slice(source.start,source.end),source.text);
  assert.equal(old.bookChat[0].content,'전체 대화');assert.equal(JSON.stringify(store.books['yellow-umbrella']),other);
  const after=JSON.stringify(store);assert.equal(L.migrateChapterLayout(store,book),false);assert.equal(JSON.stringify(store),after);
});

test('all 27 completed sections become six completed sections and new records stay in the six-section layout',()=>{
  const book=L.validateBook(catalog.find(b=>b.id==='little-prince'));
  const store={books:{'little-prince':{chapter:27,completed:Array.from({length:27},(_,i)=>i+1)}}};
  L.migrateChapterLayout(store,book);assert.deepEqual(store.books['little-prince'].completed,[1,2,3,4,5,6]);assert.equal(store.books['little-prince'].chapter,6);
  const fresh={books:{'little-prince':{...L.freshProgress(),chapter:5,bookmarks:[{chapter:5,paragraph:1}]}}};
  assert.equal(L.migrateChapterLayout(fresh,book),false);assert.deepEqual(fresh.books['little-prince'].bookmarks,[{chapter:5,paragraph:1}]);
});
