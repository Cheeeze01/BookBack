/* 책가방 V34 — paginated reading with release-gated text selection. */
(() => {
  'use strict';
  const L = window.BookLibrary;
  const H = window.ReaderHighlights;
  const R = window.ReadingTime;
  const G = window.ReaderGlossary;
  const $ = selector => document.querySelector(selector);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const A=window.ChaekdamAuth;
  let readerPager=null;
  let accountSync=null,syncStatus='saved',applyingAccount=false;
  const topicPending=new Set();
  function updateSyncStatus(value,detail=''){const previous=syncStatus;syncStatus=value;if(value==='error'&&previous!=='error'&&detail)toast(detail)}
  function applyAccountData(data){
    const before=uiFingerprint(),shelf=store.shelf,currentChapter=book&&privateViews.has(route)?state?.chapter:null;
    applyingAccount=true;
    window.AccountSync.reconcile(store,{...L.migrate(null),...data,shelf,reading:{...L.READING,...data.reading},books:data.books||{}});
    catalog.forEach(b=>{L.migrateChapterLayout(store,b);window.ReaderTextCorrections?.migrate(store,b)});
    if(book&&state&&currentChapter){state=L.progressFor(store,book.id);state.chapter=currentChapter;store.activeBook=book.id;}
    timeLedger.restore(KEY,store);
    applyingAccount=false;
    if(before!==uiFingerprint()&&authReady&&!pending.size&&!topicPending.size&&!$('#dialog').open&&!$('#chapter-event').open&&!$('#book-review').open&&!$('#highlight-dialog').open&&!highlightSelection?.active&&!document.activeElement?.matches('input,textarea,select'))render();
  }
  let authReady=false,account=null,authVersion=0,pendingAddBook=null,KEY='starbook.v2';
  const readJSON = key => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };
  let store = readJSON(KEY) || L.migrate(readJSON('starbook.v1'));
  store.reading = {...L.READING, ...store.reading};
  store.books ||= {}; store.imported ||= []; store.shelf ||= ['little-prince',...Object.keys(store.books).filter(id=>store.books[id].started)];
  const SUPPORTED_BOOKS=new Set(['little-prince','bremen-musicians','giving-tree','dog-poop','moon-lost-smile','prince-and-swallow']);
  const normalizeCatalog=items=>items.filter(raw=>SUPPORTED_BOOKS.has(raw.id)).map((raw,index)=>L.validateBook({...raw,addedOrder:raw.addedOrder??index+1}));
  let catalog = normalizeCatalog(window.BOOK_CATALOG);
  let book=null, state=null, route='shelf', filter='all', query='', api=null, activeSource=null;
  let exploreQuery='',exploreGrade='',exploreLength='',exploreTag='',exploreFiltersOpen=false;
  let toastTimer, scrollTimer, restoreFrame, restoring=false;
  let routeTrail=[location.hash||'#explore'], trailBack=false, keyboardOpen=false;
  const pending = new Set();
  const guide={name:'독서 도우미',emoji:'책',intro:1,desc:'서로 다른 생각을 연결하는 진행자'};
  const paths={shelf:'<path d="M8 5V4a4 4 0 0 1 8 0v1M6 5h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z"/><path d="M4 10h16M8 8v5M16 8v5M8 16h8v5"/>',reader:'<path d="M12 5v15M12 5Q7 2 2 5v15q5-3 10 0 5-3 10 0V5q-5-3-10 0Z"/>',chat:'<path d="M21 11a9 9 0 0 1-9 9H4l-3 2 1-6A9 9 0 1 1 21 11Z"/><path d="M7 10h.1M12 10h.1M17 10h.1"/>',notes:'<path d="M5 3h14v18H5zM9 8h6M9 12h6M9 16h3M3 7h3M3 12h3M3 17h3"/>',journey:'<path d="M4 20h17M6 16v-5M12 16V4M18 16V8"/>',search:'<circle cx="10" cy="10" r="6"/><path d="m15 15 6 6"/>',bookmark:'<path d="M6 3h12v18l-6-4-6 4Z"/>',list:'<path d="M8 5h13M8 12h13M8 19h13M3 5h.1M3 12h.1M3 19h.1"/>',settings:'<path d="M4 6h16M4 12h16M4 18h16M8 3v6M16 9v6M10 15v6"/>'};
  const icon = name => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${paths[name==='chapter-chat'?'chat':name]||paths.reader}</svg>`;
  const href = (view,id=book?.id) => ['shelf','explore','account','login','signup'].includes(view)?'#'+view:`#book/${encodeURIComponent(id)}/${view}${['chapter-chat','chat'].includes(view)?'/'+(state?.chapter||1):''}`;
  const inShelf=(id=book?.id)=>!!account&&store.shelf.includes(id);
  const privateViews=new Set(['reader','activity','chat','chapter-chat','notes','journey']);
  function requireShelf(){if(inShelf())return true;toast('먼저 이 책을 내 책가방에 담아 주세요.');navigate('book');return false}
  const roomScope=()=> 'chapter';
  const roomLimit=()=>state.chapter;
  const roomKey=()=>KEY+'|'+book.id+'|'+state.chapter;
  const roomMembers=()=>state.members;
  const chapter = () => book.chapters[state.chapter-1];
  const pct = (b,p) => Math.round(p.completed.length/b.chapters.length*100);
  const activity = () => book.activities.find(a=>a.chapter===state.chapter)||{chapter:state.chapter,question:'이 장에서 가장 기억에 남는 장면은 무엇인가요? 그 이유도 들려주세요.',imagine:'한 인물의 입장에서 이 장면의 뒷이야기를 상상해 보세요.',persona:'등장인물'};
  const person = id => id==='guide'?guide:book.personas[id]||{name:'나',emoji:'나'};
  const mediaForBook=()=>{const media=window.BOOK_MEDIA?.[book?.id];return media&&media.chapterCount===book.chapters.length&&media.events.every(e=>book.personas[e.role]||(e.speakerName&&e.speakerPortrait))?media:null};
  const portraitFor=role=>mediaForBook()?.portraits[role]||null;
  function avatarHTML(role,tag='div'){
    const p=person(role),file=portraitFor(role);
    return `<${tag} class="message-avatar${file?' portrait-avatar':''}"><span aria-hidden="true">${esc(p.emoji)}</span>${file?`<img class="persona-portrait" src="${esc(file)}" width="40" height="40" alt="" decoding="async">`:''}</${tag}>`;
  }
  document.addEventListener('error',event=>{if(event.target?.classList?.contains('persona-portrait'))event.target.hidden=true},true);
  const members = () => { const valid=roomMembers().filter(id=>book.personas[id]?.intro<=roomLimit());return valid.length?valid:Object.keys(book.personas).filter(id=>book.personas[id].intro<=roomLimit()).slice(0,1); };
  let timeTransition=false,appForeground=window.BOOKBAG_APP_ACTIVE!==false,windowFocused=document.hasFocus?.()??true,timeDirty=false;
  const timeLedger=new R.Ledger('session-'+crypto.randomUUID());
  const dialogueRoute=()=>['chat','chapter-chat'].includes(route);
  function timeContext(){
    if(timeTransition||!authReady||!account||!book||!state||store.books[book.id]!==state||!inShelf()||document.hidden||!appForeground||!windowFocused)return null;
    if($('#book-review').open)return null;
    if($('#dialog').open&&!(dialogueRoute()&&$('#dialog').dataset.timeScope==='discussion')&&!(route==='reader'&&$('#dialog').dataset.timeScope==='glossary'))return null;
    let kind=null;
    if($('#highlight-dialog').open){if(['create','edit'].includes(highlightContext?.mode))kind='activity'}
    else if(dialogueRoute()||$('#chapter-event').open||route==='activity'||route==='notes'&&document.activeElement?.id==='note-input')kind='activity';
    else if(route==='reader')kind='reading';
    return kind?{owner:KEY,bookId:book.id,store,kind}:null;
  }
  const timeClock=new R.Tracker({now:()=>window.performance?.now?.()??Date.now(),getContext:timeContext,credit:(context,kind,ms)=>{timeLedger.add(context,kind,ms);timeDirty=true}});
  function checkpointTime(){timeClock.pulse();if(timeDirty)save()}
  const uiFingerprint=()=>JSON.stringify(store,(key,value)=>key==='timeSessions'?undefined:value);
  function installReadingTime(){
    for(const name of ['pointerdown','keydown','input','focusin'])document.addEventListener(name,()=>timeClock.interact(),{capture:true,passive:true});
    document.addEventListener('scroll',()=>{if(!restoring)timeClock.interact()},{capture:true,passive:true});
    document.addEventListener('click',()=>Promise.resolve().then(()=>timeClock.pulse()));
    document.addEventListener('focusout',()=>Promise.resolve().then(()=>timeClock.pulse()));
    document.addEventListener('visibilitychange',checkpointTime);
    for(const id of ['chapter-event','highlight-dialog','book-review','dialog'])$('#'+id).addEventListener('close',()=>{timeClock.pulse();checkpointTime()});
    window.addEventListener('blur',()=>{timeClock.pulse();windowFocused=false;checkpointTime()});
    window.addEventListener('focus',()=>{windowFocused=true;timeClock.interact()});
    window.addEventListener('bookbag:lifecycle',event=>{timeClock.pulse();appForeground=!!event.detail?.active;if(appForeground)timeClock.interact();else checkpointTime()});
    window.setInterval?.(()=>timeClock.pulse(),1000);
    window.setInterval?.(checkpointTime,5000);
  }

  function save(){timeClock.pulse();try{if(accountSync&&!applyingAccount){const ok=accountSync.change(store);if(ok)timeDirty=false;return ok}localStorage.setItem(KEY,JSON.stringify(store));timeDirty=false;return true}catch{toast('저장 공간이 부족해요. 필요한 기록을 내보낸 뒤 오래된 노트를 정리해 주세요.');return false}}
  function toast(text){$('#toast').textContent=text;$('#toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').classList.remove('show'),3200)}
  let glossaryReturn=null;
  function dialog(html,timeScope=''){if(timeScope!=='glossary')glossaryReturn=null;$('#dialog').dataset.timeScope=timeScope;$('#dialog-content').innerHTML=html;$('#dialog').showModal()}
  const closeDialog=()=>{const target=glossaryReturn;glossaryReturn=null;$('#dialog').close();if(target?.isConnected)target.focus({preventScroll:true})};
  function capturePosition(){
    if(route!=='reader'||!book||restoring||$('#highlight-dialog').open)return;
    if(readerPager){state.positions[state.chapter]={...(readerPager.lastAnchor||readerPager.anchor())};return}
    const paragraphs=[...document.querySelectorAll('.reading-text p')];
    const el=paragraphs.find(p=>p.getBoundingClientRect().bottom>110)||paragraphs.at(-1);
    if(el)state.positions[state.chapter]={paragraph:Number(el.dataset.paragraph),offset:Math.round(110-el.getBoundingClientRect().top),top:window.scrollY<10};
  }
  function navigate(view,id=book?.id){capturePosition();save();const next=href(view,id);if(location.hash===next)render();else location.hash=next}
  function markChapterRead(){if(!state.completed.includes(state.chapter))state.completed.push(state.chapter);save()}
  const savedAnswer=id=>state.eventAnswers?.[id]?.text?.trim()||'';
  function unlockedChapter(){return book.chapters.find(ch=>!savedAnswer(ch.id))?.id||book.chapters.length}
  function discussionLimit(){return Math.min(unlockedChapter(),Math.max(1,state.readThrough||1))}
  function inviteIllustration(){
    toast('빛나는 삽화 속 친구를 눌러 이야기를 나눠 보세요!');
    if(readerPager)readerPager.go(readerPager.count-1);else document.querySelector('.illustration-stage')?.scrollIntoView?.({behavior:'smooth',block:'center'});
  }
  function chooseChapter(id,paragraph=0,end=false){
    if(!requireShelf())return;
    const target=Math.max(1,Math.min(book.chapters.length,Number(id)||1));
    if(target>unlockedChapter()){inviteIllustration();return}
    capturePosition();state.chapter=target;state.started=true;
    state.positions[target]={paragraph,offset:0,top:paragraph===0,...(end?{end:true,paginationVersion:34}:{})};save();restoring=true;navigate('reader');
  }
  function advanceChapter(){
    if(!requireShelf())return;
    if(!savedAnswer(state.chapter)){inviteIllustration();return}
    if(state.chapter<book.chapters.length)chooseChapter(state.chapter+1);
    else openReview();
  }
  function nav(){
    const global=[['explore','탐색','search'],['shelf','내 책가방','shelf'],['account',account?'내 정보':'로그인','settings']];
    const globalHTML=global.map(([v,t,i])=>`<a class="nav-item ${route===v?'active':''}" href="#${v}">${icon(i)}<span>${t}</span></a>`).join('');
    const items=book&&inShelf()?[['book','책 상세'],['reader','책 읽기'],['chapter-chat','책 토의'],['notes','생각 노트'],['journey','독서 기록']]:[];
    $('#desktop-nav').innerHTML=globalHTML+(book?`<div class="nav-book-label">${esc(book.title)}</div>${items.map(([v,t])=>`<a class="nav-item ${route===v?'active':''}" href="${href(v)}">${icon(v)}${t}</a>`).join('')}`:'');
    $('#mobile-nav').innerHTML=book&&inShelf()?items.map(([v,t])=>`<a class="nav-item ${route===v?'active':''}" href="${href(v)}">${icon(v)}<span>${t}</span></a>`).join(''):globalHTML;
    $('.avatar').textContent=account?account.nickname.slice(0,1):'나';
  }
  const cover=b=>L.coverHTML(b);
  const metadataHTML=b=>`<div class="reading-metadata"><span class="grade-chip">${esc(L.gradeLabel(b))}</span><span class="time-chip">약 ${L.readingMinutes(b)}분</span></div>`;
  const tagsHTML=b=>`<div class="topic-tags">${b.tags.map(t=>`<span class="category">${esc(t)}</span>`).join('')}</div>`;
  function sortPreference(view){
    store.listSort||={};const saved=store.listSort[view]||{};
    return {by:['added','title','author'].includes(saved.by)?saved.by:'added',direction:saved.direction==='asc'?'asc':'desc'};
  }
  function sortControls(view){
    const pref=sortPreference(view),label=view==='shelf'?'책가방':'탐색';
    return `<div class="sort-controls" data-sort-view="${view}"><label><span class="sr-only">${label} 정렬 기준</span><select data-sort="${view}" aria-label="${label} 정렬 기준">${[['added','추가순'],['title','이름순'],['author','작가순']].map(([v,t])=>`<option value="${v}" ${pref.by===v?'selected':''}>${t}</option>`).join('')}</select></label><button class="sort-direction" data-action="sort-direction" data-view="${view}" aria-label="${pref.direction==='asc'?'내림차순':'오름차순'}으로 전환" title="${pref.direction==='asc'?'오름차순':'내림차순'}"><span class="sort-arrow" aria-hidden="true">${pref.direction==='asc'?'↑':'↓'}</span><span class="sort-direction-label">${pref.direction==='asc'?'오름차순':'내림차순'}</span></button></div>`;
  }
  function updateSortControls(view){
    const button=document.querySelector('[data-sort-view="'+view+'"] .sort-direction'),pref=sortPreference(view);
    if(button){button.innerHTML=`<span class="sort-arrow" aria-hidden="true">${pref.direction==='asc'?'↑':'↓'}</span><span class="sort-direction-label">${pref.direction==='asc'?'오름차순':'내림차순'}</span>`;button.setAttribute('aria-label',(pref.direction==='asc'?'내림차순':'오름차순')+'으로 전환');button.setAttribute('title',pref.direction==='asc'?'오름차순':'내림차순')}
    if(view==='explore')updateExploreResults();else if($('#book-results'))$('#book-results').innerHTML=bookCards();
  }
  function setSort(view,change){store.listSort||={};store.listSort[view]={...sortPreference(view),...change};save();updateSortControls(view)}
  function bookCards(){
    const books=catalog.filter(b=>inShelf(b.id)).filter(b=>{const p=L.progressFor(store,b.id);return `${b.title} ${b.author}`.toLowerCase().includes(query.toLowerCase())&&(filter==='all'||(filter==='reading'?p.started&&p.completed.length<b.chapters.length:filter==='done'?p.completed.length===b.chapters.length:!p.started))});
    const ordered=L.sortBooks(books,sortPreference('shelf'),store.shelf);
    return ordered.length?ordered.map(b=>{const p=L.progressFor(store,b.id);return `<article class="book-card"><a class="book-card-link" href="${href('book',b.id)}"><div class="cover-wrap">${cover(b)}</div><h3>${esc(b.title)}</h3><div class="author">${esc(b.author)}</div>${metadataHTML(b)}<div class="book-meta"><span>${p.completed.length===b.chapters.length?'다 읽은 책':p.started?'읽는 중':'아직 읽지 않은 책'} · ${b.chapters.length}장</span><span>${pct(b,p)}%</span></div><div class="progress-track"><div class="progress-fill" style="width:${pct(b,p)}%"></div></div></a><a class="shelf-read" href="${href('reader',b.id)}" aria-label="${esc(b.title)} ${p.started?'이어 읽기':'읽기'}">${p.started?'이어 읽기':'읽기'} →</a></article>`}).join(''):'<div class="empty-state blank-result"><span class="big">▤</span><p>아직 담은 책이 없거나 검색 결과가 없어요.</p><a class="primary" href="#explore">탐색에서 책 만나기 →</a></div>';
  }
  function continueReading(){
    const reading=catalog.filter(b=>inShelf(b.id)&&store.books[b.id]?.started&&store.books[b.id].completed.length<b.chapters.length);
    const b=reading.find(b=>b.id===store.activeBook)||reading[0];if(!b)return '';
    const progress=store.books[b.id];
    return `<section class="continue-reading" aria-label="읽던 책 이어 읽기"><div class="continue-cover">${cover(b)}</div><div class="continue-copy"><span class="eyebrow">다시 펼쳐볼까요?</span><h2>${esc(b.title)}</h2><p>${progress.chapter}장 · ${pct(b,progress)}% 읽었어요</p><div class="progress-track"><div class="progress-fill" style="width:${pct(b,progress)}%"></div></div><a class="primary" href="${href('reader',b.id)}">이어 읽기 ${icon('reader')}</a></div></section>`;
  }
  function shelf(){return `<section class="greeting"><div><span class="eyebrow">나만의 작은 도서관</span><h1>내 책가방</h1><p class="subtitle">내가 담은 책과 생각을 차곡차곡 모아요.</p></div></section>${continueReading()||`<section class="library-banner bag-banner"><div class="bag-banner-copy"><span class="eyebrow">한 권씩, 나만의 속도로</span><h2>책을 펼치고,<br>생각을 넓혀요.</h2><p>마음에 남은 문장과 이야기를<br>내 책가방에 담아 보세요.</p></div><img class="bag-illustration" src="assets/bookbag-flat.svg" alt="" aria-hidden="true"></section>`}<div class="section-heading"><h2>담은 책 <span class="count">${catalog.filter(b=>inShelf(b.id)).length}</span></h2><span class="muted">나만의 책가방</span></div><div class="shelf-tools"><div class="tabs">${[['all','전체'],['reading','읽는 중'],['new','읽기 전'],['done','다 읽은 책']].map(([v,t])=>`<button class="tab ${filter===v?'active':''}" data-action="filter" data-value="${v}" aria-pressed="${filter===v}">${t}</button>`).join('')}</div><label class="search-box">${icon('search')}<span class="sr-only">책 검색</span><input id="book-search" type="search" placeholder="제목 또는 작가 검색" value="${esc(query)}"></label></div><div class="list-order-row"><span class="muted">담은 순서 또는 이름으로 찾아요.</span>${sortControls('shelf')}</div><div id="book-results" class="books">${bookCards()}</div>`}
  function exploreBooks(){
    return L.sortBooks(L.filterBooks(catalog,{query:exploreQuery,grade:exploreGrade,length:exploreLength,tag:exploreTag}),sortPreference('explore'));
  }
  function exploreCards(){
    const picks=exploreBooks();
    return picks.length?picks.map(b=>`<a class="discovery-card" href="${href('book',b.id)}"><div class="discovery-cover">${cover(b)}</div><div class="discovery-copy">${tagsHTML(b)}<h3>${esc(b.title)}</h3><p class="author">${esc(b.author)}</p>${metadataHTML(b)}<p>${esc(b.recommendation)}</p><span class="discovery-link">${inShelf(b.id)?'내 책가방에 담긴 책':'책 살펴보기'} <span aria-hidden="true">→</span></span></div></a>`).join(''):'<div class="empty-state blank-result"><p>조건에 맞는 책이 없어요.<br>다른 검색어나 필터로 찾아볼까요?</p><button class="secondary" data-action="reset-explore">검색·필터 초기화</button></div>';
  }
  function updateExploreResults(){
    $('#explore-results').innerHTML=exploreCards();$('#explore-count').textContent=exploreBooks().length;
    $('#explore-filter-count').textContent=[exploreGrade,exploreLength,exploreTag].filter(Boolean).length;
  }
  function explore(){
    const tags=[...new Set(catalog.flatMap(b=>b.tags))].sort((a,b)=>a.localeCompare(b,'ko'));
    const options=(items,selected)=>items.map(([v,t])=>`<option value="${esc(v)}" ${selected===v?'selected':''}>${esc(t)}</option>`).join('');
    return `<section class="greeting"><div><span class="eyebrow">오늘의 책가방</span><h1>오늘은 어떤 이야기를<br>담아볼까요?</h1><p class="subtitle">마음이 가는 책을 골라 내 책가방에 담아요.</p></div></section><section class="discover-banner bag-banner"><div class="bag-banner-copy"><span class="badge">책과 함께하는 가을</span><h2>책 한 권,<br>생각 한 걸음.</h2><p>우정 · 성장 · 모험<br>새로운 이야기를 만나 보세요.</p></div><img class="bag-illustration" src="assets/bookbag-watercolor.png" alt="" aria-hidden="true"></section>
      <div class="section-heading"><h2>함께 읽기 좋은 책</h2><span class="muted">운영자 추천</span></div>
      <section class="explore-tools" aria-label="탐색 검색과 필터"><div class="explore-search-row"><label class="search-box">${icon('search')}<span class="sr-only">제목, 작가, 주제 태그 검색</span><input id="explore-search" type="search" maxlength="150" placeholder="제목 · 작가 · 주제 검색" value="${esc(exploreQuery)}"></label><button class="secondary filter-toggle" data-action="toggle-explore-filters" aria-controls="explore-filter-panel" aria-expanded="${exploreFiltersOpen}">필터 <span id="explore-filter-count" class="count">${[exploreGrade,exploreLength,exploreTag].filter(Boolean).length}</span></button></div>
      <div id="explore-filter-panel" class="explore-filter-panel" ${exploreFiltersOpen?'':'hidden'}><label>읽기 단계<select id="explore-grade">${options([['','전체 단계'],...L.LEVEL_NAMES.slice(1).map((name,i)=>[String(i+1),name])],exploreGrade)}</select></label><label>분량 · 예상 읽기 시간<select id="explore-length">${options([['','전체 분량'],['short','짧은 책 · 10분 이하'],['medium','중간 책 · 11~30분'],['long','긴 책 · 31분 이상']],exploreLength)}</select></label><label>주제 태그<select id="explore-tag">${options([['','전체 주제'],...tags.map(t=>[t,t])],exploreTag)}</select></label><button class="text-button" data-action="reset-explore">초기화</button></div>
      <div class="list-order-row"><span class="muted">도서 순서를 바꿔 볼까요?</span>${sortControls('explore')}</div><p class="explore-result-summary" role="status" aria-live="polite">찾은 책 <b id="explore-count">${exploreBooks().length}</b>권 · 읽기 시간은 책 전체 기준이에요.</p></section><div id="explore-results" class="discover-grid">${exploreCards()}</div>`;
  }
  async function useAccount(user,ids){
    timeTransition=true;pendingHighlightJump=null;
    closeChapterEvent();closeReview();closeHighlight();
    capturePosition();save();accountSync?.stop();accountSync=null;account=user;KEY=user?'chaekdam.user.'+user.id:'starbook.v2';
    store=readJSON(KEY)||L.migrate(null);store.reading={...L.READING,...store.reading};store.books||={};
    catalog.forEach(b=>{L.migrateChapterLayout(store,b);window.ReaderTextCorrections?.migrate(store,b)});
    store.shelf=user?ids:(store.shelf||['little-prince']);
    if(user){accountSync=new window.AccountSync.Client({owner:user.id,request:(path,options)=>A.request(path,options),storage:localStorage,onApply:applyAccountData,onStatus:updateSyncStatus});await accountSync.open(store);}
    timeTransition=false;updateSyncStatus(user?syncStatus:'saved');save();
  }
  function accountPage(){return account?`<section class="account-card"><span class="eyebrow">MY ACCOUNT</span><h1>${esc(account.nickname)} 님</h1><p class="subtitle">${esc(account.username)} · 일반 사용자</p><div class="account-links"><a class="secondary" href="#shelf">내 책가방 보기 →</a><button class="secondary" data-action="settings">읽기 설정</button><button class="text-button" data-action="logout">로그아웃</button></div><p class="editorial-note">담은 책은 계정에 저장돼요. 독서 진도·책갈피·대화·노트는 계정에 저장돼요. 같은 계정으로 앱과 웹에서 이어서 사용할 수 있어요.</p></section>`:authPage(false)}
  function authPage(signup=route==='signup'){return `<section class="account-card"><span class="eyebrow">WELCOME TO BOOKBAG</span><h1>${signup?'나만의 책가방을 만들어요':'다시 만나서 반가워요'}</h1><p class="subtitle">${signup?'실명 대신 별명으로 함께 읽어요.':'로그인하고 담아 둔 책을 이어서 만나세요.'}</p><form id="auth-form" data-signup="${signup}">${signup?'<label>별명<input name="nickname" required maxlength="30" autocomplete="nickname" placeholder="책 속에서 사용할 별명"></label>':''}<label>아이디<input name="username" required minlength="3" maxlength="32" pattern="[a-zA-Z0-9_-]+" autocomplete="username" placeholder="영문·숫자 3~32자"></label><label>비밀번호<input name="password" type="password" required minlength="8" maxlength="128" autocomplete="${signup?'new-password':'current-password'}" placeholder="8자 이상 입력해 주세요"></label>${signup?'<label>비밀번호 확인<input name="confirm" type="password" required minlength="8" maxlength="128" autocomplete="new-password" placeholder="비밀번호를 한 번 더 입력해 주세요"></label>':''}<p id="auth-error" class="error" role="alert"></p><button class="primary" type="submit">${signup?'회원가입':'로그인'}</button></form><p class="auth-switch">${signup?'이미 계정이 있나요? <a href="#login">로그인</a>':'처음 오셨나요? <a href="#signup">회원가입</a>'}</p><a class="text-button" href="#explore">먼저 책 둘러보기 →</a></section>`}
  async function submitAuth(form){
    const button=form.querySelector('button[type="submit"]'),error=$('#auth-error');button.disabled=true;error.textContent='';authVersion++;
    try{const data=new FormData(form);if(form.dataset.signup==='true'&&data.get('password')!==data.get('confirm'))throw Error('비밀번호 확인이 일치하지 않아요.');
      const user=form.dataset.signup==='true'?await A.signup(data.get('username'),data.get('password'),data.get('nickname')):await A.login(data.get('username'),data.get('password'));
      await useAccount(user,await A.shelf());form.reset();const target=pendingAddBook;pendingAddBook=null;if(target){navigate('book',target);toast('로그인했어요. 이 책을 책가방에 담아 보세요.')}else{navigate('shelf');toast('반가워요! 나만의 책가방을 준비했어요.');}
    }catch(e){error.textContent=e.message}finally{button.disabled=false}
  }
  async function addShelf(button){
    if(!account){pendingAddBook=book.id;navigate('login');toast('로그인하면 내 책가방에 담을 수 있어요.');return}
    const id=book.id,ownerId=account.id,ownerKey=KEY;button.disabled=true;
    try{await A.add(id);if(account?.id!==ownerId||KEY!==ownerKey)return;if(!store.shelf.includes(id))store.shelf.push(id);save();render();toast('내 책가방에 담았어요.')}catch(e){toast(e.message)}finally{button.disabled=false}
  }
  function askRemoveShelf(button){
    const id=button.dataset.id||book?.id,b=catalog.find(b=>b.id===id);if(!b||!inShelf(id))return;
    dialog(`<h2>책가방에서 꺼낼까요?</h2><p>‘${esc(b.title)}’을 내 책가방에서 뺍니다. 읽기 기록과 노트는 보관되며, 다시 담으면 이어서 볼 수 있어요.</p><div class="row"><button class="secondary" data-action="close-dialog">취소</button><button class="primary" data-action="confirm-remove-shelf" data-id="${esc(id)}">책가방에서 꺼내기</button></div>`);
  }
  async function removeShelf(button){
    const id=button.dataset.id;if(!account||!inShelf(id)||button.disabled)return;
    const ownerId=account.id,ownerKey=KEY;button.disabled=true;
    try{await A.remove(id);if(account?.id!==ownerId||KEY!==ownerKey)return;capturePosition();store.shelf=store.shelf.filter(x=>x!==id);save();closeDialog();render();toast('책가방에서 꺼냈어요.');}
    catch(e){toast(e.message)}finally{button.disabled=false}
  }
  function bookSpace(){
    const owned=inShelf();
    const reading=owned?`<button class="secondary" data-action="read">${state.started?'이어 읽기':'읽기'} →</button><button class="secondary" data-action="toc">목차</button><button class="text-button danger-button" data-action="remove-shelf" data-id="${esc(book.id)}">책가방에서 꺼내기</button>`:'';
    const progress=owned?`<div class="book-meta"><span>${state.completed.length} / ${book.chapters.length}장 읽음</span><span>${pct(book,state)}%</span></div><div class="progress-track"><div class="progress-fill" style="width:${pct(book,state)}%"></div></div>`:'';
    const spaces=owned?`<div class="section-heading"><h2>이 책과 함께한 시간</h2></div><div class="book-spaces">${[['chapter-chat','이 장의 토의','지금 읽은 장면과 인물의 마음을 이야기해요'],['notes','생각 노트',`${state.notes.length+highlightNoteItems().length}개의 생각이 담겨 있어요`],['journey','독서 기록',`${state.bookmarks.length}개의 책갈피를 모았어요`]].map(([v,t,d])=>`<a href="${href(v)}" class="space-card">${icon(v)}<h3>${t}</h3><p>${d}</p><span>→</span></a>`).join('')}</div>`:`<p class="editorial-note shelf-access-hint">내 책가방에 담으면 책 읽기, 독서 활동, 토의와 생각 노트를 이용할 수 있어요.</p>`;
    return `<section class="book-overview"><div class="overview-cover">${cover(book)}</div><div><span class="eyebrow">${owned?'MY BOOK SPACE':'DISCOVER A BOOK'}</span><h1>${esc(book.title)}</h1><p class="subtitle">${esc(book.author)} · ${book.chapters.length}장</p>${metadataHTML(book)}${tagsHTML(book)}<p class="book-description">${esc(book.description)}</p><div class="row detail-actions">${owned?'':`<button class="primary" data-action="add-shelf">＋ 내 책가방에 담기</button>`}${reading}</div>${progress}</div></section>${spaces}`;
  }
  function bookCrumb(label){return `<div class="breadcrumb"><a href="${href('book')}">← ${esc(book.title)}</a><span>${label}</span></div>`}
  let highlightContext=null,highlightSelection=null;
  const highlightRecord=id=>state?.highlights?.[id];
  function validHighlightContext(){return highlightContext&&KEY===highlightContext.owner&&book?.id===highlightContext.bookId&&state?.chapter===highlightContext.chapter&&route==='reader'}
  function refreshHighlightedParagraphs(){
    if(route!=='reader'||!state)return;
    document.querySelectorAll('.reading-text p[data-paragraph]').forEach(p=>{
      const i=Number(p.dataset.paragraph);
      p.innerHTML=(hasBookmark(i)?bookmarkMarker(i):'')+H.renderParagraph(chapter().paragraphs[i],state.highlights,state.chapter,i,G.forParagraph(book,state.chapter,i));
    });
    G.layoutCaptions($('.reading-text'));
  }
  function closeHighlight(){
    const modal=$('#highlight-dialog');if(modal.open)modal.close();
    highlightContext=null;highlightSelection?.clear();
  }
  function cancelHighlight(){
    if(validHighlightContext()&&['edit','delete'].includes(highlightContext.mode)){highlightContext.mode='view';showHighlight();return}
    closeHighlight();
  }
  function openHighlightSelection(ranges,source){
    if(route!=='reader'||!inShelf()||source.owner!==KEY||source.bookId!==book.id||source.chapter!==state.chapter)return;
    capturePosition();save();
    const existing=Object.values(state.highlights||{}).find(h=>h.chapter===state.chapter&&JSON.stringify(h.ranges)===JSON.stringify(ranges));
    highlightSelection?.clear();
    if(existing){openHighlight(existing.id,[existing.id]);return}
    highlightContext={owner:KEY,bookId:book.id,chapter:state.chapter,mode:'create',draft:{id:crypto.randomUUID(),textRevision:30,chapter:state.chapter,ranges,quote:ranges.map(r=>r.quote).join('\n'),color:'yellow',memo:'',createdAt:Date.now(),updatedAt:Date.now()},ids:[]};
    showHighlight();
  }
  function openHighlight(id,ids=[id]){
    if(!requireShelf()||route!=='reader')return;
    const record=highlightRecord(id);if(!record||record.chapter!==state.chapter)return;
    capturePosition();save();highlightSelection?.clear();
    highlightContext={owner:KEY,bookId:book.id,chapter:state.chapter,mode:'view',id,ids:ids.filter(x=>highlightRecord(x)?.chapter===state.chapter),expected:JSON.stringify(record)};
    showHighlight();
  }
  function showHighlight(){
    if(!validHighlightContext())return closeHighlight();
    const context=highlightContext,editing=['create','edit'].includes(context.mode),record=editing?context.draft:highlightRecord(context.id);
    if(!record){closeHighlight();toast('이 형광펜은 다른 기기에서 삭제됐어요.');return}
    const color=H.palette[record.color]?record.color:'yellow';
    const related=context.ids.length>1?`<nav class="highlight-related" aria-label="이 문구에 겹친 형광펜">${context.ids.filter(id=>highlightRecord(id)).map((id,i)=>`<button type="button" data-action="choose-highlight" data-id="${esc(id)}" aria-current="${id===context.id}">메모 ${i+1}</button>`).join('')}</nav>`:'';
    $('#highlight-content').innerHTML=`<section class="highlight-shell"><header class="highlight-header"><h2 id="highlight-title" tabindex="-1">${context.mode==='create'?'형광펜과 메모':context.mode==='edit'?'형광펜 수정':context.mode==='delete'?'형광펜을 삭제할까요?':'형광펜 메모'}</h2><button type="button" class="highlight-close" data-action="cancel-highlight" aria-label="형광펜 창 닫기">×</button></header>${related}<blockquote class="highlight-quote" style="--highlight-fill:${H.palette[color].fill}">${esc(record.quote)}</blockquote>${editing?`<form id="highlight-form"><fieldset class="highlight-colors"><legend>형광펜 색상</legend><div class="highlight-palette">${Object.entries(H.palette).map(([id,p])=>`<button type="button" class="highlight-swatch" data-action="highlight-color" data-color="${id}" aria-pressed="${id===color}" style="--highlight-fill:${p.fill}">${p.name}</button>`).join('')}</div></fieldset><label class="highlight-memo-label" for="highlight-memo">이 문구에 남길 메모 <span class="muted">(선택)</span></label><textarea id="highlight-memo" rows="4" maxlength="3000" placeholder="떠오른 생각을 적어 주세요.">${esc(record.memo)}</textarea><p id="highlight-feedback" class="highlight-feedback" role="status"></p><footer class="highlight-actions"><button type="button" class="secondary" data-action="cancel-highlight">취소</button><button type="submit" class="primary">확인</button></footer></form>`:context.mode==='delete'?`<p>선택한 형광펜과 메모를 함께 삭제합니다.</p><div class="highlight-actions"><button type="button" class="secondary" data-action="cancel-highlight">취소</button><button type="button" class="highlight-delete" data-action="confirm-delete-highlight">삭제</button></div>`:`<p class="muted">${H.palette[color].name} 형광펜 · ${record.chapter}장</p><h3 class="highlight-memo-label">남겨 둔 메모</h3><p class="highlight-memo-text${record.memo?'':' highlight-empty'}">${esc(record.memo||'저장한 메모가 없어요.')}</p><footer class="highlight-actions"><button type="button" class="highlight-delete" data-action="delete-highlight">삭제</button><button type="button" class="secondary" data-action="edit-highlight">수정</button><button type="button" class="primary" data-action="cancel-highlight">닫기</button></footer>`}</section>`;
    const modal=$('#highlight-dialog');if(!modal.open)modal.showModal();
    $('#highlight-title').focus({preventScroll:true});
  }
  function chooseHighlightColor(color){
    if(!validHighlightContext()||!H.palette[color]||!highlightContext.draft)return;
    highlightContext.draft.color=color;
    document.querySelectorAll('.highlight-swatch').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.color===color)));
    $('#highlight-dialog .highlight-quote').style.setProperty('--highlight-fill',H.palette[color].fill);
  }
  function highlightStillCurrent(){
    if(!validHighlightContext())return false;
    if(highlightContext.mode==='create')return true;
    const record=highlightRecord(highlightContext.id);
    if(!record){closeHighlight();toast('이 형광펜은 다른 기기에서 삭제됐어요.');return false}
    if(JSON.stringify(record)!==highlightContext.expected){highlightContext.mode='view';highlightContext.expected=JSON.stringify(record);showHighlight();toast('다른 기기에서 수정한 메모를 먼저 확인해 주세요.');return false}
    return true;
  }
  function saveHighlight(){
    if(!highlightStillCurrent()||!['create','edit'].includes(highlightContext.mode))return;
    const memo=$('#highlight-memo').value.trim(),feedback=$('#highlight-feedback');
    if(memo.length>3000){feedback.textContent='메모는 3,000자까지 적어 주세요.';return}
    const record={...highlightContext.draft,memo,updatedAt:Date.now()};
    try{record.ranges=H.normalizeRanges(record.ranges,chapter().paragraphs)}catch(e){feedback.textContent=e.message;return}
    state.highlights||={};const previous=state.highlights[record.id];state.highlights[record.id]=record;
    if(!save()){if(previous)state.highlights[record.id]=previous;else delete state.highlights[record.id];feedback.textContent='저장하지 못했어요. 메모를 복사한 뒤 다시 시도해 주세요.';return}
    closeHighlight();refreshHighlightedParagraphs();toast('형광펜과 메모를 계정에 저장하고 있어요.');
  }
  function deleteHighlight(){
    if(!highlightStillCurrent())return;
    const previous=highlightRecord(highlightContext.id);delete state.highlights[highlightContext.id];
    if(!save()){state.highlights[previous.id]=previous;return}
    closeHighlight();refreshHighlightedParagraphs();toast('형광펜과 메모를 삭제했어요.');
  }
  highlightSelection=H.installSelection({document,window,readContext:()=>route==='reader'&&inShelf()&&!$('#highlight-dialog').open&&!$('#dialog').open&&!$('#chapter-event').open&&!$('#book-review').open?{root:$('.reading-text'),paragraphs:chapter().paragraphs,owner:KEY,bookId:book.id,chapter:state.chapter,onError:toast}:null,onSelect:openHighlightSelection,onPending:ranges=>{const button=$('#highlight-selection-action');if(button)button.hidden=!ranges?.length}});

  const bookmarkMarker = paragraph => `<button type="button" class="bookmark-marker" data-action="remove-bookmark" data-chapter="${state.chapter}" data-paragraph="${paragraph}" aria-label="${paragraph+1}번째 문단 책갈피 삭제" title="눌러서 책갈피 삭제"></button>`;
  const hasBookmark = paragraph => state.bookmarks.some(b=>b.chapter===state.chapter&&b.paragraph===paragraph);
  function refreshParagraphMarkers(){
    if(route!=='reader')return;
    document.querySelectorAll('.reading-text p[data-paragraph]').forEach(p=>{
      const marked=hasBookmark(Number(p.dataset.paragraph));
      p.classList.toggle('bookmarked',marked);
      const marker=p.querySelector('.bookmark-marker');
      if(marked&&!marker)p.insertAdjacentHTML('afterbegin',bookmarkMarker(Number(p.dataset.paragraph)));
      else if(!marked&&marker)marker.remove();
    });
    relayoutReader();
  }
  // Media lives in book-media.js; reading and saved answers stay book-scoped.
  let chapterEvent=null;
  function closeChapterEvent(){
    const modal=$('#chapter-event');if(modal.open)modal.close();
    document.body.classList.remove('chapter-event-open');chapterEvent=null;
  }
  function openChapterEvent(){
    if(!requireShelf())return;
    const event=mediaForBook()?.events[state.chapter-1];if(!event)return;
    capturePosition();
    chapterEvent={...event,chapter:state.chapter,ownerKey:KEY,progress:state,savedText:state.eventAnswers?.[state.chapter]?.text??null};
    const name=event.speakerName||person(event.role).name;
    const portrait=event.speakerPortrait||portraitFor(event.role);
    const answer=state.drafts['event-'+state.chapter]??state.eventAnswers?.[state.chapter]?.text??'';
    $('#chapter-event-content').innerHTML=`<section class="chapter-event-shell"><button type="button" class="chapter-event-back" data-action="close-chapter-event" autofocus aria-label="돌아보기 닫기">← 돌아가기</button><header class="chapter-event-heading"><img class="chapter-event-portrait" src="${esc(portrait)}" width="200" height="200" alt="${esc(name)}"><p class="chapter-event-context">${state.chapter}장 · ${esc(chapter().title)}</p><h2 id="chapter-event-title">${esc(name)}의 물음</h2></header><p class="chapter-event-question" id="chapter-event-question">${esc(event.question)}</p><form id="chapter-event-form"><label for="chapter-event-answer">너의 생각을 들려줘</label><textarea id="chapter-event-answer" rows="4" maxlength="3000" placeholder="정답은 없어요. 떠오르는 생각을 자유롭게 적어 보세요." aria-describedby="chapter-event-question chapter-event-help">${esc(answer)}</textarea><div class="chapter-event-save"><p id="chapter-event-help">답변은 이 책의 생각 노트에 저장할 수 있어요.</p><button class="primary" type="submit">답변 저장</button></div><p id="chapter-event-feedback" role="status" aria-live="polite"></p><div class="chapter-event-navigation"><button type="button" id="chapter-event-next" class="secondary" data-action="chapter-event-next" ${!chapterEvent.savedText?'disabled':''}>${state.chapter===book.chapters.length?'내 생각 돌아보기':'다음 장 →'}</button><p>답변을 저장하면 다음으로 갈 수 있어요.</p></div></form></section>`;
    document.body.classList.add('chapter-event-open');$('#chapter-event').showModal();updateChatViewport();
  }
  function updateChapterEventNext(text){
    $('#chapter-event-next').disabled=!chapterEvent?.savedText;
  }
  function nextFromChapterEvent(){
    if(!chapterEvent||chapterEvent.ownerKey!==KEY||chapterEvent.progress!==state)return;
    if(!chapterEvent.savedText)return;
    closeChapterEvent();actions.next();
  }
  function saveChapterEventAnswer(){
    const context=chapterEvent;if(!context||context.ownerKey!==KEY||context.progress!==state)return;
    const text=$('#chapter-event-answer').value.trim(),feedback=$('#chapter-event-feedback');
    if(!text){feedback.textContent='떠오르는 생각을 한 문장 적어 주세요.';$('#chapter-event-answer').focus();return}
    if(text.length>3000){feedback.textContent='답변은 3000자까지 적을 수 있어요.';return}
    const snapshot=JSON.stringify({eventAnswers:state.eventAnswers||{},notes:state.notes,drafts:state.drafts,completed:state.completed});
    state.eventAnswers||={};const previous=state.eventAnswers[context.chapter];
    const existing=state.notes.find(n=>n.id===previous?.noteId&&n.chapter===context.chapter&&n.kind==='인물과의 독서 활동');
    const note=existing||{id:crypto.randomUUID(),createdAt:Date.now(),chapter:context.chapter,kind:'인물과의 독서 활동'};
    Object.assign(note,{text,question:context.question,date:new Date().toLocaleDateString('ko-KR')});
    if(!existing)state.notes.push(note);
    state.eventAnswers[context.chapter]={text,question:context.question,role:context.role,noteId:note.id};
    if(!state.completed.includes(context.chapter))state.completed.push(context.chapter);
    delete state.drafts['event-'+context.chapter];
    if(save()){context.savedText=text;feedback.textContent='질문과 답변을 생각 노트에 저장했어요.'}
    else{Object.assign(state,JSON.parse(snapshot));context.savedText=state.eventAnswers?.[context.chapter]?.text||null;feedback.textContent='저장하지 못했어요. 창을 닫기 전에 답변을 복사해 주세요.'}
    updateChapterEventNext(text);
  }
  let review=null;
  function closeReview(){
    const modal=$('#book-review');if(modal.open)modal.close();
    document.body.classList.remove('review-open');review=null;
  }
  function openReview(){
    if(!requireShelf())return;
    if(book.chapters.some(ch=>!savedAnswer(ch.id))){inviteIllustration();return}
    closeChapterEvent();capturePosition();
    review={index:0,owner:KEY,bookId:book.id};showReviewPage(0);
    document.body.classList.add('review-open');$('#book-review').showModal();
  }
  function showReviewPage(index){
    if(!review||review.owner!==KEY||review.bookId!==book.id)return;
    review.index=Math.max(0,Math.min(book.chapters.length-1,index));
    checkpointTime();
    const media=mediaForBook(),ch=book.chapters[review.index],art=media?.illustrations[review.index],answer=state.eventAnswers[ch.id],speaker=media?.events[review.index]?.speakerName||person(answer.role).name;
    $('#book-review-content').innerHTML=`<header class="review-header"><div><p>${esc(book.title)}</p><h2 id="book-review-title">내 생각 돌아보기</h2></div><button class="review-close" data-action="close-review" aria-label="돌아보기 닫기">×</button></header><div class="review-body" tabindex="0"><p class="review-context">${ch.id}장 · ${esc(ch.title)}</p>${art?`<img class="review-illustration" src="${esc(art.src)}" width="${art.width}" height="${art.height}" alt="${esc(art.alt)}">`:''}<section class="review-question"><h3>${esc(speaker)}의 물음</h3><p>${esc(answer.question||mediaForBook()?.events[review.index]?.question||'')}</p></section><section class="review-answer"><h3>내가 남긴 생각</h3><p>${esc(answer.text)}</p></section></div><footer class="review-navigation"><button class="secondary" data-action="review-previous" ${review.index===0?'disabled':''}>← 이전</button><span aria-live="polite" aria-atomic="true">${review.index+1} / ${book.chapters.length}</span><button class="primary" data-action="${review.index===book.chapters.length-1?'finish-review':'review-next'}">${review.index===book.chapters.length-1?'마치기':'다음 →'}</button></footer>`;
    const body=document.querySelector('.review-body');if(body)body.scrollTop=0;
  }
  // All books, including future additions, share this bloom; media defines geometry only.
  function illustrationGlow(art){
    const width=art.width,height=art.height,unit=width/100;
    const px=value=>Math.round(value*100)/100;
    let shape,kind='';
    if(art.outlinePath){kind=' figure-halo';shape=`<path d="${esc(art.outlinePath)}"/>`}
    else if(art.faceGlow){
      kind=' face-halo';const [x,y,rx,ry]=art.faceGlow;
      shape=`<ellipse cx="${px(x*width/100)}" cy="${px(y*height/100)}" rx="${px(rx*width/100)}" ry="${px(ry*height/100)}"/>`;
    }else shape=`<polygon points="${art.points.map(([x,y])=>`${px(x*width/100)},${px(y*height/100)}`).join(' ')}"/>`;
    return `<svg class="character-halo${kind}" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-hidden="true" focusable="false"><defs><filter id="shared-event-glow" x="-60%" y="-60%" width="220%" height="220%" color-interpolation-filters="sRGB"><feMorphology in="SourceAlpha" operator="dilate" radius="${px(1.8*unit)}" result="spread"/><feComposite in="spread" in2="SourceAlpha" operator="out" result="edge"/><feGaussianBlur in="edge" stdDeviation="${px(1.7*unit)}" result="near"/><feComponentTransfer in="near" result="near-bright"><feFuncA type="linear" slope="1.5"/></feComponentTransfer><feFlood flood-color="#fffbea" flood-opacity=".85" result="light"/><feComposite in="light" in2="near-bright" operator="in" result="near-glow"/><feGaussianBlur in="edge" stdDeviation="${px(2.8*unit)}" result="far"/><feComponentTransfer in="far" result="far-bright"><feFuncA type="linear" slope=".8"/></feComponentTransfer><feComposite in="light" in2="far-bright" operator="in" result="far-glow"/><feMerge><feMergeNode in="far-glow"/><feMergeNode in="near-glow"/></feMerge></filter></defs><g filter="url(#shared-event-glow)">${shape}</g></svg>`;
  }
  function readerEnding(ch){
    const art=mediaForBook()?.illustrations[ch.id-1];
    if(!art)return `<div class="reader-end"><h3>한 장의 이야기를 읽었어요.</h3><p>마음에 남은 장면과 생각을 기록해 볼까요?</p><button class="primary" data-action="finish">${state.completed.includes(ch.id)?'이 장의 활동 다시 보기':'읽음 표시 · 독서 활동'} →</button></div>`;
    const hitPoints=art.hitPoints||art.points;
    const polygon=hitPoints.map(([x,y])=>`${x}% ${y}%`).join(',');
    const revisit=!!savedAnswer(ch.id);
    const glow=illustrationGlow(art);
    return `<section class="reader-end illustrated-end" aria-label="${ch.id}장 삽화와 독서 활동"><h3>이야기 속 친구를 만나 볼까요?</h3><p id="illustration-hint">빛나는 인물을 눌러 ${revisit?'이 장의 활동을 다시 만나 보세요.':'독서 활동을 시작해 보세요.'}</p><div class="illustration-stage" data-illustration-chapter="${ch.id}"><img class="chapter-illustration" width="${art.width}" height="${art.height}" src="${art.src}" alt="${esc(art.alt)}" loading="lazy" decoding="async"><button type="button" class="character-hotspot" data-action="chapter-event" data-character="${esc(art.character)}" aria-label="${ch.id}장 ${esc(art.character)} — ${revisit?'이 장의 활동 다시 보기':'읽음 표시 및 독서 활동 시작'}" aria-describedby="illustration-hint" style="clip-path:polygon(${polygon})"></button>${glow}</div></section>`;
  }
  function inlineReadingArt(ch,paragraph){
    const illustrations=mediaForBook()?.inlineIllustrations?.[ch.id]||[];
    return illustrations.filter(art=>art.afterParagraph===paragraph).map(art=>`<figure class="reading-inline-art"><img src="${esc(art.src)}" alt="${esc(art.alt)}" width="${art.width}" height="${art.height}" loading="lazy" decoding="async"></figure>`).join('');
  }
  function reader(){const ch=chapter();return `<div class="reader-toolbar"><a href="${href('book')}" class="reader-book-title">← ${esc(book.title)}</a><div class="reader-controls"><button class="icon-button" data-action="chat" aria-label="이 장의 토의방 열기">${icon('chat')}</button><button class="icon-button" data-action="toc" aria-label="목차">${icon('list')}</button><button class="icon-button" data-action="bookmark" aria-label="현재 위치에 책갈피 저장">${icon('bookmark')}</button><button class="icon-button" data-action="settings" aria-label="읽기 설정">${icon('settings')}</button></div></div><article class="reader-paper"><header class="reader-chapter-heading"><div class="chapter-label">CHAPTER ${String(ch.id).padStart(2,'0')} / ${book.chapters.length}</div><h1>${esc(ch.title)}</h1><div class="chapter-info">${esc(book.author)} · 약 ${ch.minutes}분 · 페이지로 읽기</div></header><div class="reader-help"><p class="reader-selection-hint">문구를 꾹 누르고 드래그하면 형광펜과 메모를 남길 수 있어요.</p><p class="reader-gloss-hint">주석을 클릭하면 단어 뜻을 확인할 수 있어요.</p></div><div class="reader-page-window" aria-label="책 본문"><div class="reader-page-flow"><div class="reading-text">${ch.paragraphs.map((text,i)=>`<p id="paragraph-${i}" data-paragraph="${i}"${hasBookmark(i)?' class="bookmarked"':''}>${hasBookmark(i)?bookmarkMarker(i):''}${H.renderParagraph(text,state.highlights,state.chapter,i,G.forParagraph(book,state.chapter,i))}</p>${inlineReadingArt(ch,i)}`).join('')}</div><div class="reader-last-page">${readerEnding(ch)}</div></div></div></article><nav class="reader-pagination" aria-label="독서 페이지 넘기기"><button class="secondary" data-action="previous" ${ch.id===1?'disabled':''}>← 이전 장</button><span class="muted" aria-live="polite">${ch.id}장</span><button class="primary" data-action="next">다음 쪽 →</button></nav>`}
  function canTurnPage(){return route==='reader'&&!$('#dialog').open&&!$('#highlight-dialog').open&&!$('#chapter-event').open&&!$('#book-review').open&&!document.getSelection?.()?.toString().trim()}
  function turnReaderPage(direction){
    if(!canTurnPage())return;
    if(readerPager)readerPager.turn(direction);
    else if(direction<0)chooseChapter(state.chapter-1);else advanceChapter();
  }
  function initializeReaderPages(){
    const viewport=$('.reader-page-window'),flow=$('.reader-page-flow');
    if(!viewport||!window.ReaderPages)return;
    readerPager=new window.ReaderPages.Pager({viewport,flow,canTurn:canTurnPage,layoutCaptions:()=>G.layoutCaptions($('.reading-text')),
      onChange:({page,count,notify})=>{
        const previous=$('.reader-pagination [data-action="previous"]'),next=$('.reader-pagination [data-action="next"]');
        previous.disabled=page===0&&state.chapter===1;previous.textContent=page?'← 이전 쪽':'← 이전 장';
        next.textContent=page<count-1?'다음 쪽 →':state.chapter===book.chapters.length?'내 생각 돌아보기':'다음 장 →';
        $('.reader-pagination .muted').textContent=`${state.chapter}장 · ${page+1} / ${count}쪽`;
        if(notify){capturePosition();save()}
      },onBoundary:direction=>{if(direction<0){if(state.chapter>1)chooseChapter(state.chapter-1,0,true)}else advanceChapter()}});
    readerPager.layout(state.positions[state.chapter]);
  }
  function relayoutReader(){
    if(readerPager&&canTurnPage())readerPager.layout(readerPager.lastAnchor||readerPager.anchor());
    else if(!readerPager)G.layoutCaptions($('.reading-text'));
  }
  function activityPage(){const a=activity(),answer=state.answers[state.chapter],hasOX=a.ox&&typeof a.answer==='boolean';return `<div class="activity-layout">${bookCrumb(`${state.chapter}장 · 독서 활동`)}<span class="eyebrow">READ & REFLECT</span><h1>읽은 다음, 한 번 더 생각하기</h1><p class="subtitle">${esc(book.title)} · ${esc(chapter().title)}</p>${hasOX?`<section class="activity-card"><span class="number">기억을 확인해요</span><h2>${esc(a.ox)}</h2><div class="ox-buttons"><button class="ox-button ${answer===true?'selected':''}" data-action="ox" data-value="true" aria-label="O, 맞아요">O</button><button class="ox-button ${answer===false?'selected':''}" data-action="ox" data-value="false" aria-label="X, 아니에요">X</button></div>${typeof answer==='boolean'?`<div class="feedback" role="status"><b>${answer===a.answer?'맞았어요!':'다시 한번 장면을 살펴볼까요?'}</b><br>${esc(a.explanation)} <button class="text-button" data-action="read">본문 확인 →</button></div>`:''}</section>`:''}<section class="activity-card"><span class="number">나만의 생각</span><h2>${esc(a.question)}</h2><label class="sr-only" for="reflection">나의 생각</label><textarea id="reflection" maxlength="3000" placeholder="나는 이렇게 생각해요. 왜냐하면…">${esc(state.drafts['activity-'+state.chapter]||'')}</textarea><div class="save-line"><span>이 책의 생각 노트에 저장돼요.</span><button class="primary" data-action="save-reflection">생각 저장</button></div></section><section class="activity-card imagine"><span class="badge">상상 활동 · 원작과 구분해요</span><h2>${esc(a.imagine)}</h2><p>책에 나온 사실과 내가 상상한 부분을 나누어 이야기해 보세요.</p><button class="secondary" data-action="imagine">이 장의 토의 시작하기 ↗</button></section><button class="primary" data-action="next">${state.chapter===book.chapters.length?'이 책의 기록 보기':'다음 장 읽기 →'}</button></div>`}
  function messages(){return L.discussionRoom(state,'chapter',state.chapter)}
  function messageText(m){
    if(m.role==='user')return m.content;
    // Display-only cleanup for old replies too; source metadata/history stays intact.
    const id='(?:legacy27-)?'+book.id+'-(?:ch\\d+-\\d+|local-\\d+-\\d+)';
    const references=id+'(?:\\s*[,;·]\\s*'+id+')*';
    const wrapped=new RegExp('[\\(\\[（【]\\s*'+references+'\\s*[\\)\\]）】]','g');
    return m.content.replace(wrapped,'').replace(new RegExp(id,'g'),'')
      .replace(/[ \t]+([,.!?，。！？])/g,'$1').replace(/[ \t]{2,}/g,' ').trim();
  }
  function messageHTML(m){const p=person(m.role);return `<div class="message ${esc(m.role)}">${avatarHTML(m.role)}<div class="message-body"><div class="message-name">${esc(p.name)}</div><div class="bubble">${esc(messageText(m))}</div>${m.label?`<div class="message-label">${esc(m.label)}</div>`:''}${(m.sources||[]).map((s,i)=>`<button class="source-chip" data-action="source" data-id="${esc(s.id)}">▤ ${s.chapter}장 근거 ${i+1}</button>`).join('')}</div></div>`}
  function chatPage(){
    const busy=pending.has(roomKey())||topicPending.has(roomKey());
    return `<div class="chat-layout"><section class="chat-shell" aria-label="${state.chapter}장 토의"><header class="chat-header"><button class="chat-back" data-action="go-back" aria-label="이전 화면으로 돌아가기">←</button><div class="chat-heading"><h2>${esc(book.title)}</h2><p>${state.chapter}장 토의 · ${state.chapter}장까지</p></div><button class="secondary" data-action="members">등장인물 ${members().length}</button></header><div class="discussion-chapter-picker"><span id="discussion-label">토의할 장</span><details id="discussion-chapter" class="chapter-dropdown"><summary aria-label="토의할 장 선택"><span>${state.chapter}장 · ${esc(chapter().title)}</span><span class="chapter-chevron" aria-hidden="true"></span></summary><div class="chapter-options" aria-labelledby="discussion-label">${book.chapters.filter(c=>c.id<=discussionLimit()).map(c=>`<button type="button" data-action="discussion-chapter" data-chapter="${c.id}" ${c.id===state.chapter?'aria-current="true"':''}><span>${c.id}장 · ${esc(c.title)}</span><span class="chapter-check" aria-hidden="true">${c.id===state.chapter?'✓':''}</span></button>`).join('')}</div></details></div><div class="chat-messages" id="chat-messages" role="log" aria-live="polite" aria-label="독서 토의 대화">${messages().length?'':`<div class="chat-welcome"><div class="welcome-star">${icon('chat')}</div><h3>안녕, ${esc(account.nickname)}!</h3><p>책을 읽으며 궁금한 점은 뭐든 물어봐~<br>지금 읽은 장면과 인물의 마음도 함께 이야기해 보자.</p></div>`}${messages().map(messageHTML).join('')}${busy?'<div class="chat-busy" role="status">책의 근거를 찾는 중…</div>':''}</div></section><footer id="chat-composer" class="chat-composer chat-input-area" aria-label="대화 입력"><div class="topic-tools"><button type="button" class="topic-recommend" data-action="recommend-topic" ${busy?'disabled':''}>${topicPending.has(roomKey())?'주제를 생각하는 중…':'토의 주제 추천받기'}</button></div><form id="chat-form" class="chat-form"><label class="sr-only" for="chat-input">책에 대한 질문</label><textarea id="chat-input" rows="1" maxlength="1200" placeholder="생각이나 질문을 들려주세요" ${busy?'disabled':''}>${esc(state.drafts['chat-'+state.chapter]||'')}</textarea><button type="submit" class="send" aria-label="대화 보내기" ${busy?'disabled':''}>↑</button></form></footer></div>`;
  }
  function updateChatViewport(){
    keyboardOpen=!!window.BookbagViewport?.update()?.keyboardVisible;
  }

  let pendingHighlightJump=null;
  function highlightNoteItems(){return Object.values(state.highlights||{}).filter(h=>h&&typeof h.id==='string'&&Number.isInteger(h.chapter)&&!!book.chapters[h.chapter-1]&&typeof h.memo==='string'&&h.memo.trim()&&Array.isArray(h.ranges)&&h.ranges.length&&H.palette[h.color]).map(h=>({highlight:true,id:h.id,chapter:h.chapter,createdAt:h.createdAt||0,updatedAt:h.updatedAt||h.createdAt||0,memo:h.memo,quote:h.quote,color:h.color}))}
  function notesPage(){
    const items=[...state.notes.map(n=>({...n,highlight:false})),...highlightNoteItems()].sort((a,b)=>(b.updatedAt||b.createdAt||0)-(a.updatedAt||a.createdAt||0));
    return `${bookCrumb('이 책의 생각 노트')}<span class="eyebrow">NOTES FOR THIS BOOK</span><h1>${esc(book.title)}의 생각 노트</h1><div class="section-heading"><h2>모아 둔 생각 <span class="count">${items.length}</span></h2><button class="text-button" data-action="export">이 책 기록 내보내기 ↓</button></div><div class="note-form"><h3>지금 떠오른 생각</h3><label for="note-input">${state.chapter}장 · ${esc(chapter().title)}</label><textarea id="note-input" maxlength="3000" placeholder="기억하고 싶은 문장, 질문, 상상…">${esc(state.drafts.note||'')}</textarea><button class="primary" data-action="save-note">노트에 담기 ＋</button></div><div class="notes-list">${items.length?items.map(n=>n.highlight?`<article class="note highlight-note" role="button" tabindex="0" data-action="open-highlight-location" data-id="${esc(n.id)}" aria-label="${n.chapter}장 형광펜 메모의 원문으로 이동" style="--highlight-fill:${H.palette[n.color].fill}"><div class="note-top"><span>${n.chapter}장 · 형광펜 메모</span><span>${esc(new Date(n.updatedAt).toLocaleDateString('ko-KR'))}</span></div><blockquote>${esc(n.quote)}</blockquote><p>${esc(n.memo)}</p><span class="note-jump">메모를 남긴 문구로 이동 ↗</span></article>`:`<article class="note"><div class="note-top"><span>${n.chapter}장 · ${esc(n.kind)}</span><span>${esc(n.date)}</span></div>${n.question?`<h3>${esc(n.question)}</h3>`:''}<p>${esc(n.text)}</p><div class="note-actions"><button data-action="go-chapter" data-chapter="${n.chapter}">해당 장 읽기 ↗</button><button data-action="delete-note" data-id="${esc(n.id)}">삭제</button></div></article>`).join(''):'<div class="empty-state"><span class="big">✎</span><p>이 책의 첫 번째 생각을 남겨 보세요.</p></div>'}</div>`;
  }
  function jumpToHighlight(id){
    if(!requireShelf())return;
    const h=state.highlights?.[id],range=h?.ranges?.[0];
    if(!range||!book.chapters[h.chapter-1]||book.chapters[h.chapter-1].paragraphs[range.paragraph]?.slice(range.start,range.end)!==range.quote){toast('메모를 남긴 문구를 찾을 수 없어요.');return}
    if(h.chapter>unlockedChapter()){inviteIllustration();return}
    pendingHighlightJump={owner:KEY,bookId:book.id,chapter:h.chapter,id};chooseChapter(h.chapter,range.paragraph);
  }
  function revealHighlightJump(){
    const target=pendingHighlightJump;if(!target)return;
    pendingHighlightJump=null;
    if(route!=='reader'||KEY!==target.owner||book?.id!==target.bookId||state.chapter!==target.chapter)return;
    const el=[...document.querySelectorAll('.reader-highlight')].find(mark=>{try{return JSON.parse(mark.dataset.highlightIds||'[]').includes(target.id)}catch{return false}});
    if(!el)return toast('이 문구의 형광펜이 변경됐어요.');
    if(readerPager)readerPager.reveal(el);else el.scrollIntoView({block:'center',behavior:'auto'});el.classList.add('highlight-jump-target');(el.closest('.reader-gloss')||el).focus({preventScroll:true});
    setTimeout(()=>el.classList.remove('highlight-jump-target'),3500);capturePosition();save();toast('메모를 남긴 문구로 이동했어요.');
  }

  function journeyPage(){return `${bookCrumb('이 책의 독서 기록')}<h1>${esc(book.title)}와 함께한 시간</h1><div class="stats"><div class="stat"><b>${state.completed.length} / ${book.chapters.length}</b><span>읽은 장</span></div><div class="stat"><b>${state.notes.length+highlightNoteItems().length}</b><span>모은 생각</span></div><div class="stat"><b>${state.bookmarks.length}</b><span>책갈피</span></div></div><div class="chapter-grid">${book.chapters.map(ch=>`<button class="chapter-dot ${state.completed.includes(ch.id)?'done':''} ${ch.id===state.chapter?'current':''}" data-action="go-chapter" data-chapter="${ch.id}" ${ch.id>discussionLimit()?'disabled aria-disabled="true"':''} aria-label="${ch.id}장${ch.id>discussionLimit()?' · 아직 읽지 않은 장':''}"><span>${state.completed.includes(ch.id)?'✓':ch.id}</span><small>${ch.id}장</small></button>`).join('')}</div><div class="section-heading"><h2>다시 펼치고 싶은 문장</h2></div>${state.bookmarks.length?state.bookmarks.map(b=>`<div class="note"><div class="note-actions"><button data-action="open-bookmark" data-chapter="${b.chapter}" data-paragraph="${b.paragraph}">${b.chapter}장 · ${b.paragraph+1}번째 문단 ↗</button><button data-action="remove-bookmark" data-chapter="${b.chapter}" data-paragraph="${b.paragraph}">삭제</button></div><p>${esc(book.chapters[b.chapter-1]?.paragraphs[b.paragraph]?.slice(0,130)||'장 시작 위치')}</p></div>`).join(''):'<div class="empty-state"><p>읽는 화면에서 책갈피를 눌러 현재 문단을 저장하세요.</p></div>'}`}
  function applyReading(){const r=store.reading,root=document.documentElement;root.style.setProperty('--reading-size',r.font+'px');root.style.setProperty('--reading-bg',r.background);root.style.setProperty('--reading-color',r.color);root.style.setProperty('--reading-spacing',r.spacing+'px');root.style.setProperty('--reading-line',r.lineHeight);root.style.setProperty('--reading-family',r.fontFamily==='sans'?"'Noto Sans KR','Malgun Gothic',sans-serif":"'Noto Serif KR','Batang',serif");G.layoutCaptions($('.reading-text'));}
  function render(){
    timeClock.pulse();
    readerPager?.destroy();readerPager=null;highlightSelection?.clear();
    clearTimeout(scrollTimer);cancelAnimationFrame(restoreFrame);restoring=true;
    if(location.hash==='#quiz')history.replaceState(null,'','#explore');
    const parts=location.hash.slice(1).split('/');
    book=parts[0]==='book'?catalog.find(b=>b.id===decodeURIComponent(parts[1]||'')):null;
    route=book?parts[2]||'book':(['shelf','explore','account','login','signup'].includes(parts[0])?parts[0]:'explore');if(book&&!['book','reader','activity','chat','chapter-chat','notes','journey'].includes(route))route='book';
    if(book&&privateViews.has(route)&&!authReady){
      state=null;document.body.classList.remove('reader-page','chat-page');nav();$('#chat-fab').hidden=true;
      $('#main').innerHTML='<p class="editorial-note" role="status">내 책가방을 확인하는 중…</p>';return;
    }
    if(book&&privateViews.has(route)&&!inShelf()){
      route='book';history.replaceState(null,'',href('book'));toast('먼저 이 책을 내 책가방에 담아 주세요.');
    }
    catalog.forEach(b=>{L.migrateChapterLayout(store,b);window.ReaderTextCorrections?.migrate(store,b)});
    if(book){state=inShelf()?L.progressFor(store,book.id):L.freshProgress();state.positions||={};state.drafts||={};state.highlights||={};if(state.readThrough==null)state.readThrough=Math.max(0,...(state.completed||[]),...Object.keys(state.positions).map(Number).filter(Number.isFinite),state.started?(state.chapter||1):0);if(['chapter-chat','chat'].includes(route)&&parts[3]){const id=Number(parts[3])||1;state.chapter=id>book.chapters.length?book.chapterMapping?.find(m=>m.oldChapter===id)?.chapter||book.chapters.length:id;}state.chapter=Math.max(1,Math.min(book.chapters.length,state.chapter||1));store.activeBook=book.id;if(route==='reader')state.started=true;}else state=null;
    if(book&&inShelf()&&['reader','activity','chat','chapter-chat'].includes(route)){
      if(state.chapter>unlockedChapter()){state.chapter=unlockedChapter();toast('빛나는 삽화 속 친구를 눌러 이야기를 나눠 보세요!')}
      if(route==='reader')state.readThrough=Math.max(state.readThrough||0,state.chapter);
      if(['chat','chapter-chat'].includes(route)){
        if(state.chapter>discussionLimit())state.chapter=discussionLimit();
        route='chapter-chat';const canonical=href('chapter-chat');if(location.hash!==canonical)history.replaceState(null,'',canonical);
      }
    }
    document.body.classList.toggle('reader-page',route==='reader');document.body.classList.toggle('chat-page',['chat','chapter-chat'].includes(route));document.body.classList.toggle('notes-page',route==='notes');document.body.classList.toggle('journey-page',route==='journey');updateChatViewport();document.body.classList.remove('sepia');
    applyReading();nav();updateSyncStatus(syncStatus);$('#main').innerHTML=({shelf,explore,account:accountPage,login:()=>authPage(false),signup:()=>authPage(true),book:bookSpace,reader,activity:activityPage,chat:chatPage,'chapter-chat':chatPage,notes:notesPage,journey:journeyPage}[route])();
    G.layoutCaptions($('.reading-text'));
    $('#chat-fab').innerHTML=icon('chat');$('#chat-fab').hidden=route!=='reader';
    document.title=book?`${book.title} · 책가방`:(route==='explore'?'탐색 · 책가방':'책가방');
    window.scrollTo(0,0);
    restoreFrame=requestAnimationFrame(()=>{if(route==='reader'){initializeReaderPages();if(!readerPager){const p=state.positions[state.chapter];if(p){const el=document.getElementById('paragraph-'+p.paragraph);if(el)window.scrollTo(0,p.top?0:Math.max(0,el.getBoundingClientRect().top+window.scrollY-110+(p.offset||0)))}}}if(['chat','chapter-chat'].includes(route))scrollChat();restoring=false;revealHighlightJump()});
    save();
  }
  function scrollChat(){const el=$('#chat-messages');if(el)el.scrollTop=el.scrollHeight}
  function settings(){const r=store.reading;dialog(`<h2>편안한 읽기 설정</h2><p>모든 책에 공통으로 적용돼요. 읽는 위치는 그대로 유지돼요.</p><div class="reading-preview">한 문장씩, 나만의 속도로.<br>책 속의 새로운 이야기를 만나 보세요.</div><label class="settings-row">글자 크기 <span><input data-setting="font" type="range" min="14" max="32" value="${r.font}" aria-label="글자 크기"><output id="value-font">${r.font}px</output></span></label><label class="settings-row">자간 <span><input data-setting="spacing" type="range" min="-0.5" max="3" step="0.1" value="${r.spacing}" aria-label="자간"><output id="value-spacing">${r.spacing}px</output></span></label><label class="settings-row">줄 간격 <span><input data-setting="lineHeight" type="range" min="1.4" max="2.8" step="0.1" value="${r.lineHeight}" aria-label="줄 간격"><output id="value-lineHeight">${r.lineHeight}</output></span></label><label class="settings-row">글꼴 <select data-setting="fontFamily" aria-label="글꼴"><option value="serif" ${r.fontFamily==='serif'?'selected':''}>명조체</option><option value="sans" ${r.fontFamily==='sans'?'selected':''}>고딕체</option></select></label><div class="color-settings"><label>배경색 <input type="color" data-setting="background" aria-label="배경색" value="${r.background}"></label><label>글자색 <input type="color" data-setting="color" aria-label="글자색" value="${r.color}"></label></div><div class="row theme-options"><button class="secondary" data-action="theme" data-value="light">밝게</button><button class="secondary" data-action="theme" data-value="sepia">세피아</button><button class="secondary" data-action="theme" data-value="dark">어둡게</button><button class="text-button" data-action="reset-settings">기본값 복원</button></div><p id="contrast-hint" role="status"></p>`);updateContrast()}
  function updateContrast(){const lum=hex=>{const rgb=hex.match(/[a-f0-9]{2}/gi).map(v=>parseInt(v,16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);return .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2]};const a=lum(store.reading.background),b=lum(store.reading.color);if($('#contrast-hint'))$('#contrast-hint').textContent=(Math.max(a,b)+.05)/(Math.min(a,b)+.05)<4.5?'글자가 잘 안 보일 수 있어요. 더 대비되는 색을 골라 보세요.':''}
  function keepAnchor(change){capturePosition();const p=state?.positions[state.chapter];change();applyReading();save();if(route==='reader'&&p){if(readerPager)readerPager.layout(p);else{const el=document.getElementById('paragraph-'+p.paragraph);if(el)window.scrollTo(0,p.top?0:Math.max(0,el.getBoundingClientRect().top+window.scrollY-110+(p.offset||0)))}}}
  function showMembers(){dialog(`<h2>${esc(book.title)}의 대화 친구</h2><p>이 책에 등장한 인물을 골라 주세요. 독서 도우미가 항상 함께해요.</p>${Object.entries(book.personas).filter(([,p])=>p.intro<=Math.min(roomLimit(),discussionLimit())).map(([id,p])=>`<label class="persona-option">${avatarHTML(id,'span')}<span>${esc(p.name)}<small>${esc(p.desc)}</small></span><input type="checkbox" name="persona" value="${id}" ${members().includes(id)?'checked':''}></label>`).join('')}<button class="primary" data-action="apply-members" style="width:100%;margin-top:20px">선택 완료</button>`,'discussion')}
  function demoReply(b,q,ch,ids){const sources=L.localSearch(b,q,ch),s=sources[0];return {replies:[...ids.map(role=>({role,content:s?`나는 ${b.personas[role].name}의 관점에서 이 장면을 생각해 보고 싶어. ${s.chapter}장에서 “${s.text.slice(0,110)}${s.text.length>110?'…':''}”라는 대목을 찾았어. 이 장면에 어떤 마음이 담겼을까?`:'이 책의 읽은 부분에서 근거를 찾지 못했어. 인물이나 장면을 조금 더 알려 줄래?',sources:s?[s]:[],label:'체험 응답 · 검색 근거 + 예시 의견'})),{role:'guide',content:'너는 어떤 생각에 가까워? 이 책의 한 장면을 골라 까닭도 들려줘.',sources:[],label:'체험 진행자'}]}}
  async function sendChat(text){
    if(!requireShelf())return;
    const q=text.trim(),key=roomKey();if(!q||pending.has(key)||topicPending.has(key))return;
    const current=book,progress=state,ch=state.chapter,limit=roomLimit(),scope=roomScope(),ids=members(),ownerStore=store,ownerKey=KEY,ownerSync=accountSync;
    if(!ids.length)return toast('등장인물를 선택해 주세요.');
    const conversation=L.discussionRoom(progress,scope,ch),history=conversation.slice(-16).map(m=>({role:m.role,content:m.content}));
    delete progress.drafts['chat-'+ch];conversation.push({id:crypto.randomUUID(),createdAt:Date.now(),role:'user',content:q});pending.add(key);save();render();
    try{let result;if(api){const res=await fetch((window.STARBOOK_CONFIG.apiBase||'')+'/api/chat',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({book_id:current.id,scope,question:q,chapter:ch,personas:ids,history}),signal:AbortSignal.timeout(210000)});if(!res.ok){const error=await res.json();throw Error(typeof error.detail==='string'?error.detail:'서버 연결을 확인한 뒤 다시 시도해 주세요.');}result=await res.json();if(KEY!==ownerKey||ownerSync!==accountSync)return;result.replies=result.replies.map(r=>({...r,sources:result.sources.filter(s=>r.source_ids.includes(s.id)).slice(0,2)}))}else result=demoReply(current,q,limit,ids);conversation.push(...result.replies.map((r,i)=>({...r,id:crypto.randomUUID(),createdAt:Date.now()+i/100})))}
    catch(error){if(KEY!==ownerKey||ownerSync!==accountSync)return;conversation.push({id:crypto.randomUUID(),createdAt:Date.now(),role:'guide',content:'응답을 가져오지 못했어요. '+error.message,label:'연결 오류',sources:[]})}
    finally{pending.delete(key);if(KEY===ownerKey&&ownerSync===accountSync)ownerSync?.change(ownerStore);if(['chat','chapter-chat'].includes(route)&&KEY===ownerKey&&book?.id===current.id&&roomKey()===key)render()}
  }
  async function recommendTopic(){
    if(!requireShelf())return;const key=roomKey();if(topicPending.has(key)||pending.has(key))return;
    const current=book,progress=state,ch=state.chapter,ownerKey=KEY,conversation=messages();
    topicPending.add(key);render();
    try{
      if(!await accountSync.flush())throw Error('계정에 기록을 저장한 뒤 다시 눌러 주세요.');
      const result=await A.request('/api/topics',{timeout:45000,method:'POST',body:JSON.stringify({book_id:current.id,chapter:ch,recent:conversation.filter(m=>m.kind==='topic').slice(-3).map(m=>m.content)})});
      if(KEY!==ownerKey)return;
      conversation.push({id:crypto.randomUUID(),createdAt:Date.now(),role:'guide',kind:'topic',label:result.mode==='demo'?'체험 주제 추천':'토의 주제 추천',content:result.topic,sources:[]});
      save();
    }catch(e){if(KEY===ownerKey)toast(e.message)}
    finally{topicPending.delete(key);if(KEY===ownerKey&&book?.id===current.id&&state===progress&&roomKey()===key)render()}
  }
  function addNote(text,kind,question=''){if(!requireShelf())return false;if(!text.trim())return toast('생각을 한 문장 적어 주세요.');state.notes.push({id:crypto.randomUUID(),createdAt:Date.now(),chapter:state.chapter,text:text.trim(),kind,question,date:new Date().toLocaleDateString('ko-KR')});save();toast('이 책의 생각 노트에 저장했어요.');return true}
  function sourceDialog(id){activeSource=[...Object.values(state.chats).flat(),...(state.bookChat||[])].flatMap(m=>m.sources||[]).find(s=>s.id===id&&(!s.book_id||s.book_id===book.id));if(!activeSource)return;dialog(`<span class="eyebrow">${esc(book.title)} · 책 근거</span><h2>${activeSource.chapter}장 · ${esc(activeSource.title)}</h2><p style="white-space:pre-wrap;color:var(--ink)">${esc(activeSource.text)}</p><button class="primary" data-action="open-source">본문에서 읽기 →</button>`,'discussion')}
  function openGlossary(target){
    if(route!=='reader'||!book||!state||!inShelf())return;
    if(!document.getSelection?.()?.isCollapsed&&document.getSelection?.()?.toString().trim())return;
    const paragraph=Number(target.dataset.glossParagraph),start=Number(target.dataset.glossStart);
    const word=G.forParagraph(book,state.chapter,paragraph).find(g=>g.id===target.dataset.glossId&&g.start===start);
    if(!word)return;
    highlightSelection?.clear();glossaryReturn=target;
    dialog(`<section class="glossary-definition"><span class="eyebrow">단어 뜻</span><h2>${esc(word.term)}</h2><p class="glossary-meaning">${esc(word.meaning)}</p><h3>책에서 이렇게 쓰였어요</h3><blockquote>${esc(chapter().paragraphs[paragraph])}</blockquote><button type="button" class="primary" data-action="close-dialog">계속 읽기</button></section>`,'glossary');
  }
  const actions={
    'open-gloss':openGlossary,
    'open-highlight-location':b=>jumpToHighlight(b.dataset.id),
    'open-highlight':b=>{if(!document.getSelection?.()?.isCollapsed&&document.getSelection?.()?.toString().trim())return;let ids=[b.dataset.id];try{ids=JSON.parse(b.dataset.highlightIds||'[]')}catch{}openHighlight(b.dataset.id,ids)},
    'choose-highlight':b=>openHighlight(b.dataset.id,highlightContext?.ids||[]),
    'highlight-color':b=>chooseHighlightColor(b.dataset.color),
    'cancel-highlight':cancelHighlight,
    'edit-highlight':()=>{if(!highlightStillCurrent())return;highlightContext.mode='edit';highlightContext.draft=JSON.parse(JSON.stringify(highlightRecord(highlightContext.id)));showHighlight()},
    'delete-highlight':()=>{if(!highlightStillCurrent())return;highlightContext.mode='delete';showHighlight()},
    'confirm-delete-highlight':deleteHighlight,
    'recommend-topic':recommendTopic,
    'sort-direction':button=>{const view=button.dataset.view;setSort(view,{direction:sortPreference(view).direction==='asc'?'desc':'asc'})},
    'toggle-explore-filters':b=>{exploreFiltersOpen=!exploreFiltersOpen;$('#explore-filter-panel').hidden=!exploreFiltersOpen;b.setAttribute('aria-expanded',String(exploreFiltersOpen))},
    'reset-explore':()=>{exploreQuery=exploreGrade=exploreLength=exploreTag='';render()},
    'discussion-chapter':b=>{const next=Number(b.dataset.chapter);if(!Number.isInteger(next)||next<1||next>discussionLimit()){toast('먼저 책을 읽고 이야기를 나눠 보세요.');return}state.chapter=next;save();navigate('chapter-chat')},
    read:()=>{state.started=true;navigate('reader')},chat:()=>navigate('chapter-chat'),'add-shelf':addShelf,'remove-shelf':askRemoveShelf,'confirm-remove-shelf':removeShelf,logout:async()=>{authVersion++;try{capturePosition();save();await accountSync?.flush();accountSync?.stop();await A.logout();await useAccount(null,[]);navigate('explore');toast('로그아웃했어요.')}catch(e){toast(e.message)}},filter:b=>{filter=b.dataset.value;render()},settings,
    toc:()=>dialog(`<h2>${esc(book.title)} · 목차</h2><div class="toc">${book.chapters.map(c=>`<button data-action="toc-chapter" data-chapter="${c.id}" class="${c.id===state.chapter?'current':''}"><span>${String(c.id).padStart(2,'0')} &nbsp; ${esc(c.title)}</span><small>${state.completed.includes(c.id)?'✓':c.minutes+'분'}</small></button>`).join('')}</div>`),
    'toc-chapter':b=>{closeDialog();chooseChapter(b.dataset.chapter)},previous:()=>turnReaderPage(-1),next:()=>turnReaderPage(1),'confirm-selection':()=>highlightSelection?.confirm(),
    finish:()=>{markChapterRead();navigate('activity')},
    'review-previous':()=>showReviewPage(review.index-1),'review-next':()=>showReviewPage(review.index+1),'close-review':closeReview,
    'finish-review':()=>{if(!review||review.owner!==KEY||review.bookId!==book.id||review.index!==book.chapters.length-1)return;closeReview();navigate('book')},
    'chapter-event':openChapterEvent,'close-chapter-event':closeChapterEvent,'chapter-event-next':nextFromChapterEvent,
    bookmark:()=>{capturePosition();const paragraph=state.positions[state.chapter]?.paragraph||0;if(!state.bookmarks.some(b=>b.chapter===state.chapter&&b.paragraph===paragraph))state.bookmarks.push({chapter:state.chapter,paragraph});save();refreshParagraphMarkers();toast('현재 문단에 책갈피를 꽂았어요.')},
    'open-bookmark':b=>chooseChapter(b.dataset.chapter,Number(b.dataset.paragraph)),
    'remove-bookmark':b=>{const previous=state.bookmarks;state.bookmarks=state.bookmarks.filter(x=>!(x.chapter===Number(b.dataset.chapter)&&x.paragraph===Number(b.dataset.paragraph)));if(!save()){state.bookmarks=previous;return}if(route==='reader')refreshParagraphMarkers();else render();toast('책갈피를 지웠어요.')},
    'go-chapter':b=>{if(route==='journey'&&Number(b.dataset.chapter)>discussionLimit())return toast('현재 읽는 장까지만 열 수 있어요.');chooseChapter(b.dataset.chapter)},
    ox:b=>{state.answers[state.chapter]=b.dataset.value==='true';save();const y=window.scrollY;render();window.scrollTo(0,y)},
    'save-reflection':()=>{if(addNote($('#reflection').value,'독서 활동',activity().question)){delete state.drafts['activity-'+state.chapter];save();$('#reflection').value=''}},
    'save-note':()=>{if(addNote($('#note-input').value,'자유 노트')){delete state.drafts.note;save();render()}},
    'delete-note':b=>dialog(`<h2>이 노트를 삭제할까요?</h2><p>삭제한 노트는 되돌릴 수 없어요.</p><div class="row"><button class="secondary" data-action="close-dialog">취소</button><button class="primary" data-action="confirm-delete" data-id="${esc(b.dataset.id)}">삭제</button></div>`),
    'confirm-delete':b=>{state.notes=state.notes.filter(n=>n.id!==b.dataset.id);save();closeDialog();render()},
    imagine:()=>{const prompt=activity().imagine;navigate('chapter-chat');setTimeout(()=>{if($('#chat-input'))$('#chat-input').value=prompt},40)},members:showMembers,
    'apply-members':()=>{const ids=[...document.querySelectorAll('input[name="persona"]:checked')].map(i=>i.value);if(!ids.length||ids.length>4)return toast('등장인물를 1~4명 골라 주세요.');if(roomScope()==='book')state.bookMembers=ids;else state.members=ids;save();closeDialog();render()},
    source:b=>sourceDialog(b.dataset.id),
    'open-source':()=>{const s=activeSource;let paragraph=s.paragraph;if(paragraph===undefined){let offset=0;paragraph=0;for(const [i,p] of book.chapters[s.chapter-1].paragraphs.entries()){if(offset+p.length>s.start){paragraph=i;break}offset+=p.length+1}}closeDialog();chooseChapter(s.chapter,paragraph)},
    theme:b=>{const themes={light:['#ffffff','#202b40'],sepia:['#f5ecd9','#453d30'],dark:['#1d2433','#e9edf5']};keepAnchor(()=>{[store.reading.background,store.reading.color]=themes[b.dataset.value]});document.querySelector('[data-setting="background"]').value=store.reading.background;document.querySelector('[data-setting="color"]').value=store.reading.color;updateContrast()},
    'reset-settings':()=>{keepAnchor(()=>store.reading={...L.READING});closeDialog();settings()},'close-dialog':closeDialog,
    export:()=>{const blob=new Blob([JSON.stringify({bookId:book.id,title:book.title,exportedAt:new Date().toISOString(),progress:state},null,2)],{type:'application/json'});const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`책가방-${book.title}-독서기록.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)},
    about:()=>dialog(`<h2>내 책가방, 책가방</h2><p>여러 책을 읽고 책마다 대화, 생각 노트, 책갈피를 모으는 독서 공간입니다. 책가방에서 책을 고르면 그 책의 독서 공간이 열려요.</p><p>독서 기록은 계정에 저장되어 같은 계정의 앱과 웹에서 이어져요. 연결이 끊기면 임시 보관한 뒤 재연결 시 저장해요. 책에 관한 질문과 최근 대화는 답변을 위해 서비스에 전달돼요. 사용자 테스트 중에는 질문과 AI 답변의 원문을 별도로 저장해 서비스를 개선하는 데 사용할 수 있어요. 이름·학교·연락처는 적지 않아도 돼요.</p>`),
    'go-back':()=>goBack()
  };
  const publicActions=new Set(['toggle-explore-filters','reset-explore','add-shelf','logout','filter','settings','theme','reset-settings','close-dialog','about','account']);
  document.addEventListener('click',e=>{const picker=$('#discussion-chapter');if(picker?.open&&!e.target.closest('#discussion-chapter'))picker.open=false;const b=e.target.closest('[data-action="open-gloss"]')||e.target.closest('[data-action]');if(b&&!b.disabled){if(book&&!publicActions.has(b.dataset.action)&&!requireShelf())return;actions[b.dataset.action]?.(b)}else if(e.target.closest('a[href^="#"]')){capturePosition();save()}});
  document.addEventListener('submit',e=>{if(e.target.id==='highlight-form'){e.preventDefault();saveHighlight();return}if(e.target.id==='chapter-event-form'){e.preventDefault();saveChapterEventAnswer();return}if(e.target.id==='auth-form'){e.preventDefault();submitAuth(e.target);return}if(e.target.id==='chat-form'){e.preventDefault();sendChat($('#chat-input').value)}});
  document.addEventListener('keydown',e=>{if((e.key==='Enter'||e.key===' ')&&e.target.matches?.('.reader-highlight,.highlight-note,.reader-gloss')){e.preventDefault();e.target.click();return}if(e.key==='Escape'&&$('#discussion-chapter')?.open){$('#discussion-chapter').open=false;$('#discussion-chapter summary')?.focus();e.preventDefault();return}if(e.target.id==='chat-input'&&e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();sendChat(e.target.value)}});
  function inputChange(e){const target=e.target,key=target.dataset.setting;if(target.id==='chapter-event-answer'&&chapterEvent&&chapterEvent.ownerKey===KEY&&chapterEvent.progress===state){state.drafts['event-'+chapterEvent.chapter]=target.value;save();updateChapterEventNext(target.value);return}if(target.dataset.sort){setSort(target.dataset.sort,{by:target.value});return}if(key){keepAnchor(()=>store.reading[key]=['font','spacing','lineHeight'].includes(key)?Number(target.value):target.value);const out=$('#value-'+key);if(out)out.textContent=target.value+(key==='lineHeight'?'':'px');updateContrast()}if(target.id==='explore-search'){exploreQuery=target.value;updateExploreResults()}if(['explore-grade','explore-length','explore-tag'].includes(target.id)){if(target.id==='explore-grade')exploreGrade=target.value;if(target.id==='explore-length')exploreLength=target.value;if(target.id==='explore-tag')exploreTag=target.value;updateExploreResults()}if(target.id==='book-search'){query=target.value;$('#book-results').innerHTML=bookCards()}if(target.id==='chat-input'){state.drafts['chat-'+state.chapter]=target.value;save()}if(target.id==='reflection'){state.drafts['activity-'+state.chapter]=target.value;save()}if(target.id==='note-input'){state.drafts.note=target.value;save()}}
  document.addEventListener('input',inputChange);document.addEventListener('change',e=>{if(e.target.tagName==='SELECT')inputChange(e)});
  window.addEventListener('scroll',()=>{if(!restoring&&route==='reader'){clearTimeout(scrollTimer);scrollTimer=setTimeout(()=>{capturePosition();save()},150)}},{passive:true});
  window.addEventListener('pagehide',()=>{capturePosition();save();accountSync?.flush()});
  window.addEventListener('hashchange',()=>{
    if($('#dialog').open)closeDialog();
    closeChapterEvent();closeReview();closeHighlight();
    if(trailBack){trailBack=false;routeTrail.pop()}else if(routeTrail.at(-1)!==location.hash){
      const existing=routeTrail.lastIndexOf(location.hash);
      if(existing>=0)routeTrail=routeTrail.slice(0,existing+1);else routeTrail.push(location.hash);
    }
    render();
  });
  $('#highlight-dialog').addEventListener('cancel',e=>{e.preventDefault();cancelHighlight()});
  $('#highlight-dialog').addEventListener('close',()=>{if(!$('#highlight-dialog').open){highlightContext=null;highlightSelection.clear();refreshHighlightedParagraphs()}});
  $('#highlight-dialog').addEventListener('click',e=>{if(e.target===$('#highlight-dialog')){const r=e.target.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)cancelHighlight()}});
  $('#dialog').addEventListener('click',e=>{if(e.target===$('#dialog')){const r=e.target.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)closeDialog()}});
  $('#chapter-event').addEventListener('close',()=>{if(!$('#chapter-event').open){document.body.classList.remove('chapter-event-open');chapterEvent=null}});
  $('#chapter-event').addEventListener('click',e=>{if(e.target===$('#chapter-event')){const r=e.target.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)closeChapterEvent()}});
  $('#book-review').addEventListener('close',()=>{document.body.classList.remove('review-open');review=null});
  let connecting=false;
  async function connect(){
    if(connecting||(location.protocol==='file:'&&!window.STARBOOK_CONFIG.apiBase))return;
    connecting=true;
    try{
      const base=window.STARBOOK_CONFIG.apiBase||'';
      const res=await fetch(base+'/api/health',{signal:AbortSignal.timeout(4000)});
      if(!res.ok)return;
      const result=await res.json();if(result.orchestration!=='LangGraph'||result.catalog_version!==2)return;
      const response=await fetch(base+'/api/catalog',{cache:'no-store',signal:AbortSignal.timeout(8000)});
      if(!response.ok)return;
      const next=normalizeCatalog((await response.json()).books);
      const changed=JSON.stringify(catalog)!==JSON.stringify(next);
      capturePosition();save();catalog=next;api=result;
      // Refresh the shelf without interrupting a reader's draft or active discussion.
      const version=authVersion;const user=await A.refresh();const ids=user?await A.shelf():null;if(version!==authVersion)return;const accountChanged=account?.id!==user?.id;if(accountChanged)await useAccount(user,ids||[]);else if(user){account=user;const shelfChanged=JSON.stringify(store.shelf)!==JSON.stringify(ids);store.shelf=ids;save();if(shelfChanged)render();await accountSync?.refresh()}if(accountChanged||changed)render();
    }catch{}finally{connecting=false}
  }
  window.addEventListener('focus',connect);
  window.setInterval?.(()=>{if(account&&!document.hidden)accountSync?.refresh()},20000);
  window.addEventListener('online',()=>{accountSync?.refresh();connect()});
  window.addEventListener('storage',e=>{if(account&&e.key==='chaekdam.sync.'+account.id)accountSync?.refresh()});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)connect()});
  $('.avatar').setAttribute('aria-label','내 계정');$('.avatar').dataset.action='account';actions.account=()=>navigate('account');
  function goBack(){
    if($('#discussion-chapter')?.open){$('#discussion-chapter').open=false;return true}
    if((window.BookbagViewport?.state?.keyboardVisible||keyboardOpen)&&document.activeElement?.matches('textarea,input')){document.activeElement.blur();return true}
    if($('#highlight-dialog').open){cancelHighlight();return true}
    if($('#book-review').open){closeReview();return true}
    if($('#chapter-event').open){closeChapterEvent();return true}
    if($('#dialog').open){closeDialog();return true}
    if(routeTrail.length>1){trailBack=true;capturePosition();save();history.back();return true}
    if(book){navigate('shelf');return true}
    if(route!=='shelf'&&route!=='explore'){navigate('shelf');return true}
    return false;
  }
  window.bookbagHandleBack=goBack;
  window.addEventListener('resize',relayoutReader);
  document.fonts?.ready?.then(relayoutReader);
  document.fonts?.addEventListener?.('loadingdone',relayoutReader);
  for(const id of ['dialog','highlight-dialog','chapter-event','book-review'])$('#'+id).addEventListener('close',()=>requestAnimationFrame(relayoutReader));
  $('#highlight-selection-action')?.addEventListener('pointerdown',e=>e.preventDefault());
  installReadingTime();
  render();connect().finally(()=>{authReady=true;render()});
})();
