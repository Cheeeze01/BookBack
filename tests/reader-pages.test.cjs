const test=require('node:test'),assert=require('node:assert/strict');
const {swipeDirection}=require('../web/reader-pages.js');
const H=require('../web/highlights.js');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function selectionFixture(){
 const docHandlers={},winHandlers={},node={textContent:'선택한 문구입니다.'},p={dataset:{paragraph:'0'},contains:x=>x===node};
 const range={startContainer:node,endContainer:node,startOffset:0,endOffset:5,intersectsNode:()=>true};
 const selection={isCollapsed:false,rangeCount:1,getRangeAt:()=>range,toString:()=>node.textContent.slice(0,5),removeAllRanges(){this.isCollapsed=true}};
 const doc={addEventListener:(type,fn)=>(docHandlers[type]??=[]).push(fn),getSelection:()=>selection,createRange:()=>({startContainer:node,endContainer:node,startOffset:0,endOffset:node.textContent.length,selectNodeContents(){this.startOffset=0;this.endOffset=node.textContent.length},setStart(n,at){this.startContainer=n;this.startOffset=at},setEnd(n,at){this.endContainer=n;this.endOffset=at},toString(){return node.textContent.slice(this.startOffset,this.endOffset)}})};
 const win={addEventListener:(type,fn)=>(winHandlers[type]??=[]).push(fn)};
 let opened=0,pending=0;
 const api=H.installSelection({document:doc,window:win,readContext:()=>({root:{contains:()=>true,querySelectorAll:()=>[p]},paragraphs:[node.textContent]}),onSelect:()=>opened++,onPending:ranges=>{if(ranges)pending++}});
 return {api,fire:(type,event={})=>{for(const fn of docHandlers[type]||[])fn(event)},get opened(){return opened},get pending(){return pending}};
}
test('horizontal quick swipes turn one page; vertical, long-press, selection and multi-touch never turn',()=>{
 assert.equal(swipeDirection({dx:-80,dy:10,elapsed:150}),1);
 assert.equal(swipeDirection({dx:80,dy:10,elapsed:150}),-1);
 for(const args of [{dx:30,dy:0,elapsed:200},{dx:70,dy:65,elapsed:200},{dx:90,dy:0,elapsed:450},{dx:90,dy:0,elapsed:100,selected:true},{dx:90,dy:0,elapsed:100,multi:true}])assert.equal(swipeDirection(args),0);
});
test('holding a finger and changing the selection never opens the modal before a positive release',async()=>{
 const f=selectionFixture();f.fire('pointerdown',{pointerType:'touch'});f.fire('touchstart');f.fire('selectionchange');await wait(850);assert.equal(f.opened,0);
 f.fire('pointerup',{pointerType:'touch'});f.fire('touchend',{touches:[]});await wait(260);assert.equal(f.opened,1);
});
test('native selection cancellation and synthetic mouse events never imply a finger release',async()=>{
 const f=selectionFixture();f.fire('pointerdown',{pointerType:'touch'});f.fire('touchstart');f.fire('pointercancel');f.fire('touchcancel');f.fire('selectionchange');f.fire('mouseup');await wait(850);
 assert.equal(f.opened,0);assert(f.pending>0);f.api.confirm();assert.equal(f.opened,1);
});
test('a real touch release after cancellation still commits the final selection',async()=>{
 const f=selectionFixture();f.fire('touchstart');f.fire('touchcancel');f.fire('selectionchange');f.fire('touchend',{touches:[]});await wait(260);assert.equal(f.opened,1);
});
test('mouse and keyboard selections still open after release',async()=>{
 const mouse=selectionFixture();mouse.fire('pointerdown',{pointerType:'mouse'});mouse.fire('selectionchange');mouse.fire('mouseup');await wait(230);assert.equal(mouse.opened,1);
 const keyboard=selectionFixture();keyboard.fire('keydown',{key:'Shift'});keyboard.fire('selectionchange');await wait(230);assert.equal(keyboard.opened,0);keyboard.fire('keyup',{key:'Shift'});await wait(230);assert.equal(keyboard.opened,1);
});
