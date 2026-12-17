/* Foreground, idle-aware durations; independent session IDs merge across devices. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.ReadingTime=api})(typeof window==='undefined'?globalThis:window,()=>{
  'use strict';
  const safe=v=>typeof v==='number'&&Number.isFinite(v)&&v>0?Math.min(v,Number.MAX_SAFE_INTEGER/100):0;
  class Tracker{
    constructor({now,getContext,credit,idleMs=120000,maxGapMs=5000}){Object.assign(this,{now,getContext,credit,idleMs,maxGapMs});this.last=this.lastInput=now();this.context=null;}
    pulse(){
      const now=this.now(),elapsed=now-this.last,until=Math.min(now,this.lastInput+this.idleMs);
      if(this.context&&elapsed>=0&&elapsed<=this.maxGapMs){const ms=Math.max(0,until-this.last);if(ms)this.credit(this.context,this.context.kind,ms)}
      this.last=now;this.context=this.getContext();
    }
    interact(){this.pulse();this.lastInput=this.now();this.context=this.getContext()}
  }
  class Ledger{
    constructor(id,wall=Date.now){this.id=id;this.wall=wall;this.records=new Map()}
    add(context,kind,ms){
      if(!['reading','activity'].includes(kind)||!safe(ms))return;
      const key=context.owner+'|'+context.bookId;
      let own=this.records.get(key);if(!own){own={owner:context.owner,bookId:context.bookId,readingMs:0,activityMs:0,updatedAt:0};this.records.set(key,own)}
      own[kind+'Ms']+=ms;own.updatedAt=this.wall();this.restore(context.owner,context.store);
    }
    restore(owner,store){
      for(const own of this.records.values()){
        const progress=store.books?.[own.bookId];if(own.owner!==owner||!progress)continue;
        progress.timeSessions||={};const prior=progress.timeSessions[this.id]||{};
        own.readingMs=Math.max(own.readingMs,safe(prior.readingMs));own.activityMs=Math.max(own.activityMs,safe(prior.activityMs));
        progress.timeSessions[this.id]={readingMs:own.readingMs,activityMs:own.activityMs,updatedAt:Math.max(own.updatedAt,safe(prior.updatedAt))};
      }
    }
  }
  function summarize(sessions){
    let readingMs=0,activityMs=0;
    for(const s of Object.values(sessions||{})){readingMs+=safe(s?.readingMs);activityMs+=safe(s?.activityMs)}
    const readingSeconds=Math.floor(readingMs/1000),activitySeconds=Math.floor(activityMs/1000),totalSeconds=readingSeconds+activitySeconds;
    return {readingSeconds,activitySeconds,totalSeconds,readingShare:totalSeconds?readingSeconds/totalSeconds*100:0,activityShare:totalSeconds?activitySeconds/totalSeconds*100:0,extraPercent:readingSeconds?Math.round(activitySeconds/readingSeconds*100):null};
  }
  const format=seconds=>`${Math.floor(Math.max(0,Number(seconds)||0)/60)}분 ${Math.floor(Math.max(0,Number(seconds)||0)%60)}초`;
  return {Tracker,Ledger,summarize,format};
});
