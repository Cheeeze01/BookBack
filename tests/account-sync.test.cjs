const {test}=require('node:test');
const assert=require('node:assert/strict');
const S=require('../web/account-sync.js');
const L=require('../web/library.js');
const clone=v=>JSON.parse(JSON.stringify(v));
function storage(){const map=new Map();return {getItem:k=>map.get(k)||null,setItem:(k,v)=>map.set(k,v)}}
function server(){
 const docs=new Map();let offline=false,gate=null;
 return {docs,set offline(v){offline=v},set gate(v){gate=v},async request(path,opts={}){
  if(offline)throw Error('offline');if(gate&&opts.method==='POST'&&!path.endsWith('/import')){const wait=gate;gate=null;await wait;}
  const body=JSON.parse(opts.body||'{}'),owner=body.owner_id||new URL('http://test'+path).searchParams.get('owner_id');
  const data=docs.get(owner)||{revision:0,entries:{},deleted:{}};
  if(opts.method==='POST'){
   if(path.endsWith('/import')){let changed=false;for(const [k,v] of Object.entries(body.entries)){if(!(k in data.entries)&&!(k in data.deleted)){data.entries[k]=clone(v);changed=true}}if(changed)data.revision++;}
   else {if(body.revision!==data.revision){const e=Error('conflict');e.status=409;e.data=clone(data);throw e}if(body.changes.length)data.revision++;for(const c of body.changes){if(c.op==='delete'){delete data.entries[c.key];data.deleted[c.key]=data.revision}else{data.entries[c.key]=clone(c.value);delete data.deleted[c.key]}}}
   docs.set(owner,data);
  }return clone(data);
 }};
}
async function device(t,remote,{owner='reader',view={...L.migrate(null),shelf:['bremen-musicians']},cache=storage()}={}){
 const states=[];const client=new S.Client({owner,storage:cache,request:(...a)=>remote.request(...a),onApply:data=>S.reconcile(view,{...L.migrate(null),...data,shelf:view.shelf}),onStatus:s=>states.push(s),delay:60000,retryDelay:60000});
 t.after(()=>client.stop());await client.open(view);return {client,view,cache,states};
}
function progress(view){return L.progressFor(view,'bremen-musicians')}

test('record codec preserves notes, bookmarks, chapter conversations, drafts and settings',()=>{
 const view=L.migrate(null),p=progress(view);p.notes=[{id:'one',text:'메모',createdAt:4},{id:'two',text:'다른 메모',createdAt:5}];p.bookmarks=[{chapter:1,paragraph:2}];p.completed=[1,2];p.chats={1:[{id:'q',role:'user',content:'왜?',createdAt:2},{id:'a',role:'guide',content:'함께 생각해 보자',createdAt:3}]};p.drafts={note:'미완성'};view.reading.font=23;view.shelf=['private-shelf'];
 const decoded=S.decode(S.encode(view));assert.deepEqual(decoded.books,view.books);assert.deepEqual(decoded.reading,view.reading);assert(!('shelf' in decoded));assert.deepEqual(S.encode(decoded),S.encode(view));
});

test('a new device retrieves the account record rather than its own blank defaults',async t=>{
 const remote=server(),a=await device(t,remote);progress(a.view).notes.push({id:'a',text:'계정 노트'});a.view.reading.font=27;a.client.change(a.view);assert(await a.client.flush());
 const b=await device(t,remote);assert.equal(progress(b.view).notes[0].text,'계정 노트');assert.equal(b.view.reading.font,27);assert.equal(b.states.at(-1),'saved');
});

test('concurrent notes and bookmark additions merge without replacing another device changes',async t=>{
 const remote=server(),a=await device(t,remote),b=await device(t,remote);progress(a.view).notes.push({id:'a',text:'A'});progress(b.view).notes.push({id:'b',text:'B'});progress(b.view).bookmarks.push({chapter:1,paragraph:2});a.client.change(a.view);b.client.change(b.view);
 assert.deepEqual(await Promise.all([a.client.flush(),b.client.flush()]),[true,true]);await a.client.refresh();await b.client.refresh();
 for(const d of [a,b]){assert.deepEqual(progress(d.view).notes.map(n=>n.id).sort(),['a','b']);assert.equal(progress(d.view).bookmarks.length,1)}
});

