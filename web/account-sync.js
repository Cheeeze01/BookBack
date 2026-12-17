/* Account records with an offline cache, field deltas and optimistic concurrency. */
(function(root,factory){const lib=factory();if(typeof module==='object'&&module.exports)module.exports=lib;else root.AccountSync=lib})(typeof window==='undefined'?globalThis:window,()=>{
  'use strict';
  const clone=v=>JSON.parse(JSON.stringify(v));
  const key=path=>JSON.stringify(path);
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const safe=p=>!['__proto__','prototype','constructor'].includes(p);
  const collection=p=>p[0]==='books'&&(p.length===3&&['notes','bookmarks','completed','bookChat'].includes(p[2])||p.length===4&&p[2]==='chats');
  function hash(text){let h=2166136261;for(let i=0;i<text.length;i++)h=Math.imul(h^text.charCodeAt(i),16777619);return (h>>>0).toString(36)}
  function encode(store){
    const entries={};
    function visit(value,path){
      if(collection(path)&&Array.isArray(value)){
        entries[key(path)]={$collection:true};
        value.forEach((item,index)=>{
          const id=path[2]==='bookmarks'?`${item.chapter}:${item.paragraph}`:path[2]==='completed'?String(item):item.id||`legacy-${index}-${hash(JSON.stringify(item))}`;
          const normalized=item&&typeof item==='object'&&!['bookmarks','completed'].includes(path[2])?{...item,id,createdAt:item.createdAt??index}:item;
          entries[key([...path,id])]={item:clone(normalized),order:normalized?.createdAt??index};
        });return;
      }
      if(value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length){
        for(const [part,v] of Object.entries(value))if(safe(part))visit(v,[...path,part]);
      }else entries[key(path)]=clone(value);
    }
    for(const name of ['version','activeBook','reading','books','listSort','imported'])if(store[name]!==undefined)visit(store[name],[name]);
    return entries;
  }
  function decode(entries){
    const store={},arrays=[];
    for(const [k,value] of Object.entries(entries).sort((a,b)=>JSON.parse(a[0]).length-JSON.parse(b[0]).length)){
      const path=JSON.parse(k);if(!path.length||path.some(p=>!safe(p)))continue;
      let target=store;for(const part of path.slice(0,-1)){if(!target[part]||typeof target[part]!=='object')target[part]={};target=target[part]}
      const last=path.at(-1);
      if(collection(path)){target[last]={};arrays.push(path)}else target[last]=clone(value);
    }
    for(const path of arrays){let target=store;for(const part of path.slice(0,-1))target=target[part];const name=path.at(-1);target[name]=Object.entries(target[name]).sort((a,b)=>a[1].order-b[1].order||a[0].localeCompare(b[0])).map(([,v])=>v.item)}
    return store;
  }
  function diff(before,after){
    const changes=[];
    for(const k of new Set([...Object.keys(before),...Object.keys(after)])){
      if(!(k in after))changes.push({key:k,op:'delete'});
      else if(!(k in before)||!same(before[k],after[k]))changes.push({key:k,op:'set',value:after[k]});
    }return changes;
  }
  function rebase(remote,changes,oldBase={}){
    const next=clone(remote.entries);
    for(const change of changes){
      // A stale edit cannot resurrect an item deleted by another device.
      if(change.op==='set'&&change.key in oldBase&&change.key in remote.deleted)continue;
      if(change.op==='delete')delete next[change.key];else next[change.key]=clone(change.value);
    }return next;
  }
  // Preserve references held by the reader, question dialog and an in-flight chat.
  function reconcile(target,source){
    for(const k of Object.keys(target))if(!(k in source))delete target[k];
    for(const [k,v] of Object.entries(source)){
      if(!safe(k))continue;
      if(Array.isArray(v)&&Array.isArray(target[k]))target[k].splice(0,target[k].length,...clone(v));
      else if(v&&typeof v==='object'&&!Array.isArray(v)&&target[k]&&typeof target[k]==='object'&&!Array.isArray(target[k]))reconcile(target[k],v);
      else target[k]=clone(v);
    }return target;
  }
  class Client{
    constructor({owner,request,storage,onApply=()=>{},onStatus=()=>{},delay=500,retryDelay=5000}){
      Object.assign(this,{owner,request,storage,onApply,onStatus,delay,retryDelay});
      this.cacheKey='chaekdam.sync.'+owner;this.recordKey='chaekdam.user.'+owner;
      this.base={};this.local={};this.revision=0;this.stopped=false;this.initialized=false;this.running=null;this.timer=null;
    }
    status(value,message=''){if(!this.stopped)this.onStatus(value,message)}
    persist(){
      // One acknowledged snapshot plus compact pending changes avoids three full cache copies.
      this.storage.setItem(this.cacheKey,JSON.stringify({base:this.base,changes:diff(this.base,this.local),revision:this.revision,initialized:this.hasBase===true}));
      this.storage.setItem(this.recordKey,JSON.stringify({version:2,shelf:this.shelf||[]}));
    }
    async open(store){
      this.local=encode(store);this.shelf=store.shelf||[];
      try{const meta=JSON.parse(this.storage.getItem(this.cacheKey)||'null');if(meta){this.base=meta.base;this.local=meta.local||rebase({entries:this.base,deleted:{}},meta.changes||[]);this.revision=meta.revision;this.hasBase=meta.initialized===true;this.onApply(decode(this.local))}}catch{}
      try{await this.initialize();await this.flush();return decode(this.local)}catch{try{this.persist()}catch{}this.status('offline');this.schedule(this.retryDelay);return clone(store)}
    }
    async initialize(){
      const remote=await this.request('/api/me/progress?owner_id='+encodeURIComponent(this.owner));
      if(this.stopped)return;
      // A restored/reset server must not turn an otherwise valid cache into sparse records.
      if(this.hasBase&&remote.revision<this.revision)this.hasBase=false;
      if(!this.hasBase){
        // Server merges only missing legacy entries and retains deletion tombstones.
        const importedLocal=clone(this.local);
        const imported=await this.request('/api/me/progress/import',{method:'POST',body:JSON.stringify({owner_id:this.owner,entries:importedLocal})});
        if(this.stopped)return;
        const during=diff(importedLocal,this.local);
        this.base=imported.entries;this.local=rebase(imported,during);this.revision=imported.revision;
      }else{this.local=rebase(remote,diff(this.base,this.local),this.base);this.base=remote.entries;this.revision=remote.revision}
      this.initialized=this.hasBase=true;this.persist();this.onApply(decode(this.local));
    }
    change(store){
      if(this.stopped)return true;
      const next=encode(store),shelf=store.shelf||[];
      if(same(next,this.local)&&same(this.shelf,shelf))return true;
      const before=this.local;this.local=next;this.shelf=clone(shelf);
      try{this.persist()}catch{this.local=before;this.status('error','임시 저장 공간이 부족해요. 계정 저장이 끝난 기록을 확인한 뒤 이 기기의 저장 공간을 정리해 주세요.');return false}
      this.status('saving');this.schedule(this.delay);return true;
    }
    schedule(delay){if(this.stopped)return;clearTimeout(this.timer);this.timer=setTimeout(()=>{this.timer=null;this.flush()},delay)}
    async flush(){
      if(this.stopped)return false;
      if(this.running)return this.running;
      clearTimeout(this.timer);this.timer=null;
      this.running=this.run().finally(()=>{this.running=null});return this.running;
    }
    async run(){
      try{
        if(!this.initialized){this.initialLocal=clone(this.local);await this.initialize()}
        for(let tries=0;tries<6&&!this.stopped;tries++){
          const changes=diff(this.base,this.local);
          if(!changes.length){this.persist();this.status('saved');return true}
          this.status('saving');const sent=clone(this.local),oldBase=this.base;
          let remote;
          try{remote=await this.request('/api/me/progress',{method:'POST',body:JSON.stringify({owner_id:this.owner,revision:this.revision,changes})})}
          catch(e){if(e.status!==409||!e.data?.entries)throw e;if(this.stopped)return false;remote=e.data;this.local=rebase(remote,diff(oldBase,this.local),oldBase);this.base=remote.entries;this.revision=remote.revision;this.persist();this.onApply(decode(this.local));continue}
          if(this.stopped)return false;
          this.local=rebase(remote,diff(sent,this.local),sent);this.base=remote.entries;this.revision=remote.revision;this.persist();this.onApply(decode(this.local));
        }
        if(!this.stopped)this.schedule(this.retryDelay);return false;
      }catch(e){if(!this.stopped){const permanent=[401,403,413,422].includes(e.status);this.status(e.status===401||e.status===403?'signed-out':permanent?'error':'offline',e.message);if(!permanent)this.schedule(this.retryDelay)}return false}
    }
    async refresh(){
      if(!await this.flush()||this.stopped)return false;
      try{const remote=await this.request('/api/me/progress?owner_id='+encodeURIComponent(this.owner));if(this.stopped)return false;this.local=rebase(remote,diff(this.base,this.local),this.base);this.base=remote.entries;this.revision=remote.revision;this.persist();this.onApply(decode(this.local));if(diff(this.base,this.local).length)this.schedule(this.delay);return true}catch{this.status('offline');return false}
    }
    stop(){this.stopped=true;clearTimeout(this.timer)}
  }
  return {Client,encode,decode,diff,rebase,reconcile};
});
