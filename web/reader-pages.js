/* Keep one original DOM/text range while CSS columns divide a chapter into pages. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.ReaderPages=api})(typeof window==='undefined'?globalThis:window,()=>{
  'use strict';
  function swipeDirection({dx,dy,elapsed,selected=false,multi=false}){
    return !selected&&!multi&&elapsed>=0&&elapsed<450&&Math.abs(dx)>=55&&Math.abs(dx)>Math.abs(dy)*1.8?(dx<0?1:-1):0;
  }
  class Pager{
    constructor({viewport,flow,onChange=()=>{},onBoundary=()=>{},canTurn=()=>true,layoutCaptions=()=>{}}){
      Object.assign(this,{viewport,flow,onChange,onBoundary,canTurn,layoutCaptions});
      this.doc=viewport.ownerDocument;this.win=this.doc.defaultView;this.page=0;this.count=1;this.gap=32;this.destroyed=false;this.listeners=[];
      const listen=(el,type,fn,options)=>{el.addEventListener(type,fn,options);this.listeners.push(()=>el.removeEventListener(type,fn,options))};
      const selected=()=>!!this.doc.getSelection()?.toString().trim();
      listen(viewport,'pointerdown',e=>{
        if(e.pointerType==='mouse'||e.target.closest('button,a,input,textarea,select')||!this.canTurn())return;
        if(this.gesture){this.gesture.multi=true;return}
        this.gesture={id:e.pointerId,x:e.clientX,y:e.clientY,time:Date.now(),selected:selected(),multi:false};
      },{passive:true});
      listen(this.doc,'selectionchange',()=>{if(this.gesture&&selected())this.gesture.selected=true});
      listen(viewport,'pointercancel',()=>{this.gesture=null},{passive:true});
      listen(flow,'focusin',e=>{if(e.target.closest?.('.reader-gloss,.reader-highlight,.bookmark-marker'))this.reveal(e.target)});
      listen(viewport,'pointerup',e=>{
        const g=this.gesture;if(!g||g.id!==e.pointerId)return;this.gesture=null;
        const direction=swipeDirection({dx:e.clientX-g.x,dy:e.clientY-g.y,elapsed:Date.now()-g.time,selected:g.selected||selected(),multi:g.multi});
        if(direction&&this.canTurn())this.turn(direction);
      },{passive:true});
      listen(this.doc,'keydown',e=>{
        if(!['ArrowLeft','ArrowRight'].includes(e.key)||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||e.target.closest?.('input,textarea,select,button,[contenteditable]')||selected()||!this.canTurn())return;
        e.preventDefault();this.turn(e.key==='ArrowRight'?1:-1);
      });
      this.observer=this.win.ResizeObserver?new this.win.ResizeObserver(()=>this.relayout()):null;this.observer?.observe(viewport);
    }
    rectPage(rect){return Math.max(0,Math.floor((rect.left-this.flow.getBoundingClientRect().left+1)/this.stride))}
    point(p,offset=0){
      const walker=this.doc.createTreeWalker(p,4);let node,total=0;
      while(node=walker.nextNode()){
        const length=node.textContent.length;if(!length)continue;
        if(offset<total+length){const range=this.doc.createRange(),at=Math.max(0,offset-total);range.setStart(node,at);range.setEnd(node,Math.min(length,at+1));return this.rectPage(range.getBoundingClientRect())}total+=length;
      }
      const rect=p.getClientRects()[0];return rect?this.rectPage(rect):0;
    }
    anchor(){
      const paragraphs=[...this.flow.querySelectorAll('p[data-paragraph]')];
      if(this.page===this.count-1)return {paragraph:Number(paragraphs.at(-1)?.dataset.paragraph)||0,textOffset:0,end:true,paginationVersion:34};
      for(const p of paragraphs){
        const length=p.textContent.length;if(!length||this.point(p,length-1)<this.page)continue;
        let low=0,high=length-1;
        while(low<high){const mid=Math.floor((low+high)/2);if(this.point(p,mid)<this.page)low=mid+1;else high=mid}
        return {paragraph:Number(p.dataset.paragraph),textOffset:low,top:this.page===0,paginationVersion:34};
      }
      return {paragraph:0,textOffset:0,top:true,paginationVersion:34};
    }
    layout(anchor){
      if(this.destroyed)return;
      const width=this.viewport.clientWidth,height=this.viewport.clientHeight;if(width<1||height<1)return;
      this.stride=width+this.gap;this.width=width;this.height=height;
      this.flow.style.width=width+'px';this.flow.style.height=height+'px';this.flow.style.columnWidth=width+'px';this.flow.style.columnGap=this.gap+'px';
      this.viewport.style.setProperty('--reader-page-height',height+'px');
      // Native lazy-loading can overlook off-screen CSS columns. A chapter only
      // contains a few images; prepare them before its pages are turned.
      for(const img of this.flow.querySelectorAll('img'))img.loading='eager';
      for(const stage of this.flow.querySelectorAll('.illustration-stage')){
        const img=stage.querySelector('img');const ratio=Number(img?.getAttribute('width'))/Number(img?.getAttribute('height'))||1.5;
        stage.style.width=Math.max(40,Math.min(width-40,(height-125)*ratio))+'px';
      }
      this.layoutCaptions();this.count=Math.max(1,Math.ceil((this.flow.scrollWidth+this.gap-1)/this.stride));
      const p=anchor&&this.flow.querySelector('p[data-paragraph="'+Number(anchor.paragraph)+'"]');
      const target=anchor?.end?this.count-1:p?this.point(p,anchor.paginationVersion===34?anchor.textOffset||0:0):this.page;
      this.go(target,false);
      this.lastAnchor=anchor?{...anchor,textOffset:anchor.paginationVersion===34?anchor.textOffset||0:0,paginationVersion:34}:this.anchor();
    }
    relayout(){
      if(this.destroyed||!this.canTurn()||this.width===this.viewport.clientWidth&&this.height===this.viewport.clientHeight)return;
      this.layout(this.lastAnchor||this.anchor());
    }
    go(page,notify=true){
      this.page=Math.max(0,Math.min(this.count-1,Math.floor(page)||0));
      // A transform prevents native selection handles / keyboard focus from
      // scrolling half way into another column behind the page controls.
      this.flow.style.transform=`translateX(${-this.page*this.stride}px)`;this.viewport.scrollLeft=0;
      this.lastAnchor=this.anchor();this.onChange({page:this.page,count:this.count,notify});
    }
    turn(direction){const next=this.page+direction;if(next<0||next>=this.count)this.onBoundary(direction);else this.go(next)}
    reveal(node){
      const rect=node.getClientRects()[0];if(!rect)return;
      this.go(this.rectPage(rect));
      const p=node.closest('p[data-paragraph]');
      if(p){const prefix=this.doc.createRange();prefix.selectNodeContents(p);prefix.setEndBefore(node);this.lastAnchor={paragraph:Number(p.dataset.paragraph),textOffset:prefix.toString().length,paginationVersion:34}}
    }
    destroy(){this.destroyed=true;this.observer?.disconnect();for(const remove of this.listeners)remove();this.listeners=[];this.gesture=null}
  }
  return {Pager,swipeDirection};
});
