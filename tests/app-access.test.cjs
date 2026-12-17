const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');
const L=require('../web/library.js');
const S=require('../web/account-sync.js');
function savedAccount(ui,key){const raw=JSON.parse(ui.storage.get(key)||'{}'),meta=JSON.parse(ui.storage.get(key.replace('chaekdam.user.','chaekdam.sync.'))||'null');return meta?.base?{...raw,...S.decode(S.rebase({entries:meta.base,deleted:{}},meta.changes||[]))}:raw;}
const catalog=JSON.parse(fs.readFileSync(path.join(__dirname,'../data/catalog.json'),'utf8'));
const app=fs.readFileSync(path.join(__dirname,'../web/app.js'),'utf8');
test('account saving stays enabled without a visible developer status control',()=>{
  const html=fs.readFileSync(path.join(__dirname,'../web/index.html'),'utf8');
  assert.doesNotMatch(html,/account-save-status|sync-now/);
  assert.doesNotMatch(app,/계정에 저장됨|계정에 저장 중/);
  assert.match(app,/window\.AccountSync/);
});
const privateViews=['reader','activity','chat','chapter-chat/2','notes','journey'];

test('Bremen illustrations save four separate answers and preserve Little Prince notes',async()=>{
  const user={id:'bremen-reader',nickname:'독자'},key='chaekdam.user.bremen-reader';
  const prince={...L.freshProgress(),notes:[{id:'old',text:'어린왕자의 소중한 기억',chapter:1,kind:'자유 노트'}]};
  const stored={[key]:JSON.stringify({...L.migrate(null),books:{'little-prince':prince},shelf:['little-prince','bremen-musicians']})};
  const ui=await openApp({user,shelf:['little-prince','bremen-musicians'],stored,hash:'#book/bremen-musicians/reader'});await ui.finishAuth();
  const roles=['dog','donkey','rooster','cat'],names=['개','당나귀','수탉','고양이'];
  for(let i=1;i<=4;i++){
    assert.match(ui.main(),new RegExp(`bremen-musicians/chapter-${i}.webp`));
    const mediaContext={window:{}};
    vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../web/book-media.js'),'utf8'),mediaContext);
    const art=mediaContext.window.BOOK_MEDIA['bremen-musicians'].inlineIllustrations[i][0];
    const html=ui.main();
    assert.equal((html.match(/class="reading-inline-art"/g)||[]).length,1);
    const paragraphEnd=html.indexOf('</p>',html.indexOf(`id="paragraph-${art.afterParagraph}"`));
    const nextParagraph=html.indexOf(`id="paragraph-${art.afterParagraph+1}"`);
    const imageAt=html.indexOf(art.src);
    assert(imageAt>paragraphEnd && imageAt<nextParagraph);
    assert(imageAt<html.indexOf('class="reader-last-page"'));
    assert(html.includes('loading="lazy"'));
    assert(fs.existsSync(path.join(__dirname,'../web',art.src)));

    assert.match(ui.main(),new RegExp(`data-character="${names[i-1]}"`));
    await ui.click('chapter-event');
    assert.match(ui.modal(),new RegExp(`bremen-musicians/${roles[i-1]}.webp`));
    assert.match(ui.modal(),new RegExp(names[i-1]+'의 물음'));
    await ui.inputAnswer(`${i}장에서 함께 생각했어`);await ui.submitAnswer();
    assert.equal(ui.eventNextDisabled(),false);
    await ui.click('chapter-event-next');
  }
  assert.equal(ui.reviewOpen(),true);assert.match(ui.review(),/1 \/ 4/);
  const saved=savedAccount(ui,key);
  assert.equal(saved.books['bremen-musicians'].notes.length,4);
  assert.deepEqual(saved.books['bremen-musicians'].completed,[1,2,3,4]);
  assert.equal(saved.books['little-prince'].notes[0].text,'어린왕자의 소중한 기억');
  await ui.go('notes','bremen-musicians');assert.match(ui.main(),/4장에서 함께 생각했어/);assert.doesNotMatch(ui.main(),/어린왕자의 소중한 기억/);
  await ui.go('reader','little-prince');assert.match(ui.main(),/little-prince-1.png/);
  await ui.click('chapter-event');assert.match(ui.modal(),/pilot.png/);
});

