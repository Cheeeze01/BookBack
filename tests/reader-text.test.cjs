const {test}=require('node:test'),assert=require('node:assert/strict');
const T=require('../web/reader-text.js'),edits=require('../web/prince-corrections.json');
const book=require('../data/catalog.json').find(b=>b.id==='little-prince');
const make=(chapter,ranges)=>({id:'memo',chapter,ranges,quote:ranges.map(r=>r.quote).join('\n'),memo:'내 생각은 그대로',color:'pink',createdAt:123,updatedAt:456});
test('old highlights covering each corrected paragraph survive with exact new quotes and unchanged memos',()=>{
 for(const [key,e] of Object.entries(edits)){
  const [chapter,paragraph]=key.split(':').map(Number),h=make(chapter,[{paragraph,start:0,end:e.before.length,quote:e.before}]);
  const store={books:{'little-prince':{highlights:{memo:h},bookmarks:[{chapter,paragraph}],notes:[{text:'생각'}]}}};
  assert(T.migrate(store,book),key);assert.equal(h.quote,e.after,key);assert.equal(h.ranges[0].quote,e.after);
  assert.deepEqual([h.id,h.memo,h.color,h.createdAt,h.updatedAt],['memo','내 생각은 그대로','pink',123,456]);
  assert.equal(store.books['little-prince'].bookmarks[0].paragraph,paragraph);
  assert.equal(T.migrate(store,book),false,'migration is idempotent');
 }
});
test('a corrected misspelling, shifted phrase and range across paragraphs keep their own selected text',()=>{
 const e=edits['2:13'],start=e.before.indexOf('완자');assert(start>=0);
 const r=T.migrateRange({paragraph:13,start,end:start+2,quote:'완자'},e.after,e);
 assert.equal(r.quote,'왕자');
 const f=edits['1:4'],start2=f.before.indexOf('내 그림');assert(start2>=0);
 const moved=T.migrateRange({paragraph:4,start:start2,end:start2+4,quote:'내 그림'},f.after,f);
 assert.equal(moved.quote,'내 그림');assert.notEqual(moved.start,start2);
 const h=make(1,[{paragraph:3,start:0,end:edits['1:3'].before.length,quote:edits['1:3'].before},{paragraph:4,start:start2,end:start2+4,quote:'내 그림'}]);
 assert(T.migrate({books:{'little-prince':{highlights:{memo:h}}}},book));assert(h.quote.includes('\n'));assert.equal(h.ranges.length,2);
});
test('unrecognized custom text and invalid old quotes are preserved without guessing a new anchor',()=>{
 const e=edits['2:13'],h=make(2,[{paragraph:13,start:0,end:2,quote:'다른'}]),before=JSON.stringify(h);
 assert.equal(T.migrate({books:{'little-prince':{highlights:{memo:h}}}},book),false);assert.equal(JSON.stringify(h),before);
 assert.equal(T.migrateRange({start:0,end:2,quote:e.before.slice(0,2)},'사용자 편집 본문',e),null);
});
test('insertions at selection edges and UTF-16 surrogate pairs do not expand the selected original word',()=>{
 const e={before:'가나',after:'가 나',edits:[[1,1,1,2]]};
 assert.deepEqual(T.migrateRange({start:1,end:2,quote:'나'},e.after,e),{start:2,end:3,quote:'나'});
 assert.deepEqual(T.migrateRange({start:0,end:1,quote:'가'},e.after,e),{start:0,end:1,quote:'가'});
 const u={before:'😀가나',after:'😀 가나',edits:[[2,2,2,3]]};
 assert.deepEqual(T.migrateRange({start:2,end:4,quote:'가나'},u.after,u),{start:3,end:5,quote:'가나'});
});
