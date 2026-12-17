/* Shared, dependency-free book model. Also used by the Node regression tests. */
(function(root,factory){const lib=factory();if(typeof module==='object'&&module.exports)module.exports=lib;else root.BookLibrary=lib})(typeof window==='undefined'?globalThis:window,()=>{
  'use strict';
  const READING={font:19,background:'#ffffff',color:'#202b40',spacing:0,lineHeight:2,fontFamily:'serif'};
  const clone=value=>JSON.parse(JSON.stringify(value));
  const freshProgress=()=>({chapterLayoutVersion:2,chapter:1,started:false,completed:[],bookmarks:[],highlights:{},timeSessions:{},notes:[],answers:{},chats:{},members:[],positions:{},drafts:{}});
  function validateCover(value){
    if(!value)return '';
    if(['assets/giving-tree/cover.png','assets/dog-poop/cover.webp','assets/moon-lost-smile/cover.webp','assets/prince-and-swallow/cover.webp'].includes(value))return value;
    if(typeof value!=='string'||value.length>2800000)throw Error('표지 이미지는 2MB 이내여야 해요.');
    const match=value.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/);
    if(!match)throw Error('표지는 PNG, JPG 또는 WebP 이미지여야 해요.');
    let body;try{body=atob(match[2])}catch{throw Error('표지 이미지 형식을 확인해 주세요.')}
    if(body.length<12||body.length>2*1024*1024)throw Error('표지 이미지는 비어 있지 않은 2MB 이내 파일이어야 해요.');
    const valid=(match[1]==='png'&&body.startsWith('\x89PNG\r\n\x1a\n'))||(match[1]==='jpeg'&&body.startsWith('\xff\xd8\xff'))||(match[1]==='webp'&&body.slice(0,4)==='RIFF'&&body.slice(8,12)==='WEBP');
    if(!valid)throw Error('표지 이미지의 실제 형식을 확인해 주세요.');
    return value;
  }
  const escapeHTML=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function coverHTML(b){
    const esc=escapeHTML;
    if(b.coverImage)return `<div class="book-cover uploaded-cover"><img class="uploaded-cover-image" src="${esc(b.coverImage)}" alt="${esc(b.title)} 표지"></div>`;
    return `<div class="book-cover ${b.coverKind==='prince'?'':'type-cover'}" style="background:${b.coverColor}"><small>책가방 · LIBRARY</small><b>${esc(b.title)}</b>${b.coverKind==='prince'?'<img src="assets/prince.svg" alt="작은 별 위의 어린왕자">':'<span class="cover-symbol">▤</span>'}<em>${esc(b.author)}</em></div>`;
  }
  function bookMetadata(input){
    const gradeMin=input.gradeMin??null,gradeMax=input.gradeMax??null,estimatedMinutes=input.estimatedMinutes??null;
    if((gradeMin===null)!==(gradeMax===null)||[gradeMin,gradeMax].some(v=>v!==null&&(!Number.isInteger(v)||v<1||v>6))||(gradeMin!==null&&gradeMin>gradeMax))throw Error('권장 학년의 시작과 끝을 1~6학년으로 함께 지정해 주세요.');
    if(estimatedMinutes!==null&&(!Number.isInteger(estimatedMinutes)||estimatedMinutes<1||estimatedMinutes>10000))throw Error('예상 읽기 시간은 1~10000분의 정수로 입력해 주세요.');
    const raw=input.tags??[input.category??'동화'];
    if(!Array.isArray(raw)||raw.length>10||raw.some(t=>typeof t!=='string'||!t.trim()||t.trim().length>30))throw Error('주제 태그는 30자 이내로 최대 10개 입력해 주세요.');
    const readingLevel=input.readingLevel??null;
    if(readingLevel!==null&&(!Number.isInteger(readingLevel)||readingLevel<1||readingLevel>5))throw Error('읽기 단계는 1~5 사이여야 해요.');
    return {gradeMin,gradeMax,readingLevel,estimatedMinutes,tags:[...new Set(raw.map(t=>t.trim()))]};
  }
  const LEVEL_NAMES=['','1단계','2단계','3단계','4단계','5단계'];
  const readingLevel=b=>b.readingLevel??(b.gradeMin==null?null:b.gradeMax<=2?1:b.gradeMin>=5?5:3);
  const gradeLabel=b=>LEVEL_NAMES[readingLevel(b)]||'읽기 단계 미지정';
  const readingMinutes=b=>b.estimatedMinutes??b.chapters.reduce((sum,c)=>sum+c.minutes,0);
  function filterBooks(books,{query='',grade='',length='',tag=''}={}){
    const words=query.normalize('NFKC').toLowerCase().trim().split(/\s+/).filter(Boolean);
    const level=/^[1-5]$/.test(grade)?Number(grade):null;
    const range=grade&&!level?grade.split('-').map(Number):null;
    return books.filter(b=>{
      const haystack=[b.title,b.author,...b.tags].join(' ').normalize('NFKC').toLowerCase(),minutes=readingMinutes(b);
      return words.every(word=>haystack.includes(word))&&(!level||readingLevel(b)===level)&&(!range||(b.gradeMin!=null&&b.gradeMin<=range[1]&&b.gradeMax>=range[0]))&&(!tag||b.tags.includes(tag))&&(!length||(length==='short'?minutes<=10:length==='medium'?minutes>10&&minutes<=30:minutes>30));
    });
  }
  function validateBook(input){
    if(!input||typeof input!=='object')throw Error('책 JSON 형식을 확인해 주세요.');
    if(!/^[a-zA-Z0-9_-]{1,80}$/.test(input.id||'')||['__proto__','constructor','prototype'].includes(input.id))throw Error('책 ID는 영문·숫자·하이픈·밑줄로 80자 이내로 지정해 주세요.');
    if(typeof input.title!=='string'||!input.title.trim()||input.title.length>150)throw Error('책 제목이 필요해요. (150자 이내)');
    if(!Array.isArray(input.chapters)||!input.chapters.length||input.chapters.length>500)throw Error('1~500개의 장을 넣어 주세요.');
    let total=0;
    const chapters=input.chapters.map((ch,i)=>{
      if(!Array.isArray(ch.paragraphs)||!ch.paragraphs.length||ch.paragraphs.some(p=>typeof p!=='string'||!p.trim()))throw Error(`${i+1}장에 본문 문단이 필요해요.`);
      total+=ch.paragraphs.reduce((sum,p)=>sum+p.length,0);
      return {id:i+1,title:String(ch.title||`${i+1}장`).slice(0,150),paragraphs:ch.paragraphs,minutes:Math.max(1,Math.round(ch.paragraphs.join('').length/550))};
    });
    if(total>500000)throw Error('한 권의 본문은 50만 글자까지 가져올 수 있어요.');
    const personas={};
    Object.entries(input.personas||{}).slice(0,8).forEach(([id,p])=>{
      if(!/^[a-zA-Z0-9_-]{1,40}$/.test(id)||['user','guide','__proto__','constructor','prototype'].includes(id))return;
      personas[id]={name:String(p.name||id).slice(0,40),emoji:String(p.emoji||'책').slice(0,8),intro:Math.max(1,Math.min(chapters.length,Number(p.intro)||1)),desc:String(p.desc||'함께 책을 읽는 친구').slice(0,300)};
    });
    if(!Object.keys(personas).length)personas.reader={name:'읽기 친구',emoji:'책',intro:1,desc:'제공된 본문을 살펴보며 함께 질문하는 독서 친구'};
    const activities=(input.activities||[]).filter(a=>a&&Number.isInteger(a.chapter)&&a.chapter>=1&&a.chapter<=chapters.length).map(a=>({chapter:a.chapter,ox:typeof a.ox==='string'?a.ox.slice(0,1000):null,answer:typeof a.answer==='boolean'?a.answer:null,explanation:String(a.explanation||'').slice(0,2000),question:String(a.question||'가장 기억에 남는 장면은 무엇인가요?').slice(0,1000),imagine:String(a.imagine||'다른 인물의 마음으로 이 장면을 다시 이야기해 볼까요?').slice(0,1000),persona:String(a.persona||'등장인물').slice(0,100)}));
    return {addedOrder:Number.isSafeInteger(input.addedOrder)&&input.addedOrder>0?input.addedOrder:null,chapterLayoutVersion:input.chapterLayoutVersion||1,chapterMapping:input.id==='little-prince'&&chapters.length===6&&input.chapterLayoutVersion===2?clone(input.chapterMapping||[]):[],...bookMetadata(input),coverImage:validateCover(input.coverImage),category:String(input.category||'동화').slice(0,30),recommendation:String(input.recommendation||'책 속의 다양한 마음을 만나 보세요.').slice(0,300),id:input.id,title:input.title.trim(),author:String(input.author||'작자 미상').slice(0,150),description:String(input.description||'나의 책장에서 만나는 새로운 이야기').slice(0,1000),coverColor:/^#[0-9a-f]{6}$/i.test(input.coverColor||'')?input.coverColor:'#526c78',coverKind:input.coverKind==='prince'?'prince':'type',editorialNote:String(input.editorialNote||'별도 활동이 없으면 열린 질문을 제공합니다.').slice(0,1000),chapters,personas,activities};
  }
  function parseText(text,title,id){
    text=text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').trim();
    if(!text)throw Error('비어 있는 텍스트 파일이에요.');
    const lines=text.split('\n');const chapters=[];let heading='',paragraphs=[];
    const flush=()=>{if(paragraphs.length){chapters.push({title:heading||`${chapters.length+1}장`,paragraphs});paragraphs=[]}};
    for(const line of lines){const value=line.trim();if(!value)continue;if(/^(?:#{1,3}\s+.+|제?\s*\d+\s*장(?:\s.*)?|chapter\s+\d+(?:\s.*)?)$/i.test(value)){flush();heading=value.replace(/^#+\s*/,'')}else paragraphs.push(value)}
    flush();return validateBook({id,title,author:'작자 미상',chapters});
  }
  function migrate(old){
    const next={version:2,activeBook:'little-prince',reading:clone(READING),books:{},imported:[]};
    if(old&&typeof old==='object'&&Object.keys(old).length){
      const progress={...freshProgress(),...old,chapterLayoutVersion:1,positions:{},drafts:{},started:!!(old.page||old.completed?.length||old.chapter>1)};
      progress.bookmarks=(old.bookmarks||[]).map(b=>({chapter:b.chapter,paragraph:0})).filter((b,i,arr)=>arr.findIndex(x=>x.chapter===b.chapter)===i);
      delete progress.page;delete progress.font;delete progress.theme;
      next.books['little-prince']=progress;
      next.reading.font=Number(old.font)||19;
      if(old.theme==='sepia'){next.reading.background='#f5ecd9';next.reading.color='#453d30'}
    }
    return next;
  }
  function progressFor(store,id){if(!Object.prototype.hasOwnProperty.call(store.books,id))store.books[id]=freshProgress();return store.books[id]}
  function migrateChapterLayout(store,book){
    const p=store.books?.[book.id],mapping=book.chapterMapping;
    if(book.id!=='little-prince'||book.chapterLayoutVersion!==2||book.chapters.length!==6||!p||p.chapterLayoutVersion===2||mapping?.length!==27)return false;
    const original=clone(p),byOld=new Map(mapping.map(m=>[m.oldChapter,m]));
    const mapChapter=id=>byOld.get(Number(id))?.chapter||1;
    const mapParagraph=(id,paragraph)=>{
      const m=byOld.get(Number(id));return m?m.paragraphOffset+Math.max(0,Math.min(m.paragraphCount-1,Number(paragraph)||0)):0;
    };
    p.legacy27=original; // Retain original answers/drafts and the unmapped history.
    p.chapter=mapChapter(original.chapter);
    p.completed=book.chapters.filter(ch=>mapping.filter(m=>m.chapter===ch.id).every(m=>(original.completed||[]).includes(m.oldChapter))).map(ch=>ch.id);
    p.bookmarks=(original.bookmarks||[]).map(b=>({...b,chapter:mapChapter(b.chapter),paragraph:mapParagraph(b.chapter,b.paragraph)})).filter((b,i,a)=>a.findIndex(x=>x.chapter===b.chapter&&x.paragraph===b.paragraph)===i);
    p.notes=(original.notes||[]).map(n=>({...n,chapter:mapChapter(n.chapter)}));
    p.positions={};
    const position=(id,v)=>({...v,paragraph:mapParagraph(id,v.paragraph),top:!!v.top&&mapParagraph(id,v.paragraph)===0});
    Object.entries(original.positions||{}).forEach(([id,v])=>p.positions[mapChapter(id)]=position(id,v));
    if(original.positions?.[original.chapter])p.positions[p.chapter]=position(original.chapter,original.positions[original.chapter]);
    const source=s=>{
      const m=byOld.get(Number(s.chapter));if(!m||s.book_id&&s.book_id!==book.id)return s;
      return {...s,id:'legacy27-'+s.id,chapter:m.chapter,title:book.chapters[m.chapter-1].title,
        ...(s.paragraph!==undefined?{paragraph:mapParagraph(s.chapter,s.paragraph)}:{}),
        ...(s.start!==undefined?{start:s.start+m.textOffset,end:s.end+m.textOffset}:{})};
    };
    const messages=items=>(items||[]).map(msg=>({...msg,sources:(msg.sources||[]).map(source)}));
    p.chats={};
    Object.entries(original.chats||{}).sort((a,b)=>Number(a[0])-Number(b[0])).forEach(([id,items])=>{
      const target=mapChapter(id);p.chats[target]=[...(p.chats[target]||[]),...messages(items)];
    });
    p.bookChat=messages(original.bookChat);
    p.answers={}; // Six new activities must not inherit unrelated OX answers.
    p.drafts={};
    Object.entries(original.drafts||{}).forEach(([key,value])=>{
      if(!key.startsWith('activity-')){p.drafts[key]=value;return;}
      const target='activity-'+mapChapter(key.slice(9));
      p.drafts[target]=[p.drafts[target],value].filter(Boolean).join('\n\n');
    });
    p.chapterLayoutVersion=2;
    return true;
  }
  function localSearch(book,query,chapter){
    const words=query.match(/[가-힣a-zA-Z0-9]+/g)||[];
    const grams=[...new Set(words.flatMap(w=>[w,...Array.from({length:Math.max(0,w.length-1)},(_,i)=>w.slice(i,i+2))]))];
    return book.chapters.filter(c=>c.id<=chapter).flatMap(c=>c.paragraphs.map((text,i)=>({id:`${book.id}-local-${c.id}-${i}`,book_id:book.id,chapter:c.id,title:c.title,text,paragraph:i,score:grams.reduce((sum,g)=>sum+(text.includes(g)?1:0),0)}))).filter(s=>s.score>0).sort((a,b)=>b.score-a.score).slice(0,3);
  }
  function discussionRoom(progress,scope,chapter){
    if(scope==='book'){progress.bookChat||=[];return progress.bookChat}
    progress.chats||={};progress.chats[chapter]||=[];return progress.chats[chapter];
  }
  function sortBooks(books,{by='added',direction='desc'}={},order=null){
    const ranks=order?new Map(order.map((id,i)=>[id,i])):null;
    const sign=direction==='asc'?1:-1;
    const collator=new Intl.Collator('ko',{numeric:true,sensitivity:'base'});
    const rank=(book,index)=>ranks?(ranks.get(book.id)??Number.MAX_SAFE_INTEGER):(book.addedOrder??index);
    return books.map((book,index)=>({book,index,rank:rank(book,index)})).sort((a,b)=>{
      const value=by==='title'?collator.compare(a.book.title,b.book.title):by==='author'?collator.compare(a.book.author,b.book.author):a.rank-b.rank;
      return sign*(value||a.rank-b.rank||a.index-b.index);
    }).map(item=>item.book);
  }
  return {sortBooks,migrateChapterLayout,bookMetadata,gradeLabel,readingLevel,LEVEL_NAMES,readingMinutes,filterBooks,validateCover,coverHTML,discussionRoom,READING,freshProgress,validateBook,parseText,migrate,progressFor,localSearch};
});