test('deletions survive a stale device changing unrelated settings and an old V18 import',async t=>{
 const remote=server(),a=await device(t,remote);progress(a.view).notes.push({id:'gone',text:'삭제할 노트'});progress(a.view).bookmarks.push({chapter:1,paragraph:1});a.client.change(a.view);await a.client.flush();
 const legacy=clone(a.view),b=await device(t,remote);progress(a.view).notes=[];progress(a.view).bookmarks=[];a.client.change(a.view);await a.client.flush();
 b.view.reading.font=25;b.client.change(b.view);await b.client.flush();const old=await device(t,remote,{view:legacy});
 assert.equal(progress(old.view).notes.length,0);assert.equal(progress(old.view).bookmarks.length,0);assert.equal(old.view.reading.font,25);
});

test('offline edits persist across a reload and reconnect under the same account',async t=>{
 const remote=server(),a=await device(t,remote);remote.offline=true;progress(a.view).notes.push({id:'offline',text:'오프라인 메모'});a.client.change(a.view);assert.equal(await a.client.flush(),false);assert.equal(a.states.at(-1),'offline');a.client.stop();
 const b=await device(t,remote,{cache:a.cache});assert.equal(progress(b.view).notes[0].id,'offline');remote.offline=false;assert(await b.client.refresh());const c=await device(t,remote);assert.equal(progress(c.view).notes[0].text,'오프라인 메모');
});

test('an initial offline migration stays additive after a restart',async t=>{
 const remote=server(),a=await device(t,remote);a.view.reading.font=29;a.client.change(a.view);await a.client.flush();
 remote.offline=true;const legacy=L.migrate(null);legacy.reading.font=16;progress(legacy).notes.push({id:'old',text:'옛 기록'});const b=await device(t,remote,{view:legacy});b.client.change(b.view);await b.client.flush();b.client.stop();
 remote.offline=false;const c=await device(t,remote,{cache:b.cache});assert.equal(c.view.reading.font,29);assert.equal(progress(c.view).notes[0].id,'old');
});

test('edits made while a request is running are uploaded after its acknowledgement',async t=>{
 const remote=server(),a=await device(t,remote);let release;remote.gate=new Promise(resolve=>release=resolve);progress(a.view).notes.push({id:'first',text:'먼저'});a.client.change(a.view);const running=a.client.flush();await new Promise(r=>setImmediate(r));progress(a.view).notes.push({id:'later',text:'전송 중 추가'});a.client.change(a.view);release();assert(await running);
 const b=await device(t,remote);assert.deepEqual(progress(b.view).notes.map(n=>n.id).sort(),['first','later']);
});

test('separate account owners never share progress or queued edits',async t=>{
 const remote=server(),a=await device(t,remote,{owner:'alice'});progress(a.view).notes.push({id:'private',text:'Alice만'});a.client.change(a.view);await a.client.flush();const b=await device(t,remote,{owner:'bob'});assert.equal(progress(b.view).notes.length,0);
});

test('chat ordering and repeated message text preserve distinct message IDs',async t=>{
 const remote=server(),a=await device(t,remote);progress(a.view).chats[1]=[{id:'z',content:'안녕',role:'user',createdAt:1},{id:'a',content:'안녕',role:'user',createdAt:2}];a.client.change(a.view);await a.client.flush();const b=await device(t,remote);assert.deepEqual(progress(b.view).chats[1].map(m=>m.id),['z','a']);
});

test('record reconciliation keeps progress, conversation and note-array references alive',()=>{
 const view=L.migrate(null),p=progress(view),notes=p.notes;p.chats[1]=[];const messages=p.chats[1];const updated=clone(view);updated.books['bremen-musicians'].notes.push({id:'x'});updated.books['bremen-musicians'].chats[1].push({id:'message'});S.reconcile(view,updated);assert.strictEqual(progress(view),p);assert.strictEqual(p.notes,notes);assert.strictEqual(p.chats[1],messages);assert.equal(messages[0].id,'message');
});

test('stopping an account prevents a late response from applying to the next screen',async t=>{
 const remote=server(),a=await device(t,remote);let release;remote.gate=new Promise(r=>release=r);progress(a.view).notes.push({id:'late'});a.client.change(a.view);const running=a.client.flush();await new Promise(r=>setImmediate(r));a.client.stop();release();assert.equal(await running,false);
});