test('Giving Tree supports five illustrated chapters, saved answers and a final review',async()=>{
  const user={id:'tree-reader',nickname:'독자'},key='chaekdam.user.tree-reader';
  const ui=await openApp({user,shelf:['giving-tree'],hash:'#book/giving-tree/reader'});await ui.finishAuth();
  const expectedRoles=['소년','소년','나무','나무','나무'];
  const media=await (async()=>{const context={window:{}};vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../web/book-media.js'),'utf8'),context);return context.window.BOOK_MEDIA['giving-tree']})();
  for(let chapter=1;chapter<=5;chapter++){
    assert.match(ui.main(),new RegExp(`giving-tree/chapter-${chapter}-v23.png`));
    assert.equal((ui.main().match(/class="reading-inline-art"/g)||[]).length,1);
    for(const art of media.inlineIllustrations[chapter]){
      const html=ui.main();
      assert(html.includes(art.src));
      const paragraphEnd=html.indexOf('</p>',html.indexOf(`id="paragraph-${art.afterParagraph}"`));
      const imageAt=html.indexOf(art.src);
      const nextParagraph=html.indexOf(`id="paragraph-${art.afterParagraph+1}"`);
      assert(imageAt>paragraphEnd && (nextParagraph<0 || imageAt<nextParagraph));
      assert(imageAt<html.indexOf('class="reader-last-page"'));
      assert(fs.existsSync(path.join(__dirname,'../web',art.src)));
    }
    assert.match(ui.main(),/class="character-halo figure-halo"/);
    assert.match(ui.main(),new RegExp(`data-character="${expectedRoles[chapter-1]}"`));
    await ui.click('chapter-event');
    assert.match(ui.modal(),new RegExp(media.events[chapter-1].question.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')));
    await ui.inputAnswer(`${chapter}장에 쓴 생각`);await ui.submitAnswer();
    assert.equal(ui.eventNextDisabled(),false);
    await ui.click('chapter-event-next');
  }
  assert.equal(ui.reviewOpen(),true);
  assert.match(ui.review(),/1 \/ 5/);
  const saved=savedAccount(ui,key).books['giving-tree'];
  assert.deepEqual(saved.completed,[1,2,3,4,5]);
  assert.equal(saved.notes.length,5);
  await ui.go('notes','giving-tree');assert.match(ui.main(),/5장에 쓴 생각/);
});

test('Giving Tree restores the supplied narration and dialogue with only documented typo fixes',()=>{
  const source=fs.readFileSync(path.join(__dirname,'../data/sources/아낌없이주는나무.txt'),'utf8');
  const book=JSON.parse(fs.readFileSync(path.join(__dirname,'../data/books/giving-tree.json'),'utf8'));
  const normalized=text=>text.replace(/\s+/g,' ').trim();
  const corrected=source.replace('쓰고숲','쓰고 숲').replace('있을거야','있을 거야').replace('배들 만들어','배를 만들어');
  assert.equal(normalized(book.chapters.flatMap(ch=>ch.paragraphs).join(' ')),normalized(corrected));
  assert(book.chapters.every(ch=>ch.paragraphs.some(p=>p.includes('"')) || ch.id===1));
  const context={window:{}};vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../web/book-media.js'),'utf8'),context);
  const media=context.window.BOOK_MEDIA['giving-tree'];
  assert.match(media.portraits.tree,/portrait-tree\.png$/);
  assert.match(media.portraits.boy,/portrait-boy\.png$/);
  assert(media.illustrations.every(art=>art.outlinePath?.startsWith('M ')&&!art.faceGlow));
  assert.deepEqual(Array.from(media.events, e=>e.role),['boy','boy','tree','tree','tree']);
  assert.deepEqual(Array.from(media.events, e=>e.question),book.activities.map(a=>a.question));
});

// Run the actual app with its navigation, storage and auth boundary simulated.
// No DOM layout assertions: these tests exercise rendered controls and routing.
async function openApp({user=null,shelf=[],hash='#book/bremen-musicians/book',offline=false,stored={}}={}){
  if(user)user={nickname:'독자',...user};
  const elements=new Map(),events={},windowEvents={},intervals=[];let clockNow=0;
  const element=id=>{if(!elements.has(id))elements.set(id,{innerHTML:'',textContent:'',value:'',open:false,hidden:false,classList:{add(){},remove(){}},setAttribute(){},dataset:{},addEventListener(){},focus(){},close(){this.open=false},showModal(){this.open=true}});return elements.get(id)};
  const document={querySelector:element,querySelectorAll:()=>[],getElementById:()=>null,title:'',hidden:false,body:{classList:{add(){},toggle(){},remove(){}}},documentElement:{style:{setProperty(){}}},addEventListener:(type,fn)=>{const prev=events[type];events[type]=prev?e=>{prev(e);fn(e)}:fn}};
  const storage=new Map(Object.entries(stored));
  let currentHash=hash;
  const location={protocol:'http:',get hash(){return currentHash},set hash(value){currentHash=value;queueMicrotask(()=>windowEvents.hashchange?.())}};
  const account=user;let remote={revision:0,entries:{},deleted:{}};let topicCalls=0;
  let refreshGate;
  const refreshed=new Promise(resolve=>refreshGate=resolve);
  const auth={async request(path,options={}){
    if(path==='/api/topics'){topicCalls++;return {topic:'친구와 함께하는 선택은 언제 좋은 선택일까요?',mode:'live'}}
    const body=JSON.parse(options.body||'{}');
    if(options.method==='POST'){
      if(path.endsWith('/import')){for(const [k,v] of Object.entries(body.entries))if(!(k in remote.entries)&&!(k in remote.deleted))remote.entries[k]=v;remote.revision++;}
      else {if(body.revision!==remote.revision){const error=Error('conflict');error.status=409;error.data=JSON.parse(JSON.stringify(remote));throw error}remote.revision++;for(const c of body.changes){if(c.op==='delete'){delete remote.entries[c.key];remote.deleted[c.key]=remote.revision}else{remote.entries[c.key]=c.value;delete remote.deleted[c.key]}}}
    }return JSON.parse(JSON.stringify(remote));
  },async refresh(){await refreshed;return account},async shelf(){return [...shelf]},async add(id){shelf.push(id)},async remove(id){const i=shelf.indexOf(id);if(i>=0)shelf.splice(i,1)},async logout(){}};
  const context={console,document,location,history:{replaceState(_a,_b,value){currentHash=value}},localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)},sessionStorage:{getItem:k=>storage.get('session:'+k)||null,setItem:(k,v)=>storage.set('session:'+k,v),removeItem:k=>storage.delete('session:'+k)},setTimeout:()=>1,clearTimeout(){},requestAnimationFrame:()=>1,cancelAnimationFrame(){},AbortSignal,crypto:require('node:crypto').webcrypto,fetch:async url=>({ok:!offline,json:async()=>url.endsWith('/api/health')?{orchestration:'LangGraph',catalog_version:2,mode:'demo'}:{books:catalog}})};
  context.window={BookLibrary:L,ChaekdamAuth:auth,BOOK_CATALOG:catalog,STARBOOK_CONFIG:{apiBase:''},performance:{now:()=>clockNow},setInterval:(fn,ms)=>{intervals.push({fn,ms});return intervals.length},addEventListener:(type,fn)=>{const prev=windowEvents[type];windowEvents[type]=prev?e=>{prev(e);fn(e)}:fn},scrollTo(){}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../web/book-media.js'),'utf8'),context);
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../web/account-sync.js'),'utf8'),context);
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../web/highlights.js'),'utf8'),context);
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../web/reading-time.js'),'utf8'),context);
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../web/glossary.js'),'utf8'),context);
  vm.runInNewContext(app,context);
  const flush=async()=>{await new Promise(resolve=>setImmediate(resolve));await new Promise(resolve=>setImmediate(resolve))};
  const ui={async refreshFromAccount(){windowEvents.online?.();await flush()},async advanceTime(ms){while(ms>0){const step=Math.min(1000,ms);clockNow+=step;ms-=step;for(const timer of intervals)if(timer.ms===1000||timer.ms===5000&&clockNow%5000===0)timer.fn()}await flush()},async focusInput(id){const target=element('#'+id);target.id=id;document.activeElement=target;events.focusin?.({target});await flush()},async blurInput(){document.activeElement=null;events.focusout?.({});await flush()},async blurWindow(){windowEvents.blur?.();await flush()},async focusWindow(){windowEvents.focus?.();await flush()},remote:()=>remote,topicCalls:()=>topicCalls,async inputChat(value){const target=element('#chat-input');target.id='chat-input';target.value=value;events.input({target});await flush()},async selectDiscussion(value){await ui.click('discussion-chapter',null,{chapter:String(value)})},async submitChat(value){element('#chat-input').value=value;events.submit({target:{id:'chat-form'},preventDefault(){}});await flush()},eventNextDisabled:()=>element('#chapter-event-next').disabled,dialog:()=>element('#dialog-content').innerHTML,modal:()=>element('#chapter-event-content').innerHTML,modalOpen:()=>element('#chapter-event').open,review:()=>element('#book-review-content').innerHTML,reviewOpen:()=>element('#book-review').open,toast:()=>element('#toast').textContent,async inputAnswer(value){const target=element('#chapter-event-answer');target.id='chapter-event-answer';target.value=value;events.input({target});await flush()},async submitAnswer(){events.submit({target:{id:'chapter-event-form'},preventDefault(){}});await flush()},main:()=>element('#main').innerHTML,nav:()=>element('#desktop-nav').innerHTML+element('#mobile-nav').innerHTML,hash:()=>currentHash,storage,async go(view,id='bremen-musicians'){location.hash='#book/'+id+'/'+view;await flush()},async click(action,id,extra={}){const button={dataset:{action,id,...extra},disabled:false};events.pointerdown?.({});events.pointerup?.({});events.click({target:{closest:selector=>selector==='[data-action]'?button:null}});await flush()},finishAuth:async()=>{refreshGate();await flush()}};
  return ui;
}

test('previous quiz link opens explore and untested accounts keep normal book access',async()=>{
  const ui=await openApp({user:{id:'reader-v32'},hash:'#quiz'});await ui.finishAuth();
  assert.equal(ui.hash(),'#explore');
  await ui.click('account');assert.match(ui.main(),/내 책가방 보기/);
  assert.doesNotMatch(ui.main(),/지금 만나기 좋은 책|어떤 책이 잘 맞을까요/);
});

test('new chapter event speakers are separate from discussion personas',async()=>{
 const id='prince-and-swallow';
 const ui=await openApp({user:{id:'reader-v32-prince'},shelf:[id],hash:'#book/'+id+'/reader'});await ui.finishAuth();
 for(let i=1;i<=5;i++){
   assert.match(ui.main(),new RegExp('chapter-0'+i+'.webp'));
   await ui.click('chapter-event');
   if(i===5){assert.match(ui.modal(),/시민들의 물음/);assert.match(ui.modal(),/question-citizens.webp/)}
   await ui.inputAnswer('읽고 남긴 '+i+'장 생각');await ui.submitAnswer();await ui.click('chapter-event-next');
 }
 assert(ui.reviewOpen());
 for(let i=1;i<5;i++)await ui.click('review-next');
 assert.match(ui.review(),/시민들의 물음/);
 const book=catalog.find(b=>b.id===id);
 assert.deepEqual(Object.keys(book.personas),['prince','swallow']);
});

test('unadded book exposes details and add button, blocks every activity URL without marking it read',async()=>{
  const user={id:'reader-one',nickname:'독자',username:'reader',role:'user'};
  const ui=await openApp({user});await ui.finishAuth();
  assert.match(ui.main(),/내 책가방에 담기/);
  assert.doesNotMatch(ui.main(),/data-action="read"|data-action="toc"|class="space-card"/);
  assert.doesNotMatch(ui.nav(),/책 읽기|전체 토의|생각 노트|독서 기록/);
  for(const view of privateViews){await ui.go(view);assert.equal(ui.hash(),'#book/bremen-musicians/book');assert.doesNotMatch(ui.main(),/reading-text|chat-form|note-input|activity-card/)}
  const store=savedAccount(ui,'chaekdam.user.reader-one');
  assert.equal(store.books['bremen-musicians'],undefined);
});

test('adding from details enables reading, both discussions, notes and records',async()=>{
  const ui=await openApp({user:{id:'reader-two',nickname:'독자',username:'reader',role:'user'}});await ui.finishAuth();
  await ui.click('add-shelf');
  assert.match(ui.main(),/data-action="read"/);assert.match(ui.main(),/class="space-card"/);assert.match(ui.nav(),/책 읽기/);
  const markers={reader:/reading-text/,activity:/activity-card/,chat:/chat-form/,'chapter-chat/2':/chat-form/,notes:/note-input/,journey:/chapter-grid/};
  for(const view of privateViews){await ui.go(view);assert.match(ui.main(),markers[view]);assert.equal(ui.hash(),'#book/bremen-musicians/'+(['chat','chapter-chat/2'].includes(view)?'chapter-chat/1':view))}
});

test('reload of an owned reader waits for the account shelf and keeps the reader URL',async()=>{
  const ui=await openApp({user:{id:'returning',nickname:'독자'},shelf:['bremen-musicians'],hash:'#book/bremen-musicians/reader'});
  assert.match(ui.main(),/내 책가방을 확인하는 중/);
  assert.doesNotMatch(ui.main(),/reading-text/);
  await ui.finishAuth();assert.equal(ui.hash(),'#book/bremen-musicians/reader');assert.match(ui.main(),/reading-text/);
});

test('guest and offline preview cannot open activities even with legacy shelf and records',async()=>{
  for(const offline of [false,true]){
    const stored={'starbook.v2':JSON.stringify({...L.migrate(null),shelf:['bremen-musicians'],books:{'bremen-musicians':{...L.freshProgress(),started:true}}})};
    const ui=await openApp({offline,stored,hash:'#book/bremen-musicians/notes'});await ui.finishAuth();
    assert.equal(ui.hash(),'#book/bremen-musicians/book');assert.doesNotMatch(ui.main(),/note-input|data-action="read"/);
    assert.match(ui.main(),/내 책가방에 담기/);
    assert.equal(savedAccount(ui,'starbook.v2').books['bremen-musicians'].started,true);
  }
});


test('shelf removal hides activity controls, keeps notes, and re-adding restores them',async()=>{
  const progress={...L.freshProgress(),started:true,notes:[{text:'소중한 노트',chapter:1,kind:'자유 노트',date:'오늘'}]};
  const stored={'chaekdam.user.removing':JSON.stringify({...L.migrate(null),shelf:['bremen-musicians'],books:{'bremen-musicians':progress}})};
  const ui=await openApp({user:{id:'removing',nickname:'독자'},shelf:['bremen-musicians'],stored});await ui.finishAuth();
  assert.match(ui.main(),/data-action="remove-shelf"/);
  await ui.click('confirm-remove-shelf','bremen-musicians');
  assert.doesNotMatch(ui.main(),/data-action="read"|class="space-card"/);
  await ui.go('notes');assert.equal(ui.hash(),'#book/bremen-musicians/book');
  assert.equal(savedAccount(ui,'chaekdam.user.removing').books['bremen-musicians'].notes[0].text,'소중한 노트');
  await ui.click('add-shelf');await ui.go('notes');assert.match(ui.main(),/소중한 노트/);
});


test('saved paragraph markers survive reload, stay in their book/chapter and disappear after removal',async()=>{
  const user={id:'bookmark-reader',nickname:'독자'};
  const progress={...L.freshProgress(),bookmarks:[{chapter:1,paragraph:1},{chapter:2,paragraph:0}]};
  const stored={'chaekdam.user.bookmark-reader':JSON.stringify({...L.migrate(null),books:{'bremen-musicians':progress},shelf:['bremen-musicians']})};
  const ui=await openApp({user,shelf:['bremen-musicians'],stored,hash:'#book/bremen-musicians/reader'});await ui.finishAuth();
  assert.match(ui.main(),/<p id="paragraph-1" data-paragraph="1" class="bookmarked"><button type="button" class="bookmark-marker"/);
  assert.doesNotMatch(ui.main(),/<p id="paragraph-0"[^>]*class="bookmarked"/);
  await ui.click('bookmark');await ui.click('bookmark');
  await ui.go('journey');await ui.go('reader');
  assert.match(ui.main(),/<p id="paragraph-0" data-paragraph="0" class="bookmarked"/);
  const saved=savedAccount(ui,'chaekdam.user.bookmark-reader');
  assert.equal(saved.books['bremen-musicians'].bookmarks.length,3);
  const reloaded=await openApp({user,shelf:['bremen-musicians'],stored:Object.fromEntries(ui.storage),hash:'#book/bremen-musicians/reader'});await reloaded.finishAuth();
  assert.match(reloaded.main(),/<p id="paragraph-0"[^>]*class="bookmarked"/);
  assert.match(reloaded.main(), /data-action="remove-bookmark" data-chapter="1" data-paragraph="1"/);
  await reloaded.click('remove-bookmark',undefined,{chapter:'1',paragraph:'1'});
  assert.equal(reloaded.hash(),'#book/bremen-musicians/reader');
  const remaining=savedAccount(reloaded,'chaekdam.user.bookmark-reader').books['bremen-musicians'].bookmarks;
  assert.deepEqual(remaining,[{chapter:2,paragraph:0},{chapter:1,paragraph:0}]);
  await reloaded.go('journey');await reloaded.go('reader');
  assert.doesNotMatch(reloaded.main(),/<p id="paragraph-1"[^>]*class="bookmarked"/);
  assert.match(reloaded.main(),/<p id="paragraph-0"[^>]*class="bookmarked"/);
});


test('legacy completion and bookmarks survive but do not bypass saved-answer gate',async()=>{
 const key='chaekdam.user.legacy';
 const old={chapter:27,started:true,completed:Array.from({length:27},(_,i)=>i+1),bookmarks:[{chapter:27,paragraph:0}],notes:[],answers:{},chats:{},positions:{},drafts:{},members:[]};
 const ui=await openApp({user:{id:'legacy'},shelf:['little-prince'],stored:{[key]:JSON.stringify({...L.migrate(null),books:{'little-prince':old},shelf:['little-prince']})},hash:'#book/little-prince/journey'});await ui.finishAuth();
 assert.match(ui.main(),/6 \/ 6/);await ui.go('reader','little-prince');assert.match(ui.main(),/CHAPTER 01/);
 await ui.click('next');assert.match(ui.main(),/CHAPTER 01/);assert.match(ui.toast(),/빛나는 삽화/);
 const state=savedAccount(ui,key).books['little-prince'];assert.equal(state.bookmarks[0].chapter,6);assert.equal(state.completed.length,6);
});


test('all six illustrations open the requested character question dialog without duplicate completion',async()=>{
  const user={id:'art-reader',nickname:'독자'};
  const stored={'chaekdam.user.art-reader':JSON.stringify({...L.migrate(null),books:{'little-prince':L.freshProgress()},shelf:['little-prince','bremen-musicians']})};
  const ui=await openApp({user,shelf:['little-prince','bremen-musicians'],stored,hash:'#book/little-prince/reader'});await ui.finishAuth();
  const names=['조종사','어린왕자','조종사','장미','여우','어린왕자'];
  const mediaContext={window:{}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../web/book-media.js'),'utf8'),mediaContext);
  const readingArt=mediaContext.window.BOOK_MEDIA['little-prince'].inlineIllustrations;

  for(let i=1;i<=6;i++){
    await ui.click('toc-chapter',undefined,{chapter:String(i)});
    assert.match(ui.main(),new RegExp(`little-prince-${i}\\.png`));
    assert.match(ui.main(),new RegExp(`data-character="${names[i-1]}"`));
    const html=ui.main(),chapter=catalog.find(b=>b.id==='little-prince').chapters[i-1];
    assert.equal((html.match(/class="reading-inline-art"/g)||[]).length,3);
    assert.equal(readingArt[i].length,3);
    const total=chapter.paragraphs.reduce((n,p)=>n+p.length,0);
    let priorFraction=0,priorImage=-1;
    for(const art of readingArt[i]){
      const imageAt=html.indexOf(art.src),paragraphEnd=html.indexOf('</p>',html.indexOf(`id="paragraph-${art.afterParagraph}"`));
      const nextParagraph=html.indexOf(`id="paragraph-${art.afterParagraph+1}"`);
      assert(imageAt>paragraphEnd && imageAt<nextParagraph && imageAt>priorImage);
      assert(imageAt<html.indexOf('class="reader-last-page"'));
      const fraction=chapter.paragraphs.slice(0,art.afterParagraph+1).reduce((n,p)=>n+p.length,0)/total;
      assert(fraction-priorFraction>=0.12,'Illustrations must leave substantial reading between them');
      assert(fraction<0.9,'Keep the last reading illustration within the story');
      priorFraction=fraction;priorImage=imageAt;
      assert(fs.existsSync(path.join(__dirname,'../web',art.src)));
    }

    assert.match(ui.main(),/class="character-hotspot" data-action="chapter-event"/);
    assert.match(ui.main(),/class="character-halo"/);assert.match(ui.main(),/clip-path:polygon\(/);assert.doesNotMatch(ui.main(),/class="character-tag"|stroke-width=/);assert.match(ui.main(),/feGaussianBlur/);
    assert.doesNotMatch(ui.main(),/<button class="primary" data-action="chapter-event"/);
    await ui.click('chapter-event');assert.equal(ui.hash(),'#book/little-prince/reader');assert.equal(ui.modalOpen(),true);
    assert.match(ui.modal(),/chapter-event-answer/);assert.match(ui.modal(),new RegExp(`${names[i-1]}의 물음`));
    const progress=savedAccount(ui,'chaekdam.user.art-reader').books['little-prince'];
    assert(!progress.completed.includes(i));assert.equal(progress.chapter,i);
    await ui.inputAnswer(i+'장의 생각');await ui.submitAnswer();
    await ui.go('reader','little-prince');assert.match(ui.main(),/이 장의 활동 다시 보기/);
    await ui.click('chapter-event');assert.equal(ui.hash(),'#book/little-prince/reader');assert.equal(ui.modalOpen(),true);
    assert.equal(savedAccount(ui,'chaekdam.user.art-reader').books['little-prince'].completed.filter(ch=>ch===i).length,1);
  }
  await ui.go('reader','bremen-musicians');assert.match(ui.main(),/chapter-illustration/);assert.match(ui.main(),/data-character="개"/);
});

test('outside next blocks missing and draft answers; saved answer unlocks after reload',async()=>{
 const user={id:'gate'},key='chaekdam.user.gate';const ui=await openApp({user,shelf:['bremen-musicians'],hash:'#book/bremen-musicians/reader'});await ui.finishAuth();
 await ui.click('next');assert.match(ui.main(),/CHAPTER 01/);assert.match(ui.toast(),/빛나는 삽화/);
 await ui.click('chapter-event');await ui.inputAnswer('친구를 도울래요');await ui.click('close-chapter-event');await ui.click('next');assert.match(ui.main(),/CHAPTER 01/);
 await ui.click('chapter-event');await ui.submitAnswer();await ui.click('close-chapter-event');await ui.click('next');assert.match(ui.main(),/CHAPTER 02/);
 const reload=await openApp({user,shelf:['bremen-musicians'],stored:Object.fromEntries(ui.storage),hash:'#book/bremen-musicians/reader'});await reload.finishAuth();await reload.click('previous');await reload.click('next');assert.match(reload.main(),/CHAPTER 02/);
 assert.deepEqual(savedAccount(reload,key).books['bremen-musicians'].completed,[1]);
});


test('review shows each saved illustration answer in order without changing reading position',async()=>{
 for(const [bookId,count] of [['bremen-musicians',4],['little-prince',6]]){
 const user={id:'review-'+bookId},key='chaekdam.user.'+user.id;const ui=await openApp({user,shelf:[bookId],hash:'#book/'+bookId+'/reader'});await ui.finishAuth();
 for(let i=1;i<=count;i++){
  await ui.click('next');assert.equal(ui.reviewOpen(),false);assert.match(ui.main(),new RegExp('CHAPTER 0'+i));
  await ui.click('chapter-event');await ui.inputAnswer('저장한 '+i+'장 <생각>');await ui.submitAnswer();await ui.click('chapter-event-next');
 }
 assert(ui.reviewOpen());assert.match(ui.review(),/data-action="review-previous" disabled/);
 for(let i=1;i<=count;i++){
  assert.match(ui.review(),new RegExp(i+' / '+count));assert.match(ui.review(),new RegExp('저장한 '+i+'장 &lt;생각&gt;'));assert.match(ui.review(),/review-illustration/);assert.doesNotMatch(ui.review(),/<textarea|<form/);
  assert.equal(savedAccount(ui,key).books[bookId].chapter,count);
  if(i<count)await ui.click('review-next');
 }
 await ui.click('review-previous');assert.match(ui.review(),new RegExp((count-1)+' / '+count));await ui.click('review-next');assert.match(ui.review(),new RegExp(count+' / '+count));assert.doesNotMatch(ui.review(),/통계|reading-donut|더 오래/);assert.doesNotMatch(ui.review(),/돌아가기/);assert.match(ui.review(),/data-action="finish-review">마치기/);await ui.click('finish-review');assert.equal(ui.reviewOpen(),false);assert.equal(ui.hash(),'#book/'+bookId+'/book');
 assert.equal(savedAccount(ui,key).books[bookId].eventAnswers[count].text,'저장한 '+count+'장 <생각>');
 await ui.go('reader',bookId);await ui.click('next');assert(ui.reviewOpen());assert.match(ui.review(),new RegExp('1 / '+count));
 }
});


test('TOC, bookmarks, reading records and old chat routes cannot skip an unanswered chapter',async()=>{
 const ui=await openApp({user:{id:'skip'},shelf:['bremen-musicians'],hash:'#book/bremen-musicians/reader'});await ui.finishAuth();
 for(const action of ['toc-chapter','go-chapter','open-bookmark']){await ui.click(action,undefined,{chapter:'4',paragraph:'2'});assert.match(ui.main(),/CHAPTER 01/)}
 await ui.go('chat/4');assert.equal(ui.hash(),'#book/bremen-musicians/chapter-chat/1');assert.match(ui.main(),/1장 토의/);
 await ui.go('reader');await ui.click('chapter-event');await ui.inputAnswer('한 장의 생각');await ui.submitAnswer();await ui.click('close-chapter-event');await ui.click('toc-chapter',undefined,{chapter:'2'});assert.match(ui.main(),/CHAPTER 02/);await ui.click('previous');assert.match(ui.main(),/CHAPTER 01/);
});


test('chapter event retains chapter drafts, saves question and answer to notes and updates without duplication',async()=>{
  const user={id:'event-answer',nickname:'독자'};
  const ui=await openApp({user,shelf:['little-prince'],hash:'#book/little-prince/reader'});await ui.finishAuth();
  await ui.click('chapter-event');assert(ui.modalOpen());assert.match(ui.modal(),/pilot.png/);assert.match(ui.modal(),/상자 속 양/);
  await ui.inputAnswer('내가 보지 못한 마음도 상상해 볼 수 있어요.');
  await ui.click('close-chapter-event');assert.equal(ui.modalOpen(),false);assert.equal(ui.hash(),'#book/little-prince/reader');
  await ui.click('chapter-event');assert.match(ui.modal(),/내가 보지 못한 마음도/);
  await ui.submitAnswer();
  let p=savedAccount(ui,'chaekdam.user.event-answer').books['little-prince'];
  assert.equal(p.notes.length,1);assert.match(p.notes[0].question,/상자 속 양/);assert.equal(p.notes[0].chapter,1);assert.equal(p.eventAnswers[1].role,'pilot');
  await ui.inputAnswer('친구가 느끼는 마음을 먼저 생각해 볼래요.');await ui.submitAnswer();
  p=savedAccount(ui,'chaekdam.user.event-answer').books['little-prince'];assert.equal(p.notes.length,1);assert.equal(p.notes[0].text,'친구가 느끼는 마음을 먼저 생각해 볼래요.');
  await ui.click('close-chapter-event');
  for(let i=2;i<=4;i++){await ui.click('toc-chapter',undefined,{chapter:String(i)});await ui.click('chapter-event');await ui.inputAnswer('중간 장 생각');await ui.submitAnswer();await ui.click('close-chapter-event');}
  await ui.click('toc-chapter',undefined,{chapter:'5'});await ui.click('chapter-event');
  assert.match(ui.modal(),/fox.png/);assert.match(ui.modal(),/단 하나의 친구/);assert.doesNotMatch(ui.modal(),/친구가 느끼는 마음/);
  await ui.inputAnswer('기다리는 시간');await ui.click('close-chapter-event');
  const reload=await openApp({user,shelf:['little-prince'],stored:Object.fromEntries(ui.storage),hash:'#book/little-prince/reader'});await reload.finishAuth();await reload.click('chapter-event');assert.match(reload.modal(),/기다리는 시간/);
});


test('once saved, editing a draft does not lock the previously completed chapter again',async()=>{
 const ui=await openApp({user:{id:'once'},shelf:['little-prince'],hash:'#book/little-prince/reader'});await ui.finishAuth();
 await ui.click('chapter-event');await ui.inputAnswer('저장 전');assert(ui.eventNextDisabled());await ui.click('chapter-event-next');assert(ui.modalOpen());await ui.submitAnswer();assert.equal(ui.eventNextDisabled(),false);
 await ui.inputAnswer('아직 저장하지 않은 수정');assert.equal(ui.eventNextDisabled(),false);await ui.click('chapter-event-next');assert.match(ui.main(),/CHAPTER 02/);
 const p=savedAccount(ui,'chaekdam.user.once').books['little-prince'];assert.equal(p.eventAnswers[1].text,'저장 전');assert.equal(p.drafts['event-1'],'아직 저장하지 않은 수정');
});


test('blank answers never unlock final chapter review',async()=>{
 const ui=await openApp({user:{id:'blank'},shelf:['bremen-musicians'],hash:'#book/bremen-musicians/reader'});await ui.finishAuth();
 await ui.click('chapter-event');await ui.inputAnswer('   ');await ui.submitAnswer();await ui.click('close-chapter-event');await ui.click('next');assert.match(ui.main(),/CHAPTER 01/);assert.equal(ui.reviewOpen(),false);
});


test('account page has no management link even with a cached legacy role',async()=>{
  const ui=await openApp({user:{id:'legacy-admin',username:'admin',nickname:'기존 독자',role:'admin'},hash:'#account'});
  await ui.finishAuth();
  assert.match(ui.main(),/일반 사용자/);
  assert.doesNotMatch(ui.main(),/admin.html|관리자 페이지|관리자 도구/);
});


test('only chapter AI remains; old routes redirect and stored discussions are preserved',async()=>{
 const key='chaekdam.user.chat-reader';const p={...L.freshProgress(),chats:{1:[{role:'user',content:'장별 토의 기록'}]},bookChat:[{role:'user',content:'이전 전체 토의'}],whatIfChats:{1:[{role:'user',content:'이전 가정 활동'}]}};
 const ui=await openApp({user:{id:'chat-reader'},shelf:['little-prince'],stored:{[key]:JSON.stringify({...L.migrate(null),books:{'little-prince':p},shelf:['little-prince']})},hash:'#book/little-prince/chat/1'});await ui.finishAuth();
 assert.equal(ui.hash(),'#book/little-prince/chapter-chat/1');assert.match(ui.main(),/장별 토의 기록/);assert.match(ui.main(),/등장인물 1/);assert.doesNotMatch(ui.main(),/나라면|room-switch|chat-disclaimer|이전 전체 토의|이전 가정 활동/);
 const saved=savedAccount(ui,key).books['little-prince'];assert.equal(saved.bookChat.length,1);assert.equal(saved.whatIfChats[1].length,1);
 await ui.go('book','little-prince');assert.match(ui.main(),/이 장의 토의/);assert.doesNotMatch(ui.main(),/나라면 어땠을까/);
});



test('discussion picker only offers visited chapters and preserves chapter-specific conversations',async()=>{
 const user={id:'picker'},key='chaekdam.user.picker';
 const progress={...L.freshProgress(),started:true,chapter:2,completed:[1],readThrough:2,eventAnswers:{1:{text:'첫 장 답변'}},chats:{'1':[{role:'user',content:'첫 장 대화'}],'2':[{role:'user',content:'둘째 장 대화'}]}};
 const stored={[key]:JSON.stringify({...L.migrate(null),books:{'bremen-musicians':progress},shelf:['bremen-musicians']})};
 const ui=await openApp({user,shelf:['bremen-musicians'],stored,hash:'#book/bremen-musicians/chapter-chat/2'});await ui.finishAuth();
 assert.match(ui.main(),/id="discussion-chapter"/);
 const options=()=>ui.main().match(/<details id="discussion-chapter"[\s\S]*?<\/details>/)[0];
 assert.match(options(),/data-chapter="1"/);assert.match(options(),/data-chapter="2"/);assert.doesNotMatch(options(),/data-chapter="3"|data-chapter="4"/);
 await ui.selectDiscussion(1);assert.match(ui.hash(),/chapter-chat\/1$/);
 await ui.selectDiscussion(2);assert.match(ui.hash(),/chapter-chat\/2$/);
 await ui.selectDiscussion(4);assert.match(ui.hash(),/chapter-chat\/2$/);
 await ui.go('chapter-chat/4');assert.match(ui.hash(),/chapter-chat\/2$/);
 const data=savedAccount(ui,key);assert.equal(data.books['bremen-musicians'].readThrough,2);
 assert.deepEqual(Object.fromEntries(Object.entries(data.books['bremen-musicians'].chats).map(([k,m])=>[k,m.map(({role,content})=>({role,content}))])),progress.chats);
});

test('saving a chapter alone does not unlock discussion for the unread next chapter',async()=>{
 const user={id:'no-skip'},key='chaekdam.user.no-skip';
 const progress={...L.freshProgress(),started:true,chapter:1,completed:[1],eventAnswers:{1:{text:'저장했어'}}};
 const stored={[key]:JSON.stringify({...L.migrate(null),books:{'bremen-musicians':progress},shelf:['bremen-musicians']})};
 const ui=await openApp({user,shelf:['bremen-musicians'],stored,hash:'#book/bremen-musicians/chapter-chat/2'});await ui.finishAuth();
 assert.match(ui.hash(),/chapter-chat\/1$/);
 await ui.go('reader');await ui.click('next');await ui.go('chapter-chat/2');
 assert.match(ui.hash(),/chapter-chat\/2$/);
});

test('native shell does not create developer server controls',()=>{
 const source=fs.readFileSync(path.join(__dirname,'../web/server-settings.js'),'utf8');
 vm.runInNewContext(source,{window:{Capacitor:{isNativePlatform:()=>true}},document:{createElement(){throw Error('developer UI must not be created')}}});
 const html=fs.readFileSync(path.join(__dirname,'../web/index.html'),'utf8');assert.doesNotMatch(html,/<script[^>]+server-settings/);
});

test('discussion friends completely hide unread characters, including names, descriptions and portraits',async()=>{
 for(const [bookId,nextChapter,hiddenIds] of [['bremen-musicians',2,['cat','rooster']],['little-prince',5,['rose','fox']]]){
  const key='chaekdam.user.spoilers-'+bookId;
  const progress={...L.freshProgress(),started:true,readThrough:1,members:hiddenIds};
  const stored={[key]:JSON.stringify({...L.migrate(null),books:{[bookId]:progress},shelf:[bookId]})};
  const ui=await openApp({user:{id:'spoilers-'+bookId},shelf:[bookId],stored,hash:'#book/'+bookId+'/chapter-chat/1'});await ui.finishAuth();
  await ui.click('members');
  const b=catalog.find(b=>b.id===bookId);
  for(const id of hiddenIds){assert.doesNotMatch(ui.dialog(),new RegExp(id));assert(!ui.dialog().includes(b.personas[id].name));assert(!ui.dialog().includes(b.personas[id].desc));}
  assert.doesNotMatch(ui.dialog(),/disabled|장에서 만날/);
  await ui.go('reader',bookId);
  for(let i=1;i<nextChapter;i++){await ui.click('chapter-event');await ui.inputAnswer('읽은 장의 생각');await ui.submitAnswer();await ui.click('chapter-event-next');}
  await ui.go('chapter-chat/'+nextChapter,bookId);await ui.click('members');
  for(const id of hiddenIds)assert.match(ui.dialog(),new RegExp('value="'+id+'"'));
  await ui.selectDiscussion(1);await ui.click('members');
  for(const id of hiddenIds)assert.doesNotMatch(ui.dialog(),new RegExp('value="'+id+'"'));
 }
});


test('journey disables all unread chapter buttons and cannot navigate through a synthetic click',async()=>{
 const user={id:'journey-lock'},key='chaekdam.user.journey-lock';
 const progress={...L.freshProgress(),chapter:2,readThrough:2,started:true,eventAnswers:{1:{text:'저장'}},completed:[1]};
 const ui=await openApp({user,shelf:['bremen-musicians'],stored:{[key]:JSON.stringify({...L.migrate(null),books:{'bremen-musicians':progress}})},hash:'#book/bremen-musicians/journey'});await ui.finishAuth();
 for(const id of [1,2])assert.doesNotMatch(ui.main().match(new RegExp('<button class="chapter-dot[^>]*data-chapter="'+id+'"[^>]*>'))[0],/disabled/);
 for(const id of [3,4]){const button=ui.main().match(new RegExp('<button class="chapter-dot[^>]*data-chapter="'+id+'"[^>]*>'))[0];assert.match(button,/disabled aria-disabled="true"/);assert.doesNotMatch(button,new RegExp(catalog.find(b=>b.id==='bremen-musicians').chapters[id-1].title));}
 await ui.click('go-chapter',null,{chapter:'3'});assert.equal(ui.hash(),'#book/bremen-musicians/journey');
 await ui.click('go-chapter',null,{chapter:'1'});assert.equal(ui.hash(),'#book/bremen-musicians/reader');
});

test('discussion greets the reader and recommends an AI topic above the draft-preserving composer',async()=>{
 const user={id:'topic-ui',nickname:'별이'};
 const ui=await openApp({user,shelf:['bremen-musicians'],hash:'#book/bremen-musicians/chapter-chat/1'});await ui.finishAuth();
 assert.match(ui.main(),/안녕, 별이!/);assert.match(ui.main(),/궁금한 점은 뭐든 물어봐~/);
 assert.match(ui.main(),/class="topic-tools"[\s\S]*data-action="recommend-topic"[\s\S]*<form id="chat-form"/);
 await ui.inputChat('쓰고 있던 질문');await ui.click('recommend-topic');
 assert.equal(ui.topicCalls(),1);assert.match(ui.main(),/친구와 함께하는 선택/);assert.match(ui.main(),/>쓰고 있던 질문<\/textarea>/);
 await ui.refreshFromAccount();
 const notes=savedAccount(ui,'chaekdam.user.topic-ui').books['bremen-musicians'];assert.equal(notes.chats['1'][0].kind,'topic');
 assert(Object.values(ui.remote().entries).some(v=>v?.item?.kind==='topic'));
});


test('highlight memos join the note feed, jump to their exact paragraph and disappear after deletion',async()=>{
 const user={id:'note-highlights'},key='chaekdam.user.note-highlights',b=catalog.find(b=>b.id==='bremen-musicians'),text=b.chapters[0].paragraphs[2];
 const h={id:'jump-h',chapter:1,color:'pink',memo:'강조한 <생각>',quote:text.slice(3,14),ranges:[{paragraph:2,start:3,end:14,quote:text.slice(3,14)}],createdAt:10,updatedAt:10};
 const progress={...L.freshProgress(),chapter:2,readThrough:2,started:true,eventAnswers:{1:{text:'저장'}},notes:[{id:'normal',chapter:1,kind:'자유 노트',text:'일반 생각 노트',date:'오늘'}],highlights:{'jump-h':h,empty:{...h,id:'empty',memo:''}}};
 const ui=await openApp({user,shelf:['bremen-musicians'],stored:{[key]:JSON.stringify({...L.migrate(null),books:{'bremen-musicians':progress}})},hash:'#book/bremen-musicians/notes'});await ui.finishAuth();
 assert.match(ui.main(),/일반 생각 노트/);assert.match(ui.main(),/형광펜 메모/);assert.match(ui.main(),/강조한 &lt;생각&gt;/);assert.equal((ui.main().match(/class="note highlight-note"/g)||[]).length,1);
 await ui.click('open-highlight-location','jump-h');assert.equal(ui.hash(),'#book/bremen-musicians/reader');assert.match(ui.main(),/data-highlight-ids="[^>]*jump-h/);assert.equal(savedAccount(ui,key).books['bremen-musicians'].chapter,1);assert.equal(savedAccount(ui,key).books['bremen-musicians'].positions[1].paragraph,2);
 await ui.click('open-highlight','jump-h');await ui.click('delete-highlight');await ui.click('confirm-delete-highlight');await ui.go('notes');assert.doesNotMatch(ui.main(),/강조한 &lt;생각&gt;/);assert.match(ui.main(),/일반 생각 노트/);
});

test('review ends at the last saved answer for every book without statistics and preserves stored time records',async()=>{
 const media={window:{}};vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../web/book-media.js'),'utf8'),media);
 for(const book of catalog)for(const measured of [true,false]){
  const count=book.chapters.length,user={id:'review31-'+book.id+'-'+measured},key='chaekdam.user.'+user.id;
  const progress={...L.freshProgress(),chapter:count,readThrough:count,started:true,eventAnswers:Object.fromEntries(media.window.BOOK_MEDIA[book.id].events.map((e,i)=>[i+1,{text:'생각 '+(i+1),role:e.role,question:e.question}])),timeSessions:measured?{prior:{readingMs:60000,activityMs:30000}}:{}};
  const ui=await openApp({user,shelf:[book.id],stored:{[key]:JSON.stringify({...L.migrate(null),books:{[book.id]:progress}})},hash:'#book/'+book.id+'/reader'});await ui.finishAuth();await ui.click('next');assert(ui.reviewOpen());
  await ui.click('finish-review');assert(ui.reviewOpen(),'cannot finish before the last answer');
  for(let page=1;page<=count;page++){
   assert.match(ui.review(),new RegExp(page+' / '+count));assert.match(ui.review(),new RegExp('생각 '+page));assert.doesNotMatch(ui.review(),/내 독서 통계|통계 보기|reading-stats|reading-donut|더 오래|총 독서 시간/);
   if(page<count)await ui.click('review-next');
  }
  assert.match(ui.review(),/data-action="finish-review">마치기/);assert.doesNotMatch(ui.review(),/data-action="review-next"/);
  await ui.click('review-next');assert.match(ui.review(),new RegExp(count+' / '+count));
  await ui.click('review-previous');assert.match(ui.review(),new RegExp((count-1)+' / '+count));await ui.click('review-next');
  await ui.click('finish-review');assert.equal(ui.reviewOpen(),false);assert.equal(ui.hash(),'#book/'+book.id+'/book');
  const saved=savedAccount(ui,key).books[book.id];assert.equal(Object.keys(saved.eventAnswers).length,count);
  if(measured)assert.deepEqual(saved.timeSessions.prior,{readingMs:60000,activityMs:30000});
 }
});

test('the app credits reader and note writing separately and pauses an unfocused window',async()=>{
 const user={id:'clock-ui'},key='chaekdam.user.clock-ui',ui=await openApp({user,shelf:['bremen-musicians'],hash:'#book/bremen-musicians/reader'});await ui.finishAuth();
 await ui.advanceTime(4000);await ui.go('notes');await ui.advanceTime(3000);await ui.focusInput('note-input');await ui.advanceTime(2000);await ui.blurWindow();await ui.advanceTime(10000);await ui.focusWindow();await ui.advanceTime(1000);await ui.blurInput();await ui.go('reader');await ui.advanceTime(1000);await ui.go('journey');
 const totals=require('../web/reading-time.js').summarize(savedAccount(ui,key).books['bremen-musicians'].timeSessions);assert.equal(totals.readingSeconds,5);assert.equal(totals.activitySeconds,3);assert.equal(totals.totalSeconds,8);
});


test('discussion reading, writing, recommendations and member selection all accrue activity time',async()=>{
 const user={id:'discussion-clock'},key='chaekdam.user.discussion-clock';
 const ui=await openApp({user,shelf:['bremen-musicians'],hash:'#book/bremen-musicians/reader'});await ui.finishAuth();
 await ui.advanceTime(2000);await ui.go('chapter-chat/1');await ui.advanceTime(3000);
 await ui.click('members');await ui.advanceTime(2000);await ui.click('close-dialog');
 await ui.focusInput('chat-input');await ui.advanceTime(2000);await ui.click('recommend-topic');await ui.advanceTime(2000);await ui.blurInput();
 await ui.go('journey');
 const totals=require('../web/reading-time.js').summarize(savedAccount(ui,key).books['bremen-musicians'].timeSessions);
 assert.equal(totals.readingSeconds,2);assert.equal(totals.activitySeconds,9);assert.equal(totals.totalSeconds,11);
});

test('discussion time pauses outside the app, during settings, and after two idle minutes',async()=>{
 const user={id:'discussion-pause'},key='chaekdam.user.discussion-pause';
 const ui=await openApp({user,shelf:['bremen-musicians'],hash:'#book/bremen-musicians/chapter-chat/1'});await ui.finishAuth();
 await ui.advanceTime(2000);await ui.blurWindow();await ui.advanceTime(5000);await ui.focusWindow();
 await ui.click('settings');await ui.advanceTime(3000);await ui.click('close-dialog');await ui.advanceTime(130000);await ui.go('journey');
 const totals=require('../web/reading-time.js').summarize(savedAccount(ui,key).books['bremen-musicians'].timeSessions);
 assert.equal(totals.readingSeconds,0);assert.equal(totals.activitySeconds,122);assert.equal(totals.totalSeconds,122);
});

test('vocabulary meanings open for an owned book and remain part of focused reading time',async()=>{
 const user={id:'gloss-reader'},key='chaekdam.user.gloss-reader';
 const ui=await openApp({user,shelf:['bremen-musicians'],hash:'#book/bremen-musicians/reader'});await ui.finishAuth();
 const book=catalog.find(b=>b.id==='bremen-musicians'),word=require('../web/glossary.js').forParagraph(book,1,0).find(g=>g.term==='방앗간');
 await ui.advanceTime(2000);await ui.click('open-gloss',null,{glossId:word.id,glossParagraph:'0',glossStart:String(word.start)});
 assert.match(ui.dialog(),/단어 뜻/);assert.match(ui.dialog(),/방앗간/);assert.match(ui.dialog(),/곡식/);
 await ui.advanceTime(3000);await ui.blurWindow();await ui.advanceTime(5000);await ui.focusWindow();await ui.click('close-dialog');await ui.advanceTime(1000);
 await ui.go('journey');const totals=require('../web/reading-time.js').summarize(savedAccount(ui,key).books['bremen-musicians'].timeSessions);
 assert.equal(totals.readingSeconds,6);assert.equal(totals.activitySeconds,0);
});
