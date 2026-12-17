const {test}=require('node:test');
const assert=require('node:assert/strict');
const {measure,scrollDelta,install}=require('../web/viewport.js');

test('native IME size wins when Samsung WebView reports an unchanged viewport',()=>{
  const value=measure({innerHeight:900,visualHeight:900,baselineHeight:900,editable:true,native:{height:490,fullHeight:900,keyboardVisible:true}});
  assert.equal(value.height,490);assert.equal(value.keyboardVisible,true);assert.equal(value.top,0);
});
test('an already resized native viewport is not reduced by the keyboard twice',()=>{
  const value=measure({innerHeight:490,visualHeight:490,baselineHeight:900,editable:true,native:{height:490,fullHeight:900,keyboardHeight:410,keyboardVisible:true}});
  assert.equal(value.height,490);
});
test('browser fallback detects keyboards even when innerHeight and visualViewport shrink together',()=>{
  assert.equal(measure({innerHeight:490,visualHeight:490,baselineHeight:900,editable:true}).keyboardVisible,true);
  assert.equal(measure({innerHeight:900,visualHeight:900,baselineHeight:900,editable:true}).keyboardVisible,false);
});
test('browser zoom is not mistaken for an on-screen keyboard',()=>{
  assert.equal(measure({innerHeight:900,visualHeight:450,scale:2,baselineHeight:900,editable:true}).keyboardVisible,false);
});
test('dialog scroll brings the label and textarea above the visible bottom',()=>{
  assert.equal(scrollDelta({fieldTop:600,fieldBottom:720,labelTop:570,viewportTop:8,viewportBottom:430}),302);
  assert.equal(scrollDelta({fieldTop:40,fieldBottom:160,labelTop:20,viewportTop:8,viewportBottom:430}),0);
  assert.equal(scrollDelta({fieldTop:350,fieldBottom:800,labelTop:330,viewportTop:0,viewportBottom:300}),338);
});
test('native viewport notifications update the layout and scroll only the event dialog',()=>{
  const events={},properties={},classes={},frames=[];
  const dialog={open:true,scrollTop:0,getBoundingClientRect:()=>({top:8,bottom:428})};
  const field={id:'chapter-event-answer',matches:()=>true,labels:[{getBoundingClientRect:()=>({top:500})}],getBoundingClientRect:()=>({top:520,bottom:650})};
  const win={innerWidth:412,innerHeight:844,document:{activeElement:field,body:{classList:{toggle:(k,v)=>classes[k]=v}},documentElement:{clientHeight:844,style:{setProperty:(k,v)=>properties[k]=v}},getElementById:()=>dialog,addEventListener(){}},addEventListener:(k,fn)=>events[k]=fn,requestAnimationFrame:fn=>{frames.push(fn);return frames.length},visualViewport:{height:844,scale:1,offsetTop:0,addEventListener(){}}};
  const api=install(win);
  events['bookbag:viewport']({detail:{height:420,fullHeight:844,keyboardVisible:true}});
  frames.shift()();
  assert.equal(properties['--chat-viewport-height'],'420px');assert.equal(classes['keyboard-open'],true);assert.equal(dialog.scrollTop,242);
  events['bookbag:viewport']({detail:{height:844,fullHeight:844,keyboardVisible:false}});
  assert.equal(api.state.height,844);assert.equal(classes['keyboard-open'],false);
});
