const {test}=require('node:test');
const assert=require('node:assert/strict');
const {Tracker,Ledger,summarize,format}=require('../web/reading-time.js');
const S=require('../web/account-sync.js');
const L=require('../web/library.js');
function fixture(){let now=0,kind='reading';const credits={reading:0,activity:0};const tracker=new Tracker({now:()=>now,getContext:()=>kind?{kind}:null,credit:(_,k,ms)=>credits[k]+=ms});tracker.pulse();return {tracker,credits,advance(ms){now+=ms;tracker.pulse()},mode(k){tracker.pulse();kind=k;tracker.pulse()},interact(){tracker.interact()}}}

test('reading and writing use exclusive modes and repeated checkpoints never double count',()=>{
 const f=fixture();f.advance(2500);f.mode('activity');f.advance(1750);f.mode(null);f.advance(3000);f.tracker.pulse();assert.deepEqual(f.credits,{reading:2500,activity:1750});
});
test('background and review time are excluded and a returning interaction resumes measurement',()=>{
 const f=fixture();f.advance(2000);f.mode(null);for(let i=0;i<300;i++)f.advance(1000);f.mode('reading');f.interact();f.advance(1000);assert.equal(f.credits.reading,3000);
});
test('two minutes without user input pause the clock until another interaction',()=>{
 const f=fixture();for(let i=0;i<130;i++)f.advance(1000);assert.equal(f.credits.reading,120000);f.interact();f.advance(1000);assert.equal(f.credits.reading,121000);
});
test('sleep or a suspended timer does not add an arbitrary wall-clock gap',()=>{
 const f=fixture();f.advance(2000);f.advance(600000);assert.equal(f.credits.reading,2000);f.interact();f.advance(1500);assert.equal(f.credits.reading,3500);
});
test('session records from devices and books sum without crossing account boundaries',()=>{
 const a=L.migrate(null),b=L.migrate(null);L.progressFor(a,'book-one');L.progressFor(a,'book-two');L.progressFor(b,'book-one');
 const ledger=new Ledger('device-a',()=>1);ledger.add({owner:'alice',bookId:'book-one',store:a},'reading',60000);ledger.add({owner:'alice',bookId:'book-one',store:a},'activity',30000);ledger.add({owner:'alice',bookId:'book-two',store:a},'reading',8000);ledger.restore('bob',b);assert.deepEqual(b.books['book-one'].timeSessions,{});
 a.books['book-one'].timeSessions['device-b']={readingMs:20000,activityMs:10000};const s=summarize(a.books['book-one'].timeSessions);assert.equal(s.readingSeconds,80);assert.equal(s.activitySeconds,40);assert.equal(s.totalSeconds,120);assert.equal(s.extraPercent,50);
});
test('an older server acknowledgement cannot erase this runtime unsent clock credit',()=>{
 const store=L.migrate(null);L.progressFor(store,'one');const ledger=new Ledger('runtime',()=>10);const c={owner:'alice',bookId:'one',store};ledger.add(c,'reading',5000);store.books.one.timeSessions.runtime={readingMs:2000,activityMs:0};ledger.restore('alice',store);assert.equal(store.books.one.timeSessions.runtime.readingMs,5000);ledger.add(c,'activity',2000);assert.deepEqual(summarize(store.books.one.timeSessions).totalSeconds,7);
});
test('minute and second labels add exactly and percentage uses reading time as baseline',()=>{
 const s=summarize({one:{readingMs:61999,activityMs:31999}});assert.equal(format(s.readingSeconds),'1분 1초');assert.equal(format(s.activitySeconds),'0분 31초');assert.equal(format(s.totalSeconds),'1분 32초');assert.equal(s.totalSeconds,s.readingSeconds+s.activitySeconds);assert.equal(s.extraPercent,51);assert(Math.abs(s.readingShare+s.activityShare-100)<1e-8);
});
test('old books without measurements and a zero reading baseline do not show invented percentages',()=>{
 const empty=summarize();assert.equal(empty.totalSeconds,0);assert.equal(empty.extraPercent,null);const writing=summarize({one:{readingMs:0,activityMs:15000}});assert.equal(writing.extraPercent,null);assert.equal(writing.activityShare,100);assert.equal(summarize({bad:{readingMs:-8,activityMs:Infinity},bad2:{readingMs:'8000',activityMs:NaN}}).totalSeconds,0);
});
test('independent session increments survive the existing account map codec and rebase',()=>{
 const store=L.migrate(null);L.progressFor(store,'one').timeSessions={a:{readingMs:3000,activityMs:0}};const before=S.encode(store),other=JSON.parse(JSON.stringify(store));other.books.one.timeSessions.b={readingMs:2000,activityMs:1000};store.books.one.timeSessions.a.readingMs=6000;const merged=S.decode(S.rebase({entries:S.encode(other),deleted:{}},S.diff(before,S.encode(store)),before));assert.equal(summarize(merged.books.one.timeSessions).totalSeconds,9);
});
