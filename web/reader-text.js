/* Exact, reviewed V29 -> V30 paragraph edits. No fuzzy matching of user quotes. */
(function(root,factory){const api=factory(typeof module==='object'&&module.exports?require('./prince-corrections.json'):root.PRINCE_CORRECTIONS);if(typeof module==='object'&&module.exports)module.exports=api;else root.ReaderTextCorrections=api})(typeof window==='undefined'?globalThis:window,data=>{
  'use strict';
  function boundary(position,side,edits){
    let delta=0;
    for(const [a,b,c,d] of edits){
      if(position<a)return position+delta;
      if(a===b&&position===a)return side==='start'?d:c;
      if(position>=b){delta=d-b;continue}
      return side==='start'?c:d;
    }
    return position+delta;
  }
  function migrateRange(range,text,entry,preferOriginal=false){
    if(!range||typeof text!=='string'||!Number.isInteger(range.start)||!Number.isInteger(range.end)||range.start<0||range.end<=range.start)return null;
    const exactOld=entry&&entry.after===text&&entry.before.slice(range.start,range.end)===range.quote;
    if(text.slice(range.start,range.end)===range.quote&&(!preferOriginal||!exactOld))return range;
    if(!entry||entry.after!==text||entry.before.slice(range.start,range.end)!==range.quote)return null;
    const whole=range.start===0&&range.end===entry.before.length;
    const start=whole?0:boundary(range.start,'start',entry.edits),end=whole?text.length:boundary(range.end,'end',entry.edits);
    if(start<0||end>text.length||start>=end||!text.slice(start,end).trim())return null;
    return {...range,start,end,quote:text.slice(start,end)};
  }
  function migrate(store,book){
    if(book?.id!=='little-prince')return false;
    const records=store.books?.[book.id]?.highlights;if(!records)return false;
    let changed=false;
    for(const record of Object.values(records)){
      if(!record||record.textRevision===30||!Array.isArray(record.ranges))continue;
      const paragraphs=book.chapters[record.chapter-1]?.paragraphs;if(!paragraphs)continue;
      const ranges=record.ranges.map(r=>migrateRange(r,paragraphs[r.paragraph],data[record.chapter+':'+r.paragraph],true));
      if(ranges.some(r=>!r)||ranges.every((r,i)=>r===record.ranges[i]))continue;
      record.ranges=ranges;record.quote=ranges.map(r=>r.quote).join('\n');record.textRevision=30;changed=true;
    }
    return changed;
  }
  return {boundary,migrateRange,migrate};
});
