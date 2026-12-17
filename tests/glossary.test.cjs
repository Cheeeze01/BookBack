const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const G=require('../web/glossary.js');
const H=require('../web/highlights.js');
const books=JSON.parse(fs.readFileSync(__dirname+'/../data/catalog.json','utf8'));
const plain=html=>html.replace(/<[^>]*>/g,'').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&gt;/g,'>').replace(/&lt;/g,'<').replace(/&amp;/g,'&');
test('curated vocabulary matches all three recommended grade bands and real source words',()=>{
 for(const b of books){
  assert.deepEqual([G.books[b.id].gradeMin,G.books[b.id].gradeMax],[b.gradeMin,b.gradeMax]);
  const source=b.chapters.flatMap(c=>c.paragraphs).join('\n'),ids=new Set();
  for(const e of G.books[b.id].entries){assert(!ids.has(e.id));ids.add(e.id);assert(e.short&&e.meaning&&e.term);assert(e.forms.some(f=>source.includes(f)));}
 }
});
test('chapter annotations preserve exact source offsets and avoid repeated or overlapping notes',()=>{
 for(const b of books)for(const ch of b.chapters){
  const seen=new Set(),annotations=G.chapterAnnotations(b,ch.id);assert(Object.keys(annotations).length>0);
  ch.paragraphs.forEach((text,p)=>{
   const entries=annotations[p]||[];assert(entries.length<=3);let end=0;
   for(const e of entries){assert.equal(text.slice(e.start,e.end),e.word);assert(e.start>=end);assert(!seen.has(e.id));seen.add(e.id);end=e.end;}
   assert.equal(plain(H.renderParagraph(text,{},ch.id,p,entries)),text);
  });
 }
});
test('only the vocabulary word owns the click within an otherwise highlighted sentence',()=>{
 const text='나는 나무입니다',g={id:'tree',word:'나무',term:'나무',short:'줄기와 가지가 있는 식물',start:3,end:5};
 const record={id:'note',chapter:1,color:'yellow',memo:'문장 전체 메모',ranges:[{paragraph:0,start:0,end:text.length,quote:text}]};
 const html=H.renderParagraph(text,{note:record},1,0,[g]);assert.equal(plain(html),text);
 const gloss=html.match(/<span class="reader-gloss"[\s\S]*?<\/span>/)[0];
 assert.match(gloss,/data-action="open-gloss"/);assert.match(gloss,/<strong><mark/);assert.doesNotMatch(gloss,/data-action="open-highlight"|role="button" tabindex="0" data-action="open-highlight"/);
 assert.equal((html.match(/data-action="open-highlight"/g)||[]).length,2);assert.equal((html.match(/data-highlight-ids=/g)||[]).length,3);
});
test('partial and overlapping highlights retain note IDs through a vocabulary word',()=>{
 const text='나는 나무입니다',g={id:'tree',word:'나무',short:'식물',start:3,end:5};
 const records={a:{id:'a',chapter:1,color:'yellow',ranges:[{paragraph:0,start:0,end:4,quote:text.slice(0,4)}]},b:{id:'b',chapter:1,color:'pink',ranges:[{paragraph:0,start:4,end:8,quote:text.slice(4,8)}]}};
 const html=H.renderParagraph(text,records,1,0,[g]);assert.equal(plain(html),text);assert.match(html,/data-id="a"/);assert.match(html,/data-id="b"/);assert.match(html,/open-gloss/);
});
test('invalid glossary ranges and markup in captions cannot change or inject source text',()=>{
 const text='나는 나무입니다';assert.equal(H.renderParagraph(text,{},1,0,[{id:'bad',start:0,end:2,word:'가짜',short:'뜻'}]),text);
 const html=H.renderParagraph(text,{},1,0,[{id:'" onclick="bad',start:3,end:5,word:'나무',short:'<img src=x onerror=bad>'}]);
 assert.equal(plain(html),text);assert.doesNotMatch(html,/<img| onclick="bad/);assert.match(html,/&lt;img/);
});
