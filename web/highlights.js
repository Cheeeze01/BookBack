/* Quotes use UTF-16 offsets into the original paragraphs, never saved HTML. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.ReaderHighlights=api})(typeof window==='undefined'?globalThis:window,()=>{
  'use strict';
  const palette={yellow:{name:'노랑',fill:'#fff0a3'},pink:{name:'분홍',fill:'#ffcddd'},green:{name:'초록',fill:'#d0efb7'},blue:{name:'파랑',fill:'#c5e4ff'},purple:{name:'보라',fill:'#e0d0fa'}};
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function normalizeRanges(input,paragraphs){
    if(!Array.isArray(input)||!input.length||input.length>100)throw Error('강조할 문구를 다시 선택해 주세요.');
    const result=[];
    for(const r of input){
      const text=paragraphs[r.paragraph];
      if(typeof text!=='string'||!Number.isInteger(r.start)||!Number.isInteger(r.end)||r.start<0||r.end>text.length||r.start>=r.end)throw Error('선택한 문구의 위치를 확인할 수 없어요. 다시 선택해 주세요.');
      let {start,end}=r;
      if(start>0&&/[\uDC00-\uDFFF]/.test(text[start])&&/[\uD800-\uDBFF]/.test(text[start-1]))start--;
      if(end<text.length&&/[\uD800-\uDBFF]/.test(text[end-1])&&/[\uDC00-\uDFFF]/.test(text[end]))end++;
      const quote=text.slice(start,end);if(quote.trim())result.push({paragraph:r.paragraph,start,end,quote});
    }
    result.sort((a,b)=>a.paragraph-b.paragraph||a.start-b.start);
    if(!result.length||result.reduce((n,r)=>n+r.quote.length,0)>12000)throw Error('문구는 공백을 제외해 선택하고, 한 번에 12,000자까지 강조해 주세요.');
    for(let i=1;i<result.length;i++)if(result[i].paragraph===result[i-1].paragraph&&result[i].start<result[i-1].end)throw Error('선택한 문구의 범위를 다시 확인해 주세요.');
    return result;
  }
  function segments(text,records,chapter,paragraph){
    const ranges=[];
    for(const h of Object.values(records||{})){
      if(!h||h.chapter!==chapter||!palette[h.color]||typeof h.id!=='string'||!Array.isArray(h.ranges))continue;
      for(const r of h.ranges)if(r.paragraph===paragraph&&Number.isInteger(r.start)&&Number.isInteger(r.end)&&r.start>=0&&r.end<=text.length&&r.start<r.end&&text.slice(r.start,r.end)===r.quote)ranges.push({...r,record:h});
    }
    const points=[...new Set([0,text.length,...ranges.flatMap(r=>[r.start,r.end])])].sort((a,b)=>a-b);
    return points.slice(0,-1).map((start,i)=>({text:text.slice(start,points[i+1]),records:ranges.filter(r=>r.start<=start&&r.end>=points[i+1]).map(r=>r.record).sort((a,b)=>(b.updatedAt||b.createdAt||0)-(a.updatedAt||a.createdAt||0)||a.id.localeCompare(b.id))}));
  }
  function renderParagraph(text,records,chapter,paragraph,annotations=[]){
    let cursor=0;
    const pieces=segments(text,records,chapter,paragraph).map(s=>{const start=cursor;cursor+=s.text.length;return {...s,start,end:cursor}});
    const renderSlice=(start,end,inGloss=false)=>pieces.filter(s=>s.start<end&&s.end>start).map(s=>{
      const value=esc(text.slice(Math.max(start,s.start),Math.min(end,s.end)));
      if(!s.records.length)return value;
      // A vocabulary word owns its click. Keep its mark/IDs for color and exact-note jumps,
      // but give the surrounding word the only interactive role in this part of the quote.
      return `<mark class="reader-highlight${s.records.length>1?' highlight-overlap':''}"${inGloss?'':' role="button" tabindex="0" data-action="open-highlight"'} data-id="${esc(s.records[0].id)}" data-highlight-ids="${esc(JSON.stringify(s.records.map(h=>h.id)))}" data-highlight-color="${s.records[0].color}"${inGloss?'':` aria-label="${esc('형광펜 메모 보기')}"`} style="--highlight-fill:${palette[s.records[0].color].fill}">${value}</mark>`;
    }).join('');
    const valid=(Array.isArray(annotations)?annotations:[]).filter(g=>g&&Number.isInteger(g.start)&&Number.isInteger(g.end)&&g.start>=0&&g.end<=text.length&&g.start<g.end&&text.slice(g.start,g.end)===g.word&&typeof g.id==='string'&&typeof g.short==='string').sort((a,b)=>a.start-b.start||b.end-a.end);
    let position=0,result='';
    for(const g of valid){
      if(g.start<position)continue;
      result+=renderSlice(position,g.start);
      result+=`<span class="reader-gloss" role="button" tabindex="0" aria-haspopup="dialog" aria-label="${esc(g.word+'. '+g.short+'. 자세한 뜻 보기')}" data-action="open-gloss" data-gloss-id="${esc(g.id)}" data-gloss-paragraph="${paragraph}" data-gloss-start="${g.start}" data-meaning="${esc(g.short)}"><strong>${renderSlice(g.start,g.end,true)}</strong></span>`;
      position=g.end;
    }
    return result+renderSlice(position,text.length);
  }
  function captureSelection(doc,root,paragraphs){
    const selection=doc.getSelection?.();
    if(!selection||selection.isCollapsed||selection.rangeCount!==1||!root)return null;
    const range=selection.getRangeAt(0);
    if(!root.contains(range.startContainer)||!root.contains(range.endContainer))return null;
    const ranges=[];
    for(const p of root.querySelectorAll('p[data-paragraph]')){
      if(!range.intersectsNode(p))continue;
      const part=doc.createRange();part.selectNodeContents(p);
      if(p.contains(range.startContainer))part.setStart(range.startContainer,range.startOffset);
      if(p.contains(range.endContainer))part.setEnd(range.endContainer,range.endOffset);
      const offset=(node,n)=>{const prefix=doc.createRange();prefix.selectNodeContents(p);prefix.setEnd(node,n);return prefix.toString().length};
      const start=offset(part.startContainer,part.startOffset),end=offset(part.endContainer,part.endOffset);
      if(end>start)ranges.push({paragraph:Number(p.dataset.paragraph),start,end});
    }
    return normalizeRanges(ranges,paragraphs);
  }
  function installSelection({document:doc,window:win,readContext,onSelect,onPending=()=>{}}){
    let pointer=false,touch=false,nativeTouch=false,keyboard=false,timer=0,ignoreUntil=0,released=false,cancelled=false,ignoreMouseUntil=0;
    const clear=()=>{clearTimeout(timer);timer=0};
    function pending(){
      const context=readContext();
      try{onPending(context?captureSelection(doc,context.root,context.paragraphs):null,context)}catch{onPending(null,context)}
    }
    function finish(explicit=false){
      clear();if(Date.now()<ignoreUntil||pointer||touch||nativeTouch||keyboard||(!released&&!explicit))return;
      const context=readContext();if(!context)return;
      released=false;
      try{const ranges=captureSelection(doc,context.root,context.paragraphs);if(ranges){onPending(null,context);onSelect(ranges,context)}}catch(e){context.onError?.(e.message)}
    }
    const schedule=delay=>{clear();timer=setTimeout(finish,delay)};
    // Android/iOS can cancel DOM touch events when native selection takes over.
    // A cancellation or a quiet selectionchange never proves the finger was lifted.
    doc.addEventListener('selectionchange',()=>{if(released&&!pointer&&!touch&&!nativeTouch&&!keyboard)schedule(180);else if(cancelled)pending()},true);
    doc.addEventListener('pointerdown',e=>{pointer=true;released=false;clear();if(e.pointerType==='touch')ignoreMouseUntil=Date.now()+1500;else if(Date.now()>=ignoreMouseUntil)cancelled=false},true);
    doc.addEventListener('pointerup',e=>{pointer=false;if(e.pointerType!=='touch'&&(Date.now()<ignoreMouseUntil||cancelled))return;released=true;cancelled=false;schedule(180)},true);
    doc.addEventListener('pointercancel',()=>{pointer=false;released=false;cancelled=true;clear();pending()},true);
    doc.addEventListener('touchstart',()=>{touch=true;released=false;ignoreMouseUntil=Date.now()+1500;clear()},{capture:true,passive:true});
    doc.addEventListener('touchend',e=>{touch=!!e.touches?.length;if(touch)return;pointer=false;released=true;cancelled=false;schedule(220)},{capture:true,passive:true});
    doc.addEventListener('touchcancel',()=>{touch=false;pointer=false;released=false;cancelled=true;clear();pending()},{capture:true,passive:true});
    doc.addEventListener('mouseup',()=>{if(Date.now()<ignoreMouseUntil||cancelled)return;pointer=false;released=true;schedule(180)},true);
    doc.addEventListener('keydown',e=>{if(e.key==='Shift'){keyboard=true;clear()}},true);
    doc.addEventListener('keyup',e=>{if(e.key==='Shift'){keyboard=false;released=true;schedule(180)}},true);
    win.addEventListener('bookbag:text-touch',e=>{nativeTouch=!!e.detail?.active;if(nativeTouch){released=false;clear()}else{pointer=touch=false;released=true;cancelled=false;schedule(220)}});
    win.addEventListener('blur',()=>{pointer=touch=nativeTouch=keyboard=released=false;clear()});
    return {finish,confirm:()=>finish(true),get active(){return pointer||touch||nativeTouch||keyboard||!!doc.getSelection?.()?.toString().trim()},clear(){ignoreUntil=Date.now()+400;released=cancelled=false;clear();onPending(null);doc.getSelection?.()?.removeAllRanges()}};
  }
  return {palette,normalizeRanges,segments,renderParagraph,captureSelection,installSelection};
});
