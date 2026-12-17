const {test}=require('node:test');
const assert=require('node:assert/strict');
const H=require('../web/highlights.js');
const S=require('../web/account-sync.js');
const L=require('../web/library.js');
const texts=['같은 문구가 두 번, 같은 문구가 두 번 나와요.','친구의 선택을 함께 생각해 봅시다.'];
const record=(id,start,end,extra={})=>({id,chapter:1,color:'yellow',memo:'내 메모',createdAt:1,updatedAt:1,ranges:[{paragraph:0,start,end,quote:texts[0].slice(start,end)}],quote:texts[0].slice(start,end),...extra});

test('paragraph offsets identify the selected occurrence and preserve multi-paragraph quotes',()=>{
 const ranges=H.normalizeRanges([{paragraph:0,start:12,end:17},{paragraph:1,start:0,end:8}],texts);
 assert.equal(ranges[0].quote,texts[0].slice(12,17));assert.equal(ranges[1].quote,texts[1].slice(0,8));
 const html=H.renderParagraph(texts[0],{a:record('a',12,17)},1,0);
 assert(html.startsWith(texts[0].slice(0,12)));assert.equal((html.match(/<mark/g)||[]).length,1);
});

test('empty, out-of-book, reversed, overlapping and overly long selections are rejected',()=>{
 for(const ranges of [[],[{paragraph:9,start:0,end:1}],[{paragraph:0,start:5,end:3}],[{paragraph:0,start:-1,end:2}],[{paragraph:0,start:0,end:999}],[{paragraph:0,start:0,end:6},{paragraph:0,start:3,end:9}]])assert.throws(()=>H.normalizeRanges(ranges,texts));
 assert.throws(()=>H.normalizeRanges([{paragraph:0,start:0,end:12001}],['가'.repeat(12001)]));
 assert.throws(()=>H.normalizeRanges([{paragraph:0,start:0,end:3}],['   ']));
});

test('UTF-16 anchors expand a partially selected emoji without splitting a surrogate pair',()=>{
 const r=H.normalizeRanges([{paragraph:0,start:2,end:3}],['가😀나'])[0];assert.deepEqual(r,{paragraph:0,start:1,end:3,quote:'😀'});
});

test('overlapping highlights retain both note IDs and deleting the upper one reveals the lower color',()=>{
 const records={a:record('a',0,8),b:record('b',4,12,{color:'pink',createdAt:2,updatedAt:2})};
 const overlap=H.segments(texts[0],records,1,0).find(s=>s.records.length===2);assert.deepEqual(overlap.records.map(h=>h.id),['b','a']);
 assert.match(H.renderParagraph(texts[0],records,1,0),/highlight-overlap/);delete records.b;
 const after=H.renderParagraph(texts[0],records,1,0);assert.doesNotMatch(after,/data-id="b"|data-highlight-color="pink"/);assert.match(after,/data-id="a"/);
});

test('text, IDs and memoir text cannot inject markup; invalid colors are never interpolated',()=>{
 const text='<script>alert("x")</script>';
 const a={...record('" onclick="bad',0,text.length),quote:text,memo:'<img src=x onerror=bad>',ranges:[{paragraph:0,start:0,end:text.length,quote:text}]};
 const html=H.renderParagraph(text,{a},1,0);assert.doesNotMatch(html,/<script|<img| onclick="bad/);assert.match(html,/&lt;script&gt;/);
 assert.doesNotMatch(H.renderParagraph(text,{a:{...a,color:'url(https://bad.example)'}},1,0),/<mark/);
});

test('annotations never attach to another chapter or to changed source text',()=>{
 const a=record('a',0,8);assert.doesNotMatch(H.renderParagraph(texts[0],{a},2,0),/<mark/);assert.doesNotMatch(H.renderParagraph(texts[1],{a},1,1),/<mark/);assert.doesNotMatch(H.renderParagraph('서로 다른 문구입니다.',{a},1,0),/<mark/);
});

test('the generic account map preserves highlights across V19 and V20 without a new collection format',()=>{
 const store=L.migrate(null);L.progressFor(store,'bremen-musicians').highlights={a:record('a',0,8)};
 const encoded=S.encode(store),decoded=S.decode(encoded);assert.deepEqual(decoded.books['bremen-musicians'].highlights,store.books['bremen-musicians'].highlights);
 assert(Object.keys(encoded).some(k=>k.includes('"highlights","a","memo"')));assert(!Object.values(encoded).some(v=>v?.$collection&&v?.highlights));
});

test('editing and deleting one annotation generate deltas confined to that annotation',()=>{
 const store=L.migrate(null),progress=L.progressFor(store,'bremen-musicians');progress.highlights={a:record('a',0,8),b:record('b',12,17)};
 const before=S.encode(store);progress.highlights.a.memo='수정한 생각';progress.highlights.a.color='blue';
 const changes=S.diff(before,S.encode(store));assert.equal(changes.length,2);assert(changes.every(c=>JSON.parse(c.key)[3]==='a'));
 const edited=S.encode(store);delete progress.highlights.a;const deleted=S.diff(edited,S.encode(store));assert(deleted.length>0&&deleted.every(c=>c.op==='delete'&&JSON.parse(c.key)[3]==='a'));
 const remote={entries:S.encode(store),deleted:Object.fromEntries(deleted.map(c=>[c.key,2]))};const rebased=S.decode(S.rebase(remote,changes,before));assert(!rebased.books['bremen-musicians'].highlights.a);assert.equal(rebased.books['bremen-musicians'].highlights.b.id,'b');
});
