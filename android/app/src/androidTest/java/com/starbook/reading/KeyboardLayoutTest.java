package com.starbook.reading;

import static org.junit.Assert.*;
import android.content.Context;
import android.graphics.Bitmap;
import android.os.SystemClock;
import android.view.View;
import android.view.inputmethod.InputMethodManager;
import android.webkit.WebView;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import org.json.JSONObject;
import org.json.JSONTokener;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import java.io.File;
import java.io.FileOutputStream;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

/** Exercises the real Android IME and bundled UI; auth and chat responses are local fixtures. */
@RunWith(AndroidJUnit4.class)
public class KeyboardLayoutTest {
    private ActivityScenario<MainActivity> scenario;
    private MainActivity activity;
    private WebView webView;
    private final String fixtureAccount="ime-layout-test-"+java.util.UUID.randomUUID();

    @Before public void prepare() throws Exception {
        dismissEmulatorError();
        launchFixture();
    }
    private void dismissEmulatorError(){
        // Some emulator boots leave a System UI or Pixel Launcher ANR above the test Activity.
        // Dismiss only that emulator error; no product or user data is touched.
        android.view.accessibility.AccessibilityNodeInfo root=InstrumentationRegistry.getInstrumentation().getUiAutomation().getRootInActiveWindow();
        if(root!=null&&(!root.findAccessibilityNodeInfosByText("System UI isn't responding").isEmpty()||!root.findAccessibilityNodeInfosByText("Pixel Launcher isn't responding").isEmpty())){
            for(android.view.accessibility.AccessibilityNodeInfo node:root.findAccessibilityNodeInfosByText("Close app")){
                while(node!=null&&!node.isClickable())node=node.getParent();
                if(node!=null){node.performAction(android.view.accessibility.AccessibilityNodeInfo.ACTION_CLICK);break;}
            }
            SystemClock.sleep(1500);
        }
    }
    private void launchFixture() throws Exception {
        scenario=ActivityScenario.launch(MainActivity.class);
        scenario.onActivity(value->{activity=value;webView=value.getBridge().getWebView();});
        waitFor("!!window.bookbagHandleBack");
        evaluate("window.fetch=async u=>new Response(JSON.stringify(String(u).endsWith('/api/health')?{mode:'demo',orchestration:'LangGraph',catalog_version:2}:{books:window.BOOK_CATALOG}),{headers:{'Content-Type':'application/json'}});"+
            "window.__accountRecord={revision:0,entries:{},deleted:{}};"+
            "window.ChaekdamAuth.request=async(path,options={})=>{if(path==='/api/topics')return {topic:'친구와 함께 길을 가는 선택에 대해 어떻게 생각하나요?',mode:'live'};const data=window.__accountRecord,body=JSON.parse(options.body||'{}');if(options.method==='POST'){if(path.endsWith('/import')){for(const [key,value] of Object.entries(body.entries))if(!(key in data.entries)&&!(key in data.deleted))data.entries[key]=value;}else{for(const c of body.changes){if(c.op==='delete'){delete data.entries[c.key];data.deleted[c.key]=data.revision+1}else{data.entries[c.key]=c.value;delete data.deleted[c.key]}}}data.revision++;}return JSON.parse(JSON.stringify(data));};"+
            "window.ChaekdamAuth.refresh=async()=>({id:'"+fixtureAccount+"',username:'ime-test',nickname:'검증'});"+
            "window.ChaekdamAuth.shelf=async()=>['bremen-musicians','little-prince','giving-tree'];"+
            "window.dispatchEvent(new Event('focus'));location.hash='#book/bremen-musicians/chat';true");
        // Initial health requests can still be in flight when the fixture is installed.
        // Retry the normal focus refresh after that request settles, then restore the test route.
        waitFor("(()=>{if(document.querySelector('#chat-input'))return true;location.hash='#book/bremen-musicians/chat';window.dispatchEvent(new Event('focus'));return false})()");
    }

    @After public void finish() {
        if(activity!=null) InstrumentationRegistry.getInstrumentation().runOnMainSync(()->{
            ((InputMethodManager)activity.getSystemService(Context.INPUT_METHOD_SERVICE)).hideSoftInputFromWindow(webView.getWindowToken(),0);
        });
        if(scenario!=null)scenario.close();
    }

    @Test public void discussionComposerStaysAboveTheRealKeyboard() throws Exception {
        showKeyboard("chat-input");
        JSONObject bounds=object("(()=>{const f=document.querySelector('#chat-input').getBoundingClientRect(),c=document.querySelector('#chat-composer').getBoundingClientRect(),m=document.querySelector('#chat-messages').getBoundingClientRect();return {inputTop:f.top,inputBottom:f.bottom,composerTop:c.top,composerBottom:c.bottom,messagesBottom:m.bottom,height:BookbagViewport.state.height,separate:document.querySelector('#chat-composer').parentElement===document.querySelector('.chat-shell').parentElement}})()");
        assertTrue(bounds.toString(),bounds.getBoolean("separate"));
        assertTrue(bounds.toString(),bounds.getDouble("inputTop")>=0);
        assertTrue(bounds.toString(),bounds.getDouble("inputBottom")<=bounds.getDouble("height")+2);
        assertTrue(bounds.toString(),bounds.getDouble("composerBottom")<=bounds.getDouble("height")+2);
        assertTrue(bounds.toString(),bounds.getDouble("messagesBottom")<=bounds.getDouble("composerTop")+2);
        assertNativeWindowAboveIme();
        capture("chat-keyboard.png",bounds);
        hideKeyboard();
        waitFor("!BookbagViewport.state.keyboardVisible&&BookbagViewport.state.height>600");
    }

    @Test public void illustrationAnswerScrollsIntoTheRealVisibleDialog() throws Exception {
        evaluate("location.hash='#book/bremen-musicians/reader';true");
        waitFor("!!document.querySelector('.character-hotspot')");
        evaluate("document.querySelector('.character-hotspot').click();true");
        waitFor("document.querySelector('#chapter-event').open");
        showKeyboard("chapter-event-answer");
        waitFor("(()=>{const f=document.querySelector('#chapter-event-answer').getBoundingClientRect();return f.bottom<=BookbagViewport.state.height+2&&f.top>=0})()");
        JSONObject bounds=object("(()=>{const d=document.querySelector('#chapter-event'),r=d.getBoundingClientRect(),f=document.querySelector('#chapter-event-answer').getBoundingClientRect();return {dialogTop:r.top,dialogBottom:r.bottom,fieldTop:f.top,fieldBottom:f.bottom,height:BookbagViewport.state.height,scrollTop:d.scrollTop,scrollHeight:d.scrollHeight,clientHeight:d.clientHeight}})()");
        assertTrue(bounds.toString(),bounds.getDouble("dialogTop")>=0);
        assertTrue(bounds.toString(),bounds.getDouble("dialogBottom")<=bounds.getDouble("height")+2);
        assertTrue(bounds.toString(),bounds.getDouble("fieldBottom")<=bounds.getDouble("dialogBottom")+2);
        if(bounds.getDouble("scrollHeight")>bounds.getDouble("clientHeight")+2)
            assertTrue(bounds.toString(),bounds.getDouble("scrollTop")>0);
        assertNativeWindowAboveIme();
        capture("event-keyboard.png",bounds);
    }

    @Test public void redBookmarkDeletesInPlace() throws Exception {
        evaluate("location.hash='#book/bremen-musicians/reader';true");
        waitFor("!!document.querySelector('.reading-text')");
        evaluate("document.querySelector('[data-action=bookmark]').click();true");
        waitFor("!!document.querySelector('button.bookmark-marker')");
        JSONObject before=object("(()=>{const m=document.querySelector('.bookmark-marker'),r=m.getBoundingClientRect(),p=m.parentElement.getBoundingClientRect();return {color:getComputedStyle(m,'::before').backgroundColor,left:r.left,right:r.right,textLeft:p.left,scroll:scrollY}})()");
        assertEquals("rgb(217, 45, 58)",before.getString("color"));
        assertTrue(before.toString(),before.getDouble("left")>=0);
        assertTrue(before.toString(),before.getDouble("right")<=before.getDouble("textLeft"));
        capture("v18-red-bookmark.png",before);
        evaluate("document.querySelector('.bookmark-marker').click();true");
        waitFor("!document.querySelector('.bookmark-marker')");
        assertEquals("#book/bremen-musicians/reader",evaluate("location.hash"));
        JSONObject after=object("({scroll:scrollY,count:(()=>{const m=JSON.parse(localStorage.getItem('chaekdam.sync."+fixtureAccount+"'));return AccountSync.decode(AccountSync.rebase({entries:m.base,deleted:{}},m.changes||[]))})().books['bremen-musicians'].bookmarks.length})");
        assertEquals(0,after.getInt("count"));
        assertEquals(before.getDouble("scroll"),after.getDouble("scroll"),1);
    }

    @Test public void unreadDiscussionFriendsHaveNoVisibleIdentity() throws Exception {
        evaluate("document.querySelector('[data-action=members]').click();true");
        waitFor("document.querySelector('#dialog').open");
        JSONObject result=object("(()=>{const d=document.querySelector('#dialog-content');return {count:d.querySelectorAll('input[name=persona]').length,hidden:d.innerHTML.includes('cat.webp')||d.innerHTML.includes('rooster.webp')||d.textContent.includes('고양이')||d.textContent.includes('수탉'),disabled:!!d.querySelector('input:disabled')}})()");
        assertEquals(2,result.getInt("count"));
        assertFalse(result.toString(),result.getBoolean("hidden"));
        assertFalse(result.toString(),result.getBoolean("disabled"));
        capture("v18-friends.png",result);
    }

    @Test public void finalReviewFinishesAtBookDetails() throws Exception {
        evaluate("location.hash='#book/bremen-musicians/reader';true");
        waitFor("!!document.querySelector('.character-hotspot')");
        for(int chapter=1;chapter<=4;chapter++){
            assertEquals(1,((Number)evaluate("document.querySelectorAll('.reading-inline-art').length")).intValue());
            evaluate("document.querySelector('.reading-inline-art img').scrollIntoView({block:'center',behavior:'instant'});true");
            waitFor("document.querySelector('.reading-inline-art img').complete&&document.querySelector('.reading-inline-art img').naturalWidth===768");
            assertTrue(Boolean.TRUE.equals(evaluate("(()=>{const r=document.querySelector('.reading-inline-art img').getBoundingClientRect();return Math.abs(r.width/r.height-1.5)<.01&&r.left>=0&&r.right<=innerWidth+1})()")));
            capture("v28-bremen-inline-"+chapter+".png",object("({book:'bremen-musicians',chapter:"+chapter+",inline:true})"));
            evaluate("document.querySelector('.reading-inline-art img').click();true");
            assertFalse(Boolean.TRUE.equals(evaluate("document.querySelector('#chapter-event').open")));
            evaluate("document.querySelector('.character-hotspot').click();true");
            waitFor("document.querySelector('#chapter-event').open");
            evaluate("document.querySelector('#chapter-event-answer').value='V18 검증 생각';document.querySelector('#chapter-event-form').requestSubmit();true");
            waitFor("!document.querySelector('#chapter-event-next').disabled");
            evaluate("document.querySelector('#chapter-event-next').click();true");
            final int current=chapter;
            waitFor(current==4?"document.querySelector('#book-review').open":"document.querySelector('.chapter-label').textContent.includes('0"+(current+1)+"')");
        }
        // A previous reading session from another device makes the chart fixture non-empty.
        evaluate("window.__accountRecord.entries[JSON.stringify(['books','bremen-musicians','timeSessions','fixture-history','readingMs'])]=120000;window.__accountRecord.entries[JSON.stringify(['books','bremen-musicians','timeSessions','fixture-history','activityMs'])]=60000;window.__accountRecord.revision++;window.dispatchEvent(new Event('online'));true");
        waitFor("(()=>{const m=JSON.parse(localStorage.getItem('chaekdam.sync."+fixtureAccount+"'));return !!AccountSync.decode(AccountSync.rebase({entries:m.base,deleted:{}},m.changes||[])).books['bremen-musicians'].timeSessions?.['fixture-history']})()");
        for(int i=0;i<3;i++){evaluate("document.querySelector('[data-action=review-next]').click();true");SystemClock.sleep(300);}
        JSONObject result=object("({text:document.querySelector('.review-navigation').textContent,finish:document.querySelector('[data-action=finish-review]').textContent})");
        assertEquals("마치기",result.getString("finish"));
        assertFalse(result.getString("text").contains("돌아가기"));
        assertFalse(String.valueOf(evaluate("document.querySelector('#book-review-content').textContent")).contains("총 독서 시간"));
        SystemClock.sleep(1500); // Allow the software emulator to present the final answer frame.
        capture("v31-final-answer.png",result);
        evaluate("document.querySelector('[data-action=finish-review]').click();true");
        waitFor("location.hash==='#book/bremen-musicians/book'&&!document.querySelector('#book-review').open");
    }

    @Test public void journeyDisablesUnreadChapterButtons() throws Exception {
        evaluate("location.hash='#book/bremen-musicians/journey';true");
        waitFor("!!document.querySelector('.chapter-grid')");
        JSONObject result=object("({locked:[...document.querySelectorAll('.chapter-dot:disabled')].map(b=>Number(b.dataset.chapter)),current:document.querySelector('.chapter-dot[data-chapter=\"1\"]').disabled})");
        assertEquals("[2,3,4]",result.getJSONArray("locked").toString());
        assertFalse(result.getBoolean("current"));
        evaluate("document.querySelector('.chapter-dot[data-chapter=\"3\"]').click();true");
        assertEquals("#book/bremen-musicians/journey",evaluate("location.hash"));
        capture("v19-journey.png",result);
    }

    @Test public void topicRecommendationPreservesDraftAndSavesToAccount() throws Exception {
        assertTrue(String.valueOf(evaluate("document.querySelector('.chat-welcome').textContent")).contains("궁금한 점은 뭐든 물어봐~"));
        evaluate("document.querySelector('#chat-input').value='내가 쓰던 질문';document.querySelector('#chat-input').dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('[data-action=recommend-topic]').click();true");
        waitFor("document.querySelector('#chat-messages').textContent.includes('친구와 함께 길을 가는 선택')");
        assertEquals("내가 쓰던 질문",evaluate("document.querySelector('#chat-input').value"));
        JSONObject result=object("(()=>{const b=document.querySelector('.topic-recommend').getBoundingClientRect(),f=document.querySelector('#chat-input').getBoundingClientRect();return {buttonBottom:b.bottom,inputTop:f.top,buttonLeft:b.left,inputLeft:f.left}})()");
        assertTrue(result.toString(),result.getDouble("buttonBottom")<=result.getDouble("inputTop"));
        assertTrue(result.toString(),result.getDouble("buttonLeft")<=result.getDouble("inputLeft")+5);
        waitFor("Object.values(window.__accountRecord.entries).some(v=>v?.item?.kind==='topic')");
        capture("v19-topic.png",result);
    }

    @Test public void redBookmarkIsWrittenAndDeletedFromAccountRecords() throws Exception {
        evaluate("location.hash='#book/bremen-musicians/reader';true");
        waitFor("!!document.querySelector('.reading-text')");
        evaluate("document.querySelector('[data-action=bookmark]').click();true");
        waitFor("Object.values(window.__accountRecord.entries).some(v=>v?.item?.chapter===1&&v?.item?.paragraph===0)");
        evaluate("document.querySelector('.bookmark-marker').click();true");
        waitFor("!Object.values(window.__accountRecord.entries).some(v=>v?.item?.chapter===1&&v?.item?.paragraph===0)");
        assertTrue(Boolean.TRUE.equals(evaluate("Object.keys(window.__accountRecord.deleted).length>0")));
    }

    @Test public void highlightLongPressDragOpensOnlyAfterRelease() throws Exception {
        enterHighlightReader();
        evaluate("document.querySelector('#paragraph-0').scrollIntoView({block:'center'});true");
        SystemClock.sleep(1000);
        evaluate("window.__selectionEvents=[];['pointerdown','pointerup','pointercancel','touchstart','touchend','selectionchange'].forEach(name=>document.addEventListener(name,()=>window.__selectionEvents.push({name,text:getSelection()?.toString()}),true));window.addEventListener('bookbag:text-touch',e=>window.__selectionEvents.push({name:'native',active:e.detail.active}));true");
        JSONObject points=object("(()=>{const p=document.querySelector('#paragraph-0'),node=p.firstChild,point=n=>{const r=document.createRange();r.setStart(node,n);r.setEnd(node,n+1);const b=r.getBoundingClientRect();return {x:b.left+b.width/2,y:b.top+b.height/2}};return {start:point(1),end:point(Math.min(42,node.length-2)),width:innerWidth}})()");
        int[] location=new int[2];InstrumentationRegistry.getInstrumentation().runOnMainSync(()->webView.getLocationOnScreen(location));
        float scale=(float)webView.getWidth()/(float)points.getDouble("width");
        float startX=location[0]+(float)points.getJSONObject("start").getDouble("x")*scale,startY=location[1]+(float)points.getJSONObject("start").getDouble("y")*scale;
        float endX=location[0]+(float)points.getJSONObject("end").getDouble("x")*scale,endY=location[1]+(float)points.getJSONObject("end").getDouble("y")*scale;
        points.put("screenStartX",startX).put("screenStartY",startY).put("screenEndX",endX).put("screenEndY",endY);
        capture("v20-gesture-before.png",points);
        long down=SystemClock.uptimeMillis();sendTouch(down,android.view.MotionEvent.ACTION_DOWN,startX,startY);
        SystemClock.sleep(1100);
        assertFalse("The modal opened while the finger was still down",Boolean.TRUE.equals(evaluate("document.querySelector('#highlight-dialog').open")));
        for(int i=1;i<=12;i++){sendTouch(down,android.view.MotionEvent.ACTION_MOVE,startX+(endX-startX)*i/12,startY+(endY-startY)*i/12);SystemClock.sleep(35);}
        sendTouch(down,android.view.MotionEvent.ACTION_UP,endX,endY);
        SystemClock.sleep(1500);
        capture("v20-gesture-after.png",object("({selection:getSelection()?.toString(),events:window.__selectionEvents})"));
        waitFor("document.querySelector('#highlight-dialog').open");
        assertTrue(String.valueOf(evaluate("document.querySelector('.highlight-quote').textContent")).length()>15);
        capture("v20-longpress.png",points);
        evaluate("document.querySelector('#highlight-dialog [data-action=cancel-highlight]').click();true");
        assertEquals(0,((Number)evaluate("document.querySelectorAll('.reader-highlight').length")).intValue());
    }

    @Test public void highlightSpansParagraphsAndMemoCanBeEditedAndDeleted() throws Exception {
        enterHighlightReader();selectHighlight(1,8,1);
        assertTrue(String.valueOf(evaluate("document.querySelector('.highlight-quote').textContent")).contains("\n"));
        evaluate("document.querySelector('[data-action=highlight-color][data-color=pink]').click();document.querySelector('#highlight-memo').value='기억해 둘 나의 생각';document.querySelector('#highlight-form').requestSubmit();true");
        waitFor("!document.querySelector('#highlight-dialog').open&&[...new Set([...document.querySelectorAll('.reader-highlight')].map(m=>m.closest('p').dataset.paragraph))].join(',')==='0,1'");
        assertTrue(Boolean.TRUE.equals(evaluate("[...document.querySelectorAll('.reader-highlight')].every(m=>m.dataset.highlightColor==='pink')")));
        waitFor("Object.entries(window.__accountRecord.entries).some(([k,v])=>k.includes('highlights')&&v==='기억해 둘 나의 생각')");
        evaluate("location.hash='#book/bremen-musicians/journey';true");waitFor("!!document.querySelector('.chapter-grid')");
        evaluate("location.hash='#book/bremen-musicians/reader';true");waitFor("[...new Set([...document.querySelectorAll('.reader-highlight')].map(m=>m.closest('p').dataset.paragraph))].join(',')==='0,1'");
        evaluate("document.querySelector('.reader-highlight').click();true");waitFor("document.querySelector('#highlight-dialog').open");
        assertTrue(String.valueOf(evaluate("document.querySelector('.highlight-memo-text').textContent")).contains("기억해 둘 나의 생각"));
        evaluate("document.querySelector('[data-action=edit-highlight]').click();document.querySelector('#highlight-memo').value='수정한 메모';document.querySelector('[data-action=highlight-color][data-color=blue]').click();document.querySelector('#highlight-form').requestSubmit();true");
        waitFor("!document.querySelector('#highlight-dialog').open&&document.querySelector('.reader-highlight').dataset.highlightColor==='blue'");
        evaluate("document.querySelector('.reader-highlight').click();true");waitFor("document.querySelector('#highlight-dialog').open");
        assertEquals("수정한 메모",evaluate("document.querySelector('.highlight-memo-text').textContent"));
        capture("v20-memo.png",object("({marks:document.querySelectorAll('.reader-highlight').length,color:document.querySelector('.reader-highlight').dataset.highlightColor})"));
        evaluate("document.querySelector('[data-action=delete-highlight]').click();document.querySelector('[data-action=confirm-delete-highlight]').click();true");
        waitFor("!document.querySelector('#highlight-dialog').open&&!document.querySelector('.reader-highlight')");
        waitFor("!Object.keys(window.__accountRecord.entries).some(k=>k.includes('highlights')&&k.includes('memo'))");
    }

    @Test public void highlightMemoStaysVisibleAboveKeyboardAndCancelDiscardsChanges() throws Exception {
        enterHighlightReader();selectHighlight(0,18,0);showKeyboard("highlight-memo");
        waitFor("(()=>{const r=document.querySelector('#highlight-memo').getBoundingClientRect();return r.top>=0&&r.bottom<=BookbagViewport.state.height+2})()");
        JSONObject bounds=object("(()=>{const d=document.querySelector('#highlight-dialog'),f=document.querySelector('#highlight-memo').getBoundingClientRect();return {fieldTop:f.top,fieldBottom:f.bottom,height:BookbagViewport.state.height,scrollTop:d.scrollTop}})()");
        assertNativeWindowAboveIme();capture("v20-memo-keyboard.png",bounds);hideKeyboard();
        evaluate("document.querySelector('#highlight-memo').value='취소할 메모';document.querySelector('#highlight-dialog [data-action=cancel-highlight]').click();true");
        waitFor("!document.querySelector('#highlight-dialog').open");
        assertEquals(0,((Number)evaluate("document.querySelectorAll('.reader-highlight').length")).intValue());
        assertFalse(Boolean.TRUE.equals(evaluate("Object.entries(window.__accountRecord.entries).some(([k,v])=>k.includes('highlights')&&v==='취소할 메모')")));
    }

    private void enterHighlightReader() throws Exception {
        evaluate("location.hash='#book/bremen-musicians/reader';true");waitFor("!!document.querySelector('.reading-text')");
    }
    private void selectHighlight(int start,int end,int lastParagraph) throws Exception {
        evaluate("(()=>{const p=document.querySelector('#paragraph-0'),q=document.querySelector('#paragraph-"+lastParagraph+"'),r=document.createRange();const at=(p,n)=>{const w=document.createTreeWalker(p,NodeFilter.SHOW_TEXT);let t;while(t=w.nextNode()){if(n<=t.length)return [t,n];n-=t.length}throw Error('offset')};r.setStart(...at(p,"+start+"));r.setEnd(...at(q,"+end+"));const s=getSelection();s.removeAllRanges();s.addRange(r);document.dispatchEvent(new PointerEvent('pointerup',{bubbles:true}));return true})()");
        waitFor("document.querySelector('#highlight-dialog').open");
    }
    private void sendTouch(long down,int action,float x,float y){
        android.view.MotionEvent.PointerProperties pointer=new android.view.MotionEvent.PointerProperties();pointer.id=0;pointer.toolType=android.view.MotionEvent.TOOL_TYPE_FINGER;
        android.view.MotionEvent.PointerCoords point=new android.view.MotionEvent.PointerCoords();point.x=x;point.y=y;point.pressure=1;point.size=1;
        android.view.MotionEvent event=android.view.MotionEvent.obtain(down,SystemClock.uptimeMillis(),action,1,new android.view.MotionEvent.PointerProperties[]{pointer},new android.view.MotionEvent.PointerCoords[]{point},0,0,1,1,0,0,android.view.InputDevice.SOURCE_TOUCHSCREEN,0);
        assertTrue("Touch injection failed",InstrumentationRegistry.getInstrumentation().getUiAutomation().injectInputEvent(event,true));event.recycle();
    }

    @Test public void highlightMemoAppearsInNotesAndJumpsToTheExactPassage() throws Exception {
        enterHighlightReader();
        evaluate("(()=>{const p=document.querySelector('#paragraph-2'),r=document.createRange();const at=n=>{const w=document.createTreeWalker(p,NodeFilter.SHOW_TEXT);let t;while(t=w.nextNode()){if(n<=t.length)return [t,n];n-=t.length}};r.setStart(...at(3));r.setEnd(...at(14));const s=getSelection();s.removeAllRanges();s.addRange(r);document.dispatchEvent(new PointerEvent('pointerup',{bubbles:true}));return true})()");
        waitFor("document.querySelector('#highlight-dialog').open");
        evaluate("document.querySelector('#highlight-memo').value='노트에서 모아 볼 형광펜 생각';document.querySelector('#highlight-form').requestSubmit();true");
        waitFor("!document.querySelector('#highlight-dialog').open");
        evaluate("location.hash='#book/bremen-musicians/notes';true");
        waitFor("!!document.querySelector('.highlight-note')");
        assertTrue(String.valueOf(evaluate("document.querySelector('.highlight-note').textContent")).contains("노트에서 모아 볼 형광펜 생각"));
        evaluate("document.querySelector('.highlight-note').scrollIntoView({block:'center'});true");
        capture("v21-highlight-notes.png",object("({highlightNotes:document.querySelectorAll('.highlight-note').length})"));
        evaluate("document.querySelector('.highlight-note').click();true");
        waitFor("!!document.querySelector('.highlight-jump-target')");
        JSONObject position=object("(()=>{const h=document.querySelector('.highlight-jump-target'),r=h.getBoundingClientRect();return {paragraph:h.closest('p').dataset.paragraph,top:r.top,bottom:r.bottom,height:innerHeight,focused:document.activeElement===h}})()");
        assertEquals("2",position.getString("paragraph"));assertTrue(position.toString(),position.getDouble("top")>=0&&position.getDouble("bottom")<=position.getDouble("height"));assertTrue(position.getBoolean("focused"));
        capture("v21-highlight-jump.png",position);
    }

    @Test public void readerAndNoteWritingAreTimedSeparatelyAndBackgroundTimeIsExcluded() throws Exception {
        enterHighlightReader();SystemClock.sleep(2300);
        evaluate("location.hash='#book/bremen-musicians/notes';true");waitFor("!!document.querySelector('#note-input')");
        evaluate("document.querySelector('#note-input').focus();true");SystemClock.sleep(2300);
        evaluate("document.querySelector('#note-input').blur();location.hash='#book/bremen-musicians/journey';true");waitFor("!!document.querySelector('.chapter-grid')");
        JSONObject first=cachedReadingTime();
        assertTrue(first.toString(),first.getInt("readingSeconds")>=2);assertTrue(first.toString(),first.getInt("activitySeconds")>=2);
        int before=first.getInt("totalSeconds");
        evaluate("location.hash='#book/bremen-musicians/reader';true");waitFor("!!document.querySelector('.reading-text')");
        scenario.moveToState(androidx.lifecycle.Lifecycle.State.STARTED);SystemClock.sleep(2600);scenario.moveToState(androidx.lifecycle.Lifecycle.State.RESUMED);
        waitFor("window.BOOKBAG_APP_ACTIVE===true");
        evaluate("location.hash='#book/bremen-musicians/journey';true");waitFor("!!document.querySelector('.chapter-grid')");
        JSONObject after=cachedReadingTime();assertTrue("Background time was included: "+first+" -> "+after,after.getInt("totalSeconds")-before<=1);
    }
    private JSONObject cachedReadingTime() throws Exception {
        return object("(()=>{const m=JSON.parse(localStorage.getItem('chaekdam.sync."+fixtureAccount+"'));const store=AccountSync.decode(AccountSync.rebase({entries:m.base,deleted:{}},m.changes||[]));return ReadingTime.summarize(store.books['bremen-musicians'].timeSessions)})()");
    }

    @Test public void discussionReadingAndMemberSelectionAreActivityTime() throws Exception {
        SystemClock.sleep(2400);
        evaluate("document.querySelector('[data-action=members]').click();true");
        waitFor("document.querySelector('#dialog').open");SystemClock.sleep(1400);
        evaluate("document.querySelector('#dialog [data-action=close-dialog]').click();location.hash='#book/bremen-musicians/journey';true");waitFor("!!document.querySelector('.chapter-grid')");
        JSONObject totals=cachedReadingTime();assertEquals(0,totals.getInt("readingSeconds"));assertTrue(totals.toString(),totals.getInt("activitySeconds")>=3);
    }
    @Test public void givingTreeV28InlineArtAndSharedDiffuseGlow() throws Exception {
        evaluate("location.hash='#book/giving-tree/reader';window.dispatchEvent(new Event('focus'));true");
        waitFor("(()=>{if(document.querySelector('.character-hotspot')?.dataset.character==='소년')return true;location.hash='#book/giving-tree/reader';window.dispatchEvent(new Event('focus'));return false})()");
        for(int chapter=1;chapter<=5;chapter++){
            final int ch=chapter;
            waitFor("document.querySelector('.illustration-stage')?.dataset.illustrationChapter==='"+ch+"'");
            assertEquals(1,((Number)evaluate("document.querySelectorAll('.reading-inline-art').length")).intValue());
            evaluate("document.querySelector('.reading-inline-art img').scrollIntoView({block:'center',behavior:'instant'});true");
            waitFor("document.querySelector('.reading-inline-art img').complete&&document.querySelector('.reading-inline-art img').naturalWidth===768");
            assertTrue(Boolean.TRUE.equals(evaluate("(()=>{const img=document.querySelector('.reading-inline-art img'),r=img.getBoundingClientRect();return Math.abs(r.width/r.height-1.5)<.01&&r.left>=0&&r.right<=innerWidth+1})()")));
            capture("v28-inline-"+ch+".png",object("({book:'giving-tree',chapter:"+ch+",inline:true})"));
            evaluate("document.querySelector('.reading-inline-art img').click();true");
            assertFalse(Boolean.TRUE.equals(evaluate("document.querySelector('#chapter-event').open")));

            evaluate("document.querySelector('.illustration-stage').scrollIntoView({block:'center',behavior:'instant'});true");
            waitFor("document.querySelector('.chapter-illustration').complete&&document.querySelector('.chapter-illustration').naturalWidth>0");
            {
                assertEquals("0 0 1086 1448",evaluate("document.querySelector('.figure-halo').getAttribute('viewBox')"));
                assertEquals("none",evaluate("getComputedStyle(document.querySelector('.figure-halo path')).stroke"));
                assertTrue(Boolean.TRUE.equals(evaluate("!!document.querySelector('#shared-event-glow feComposite[operator=out]')")));
            }
            evaluate("if(!document.getElementById('alignment-preview')){const s=document.createElement('style');s.id='alignment-preview';s.textContent='.character-halo{animation:none!important;opacity:1!important}';document.head.append(s)}document.querySelector('.illustration-stage').scrollIntoView({block:'center',behavior:'instant'});true");
            SystemClock.sleep(600);
            capture("v28-giving-tree-"+ch+".png",object("({book:'giving-tree',chapter:"+ch+",stage:document.querySelector('.illustration-stage').getBoundingClientRect().toJSON()})"));
            if(ch==1){
                evaluate("document.getElementById('alignment-preview').textContent='.character-halo{animation:none!important;opacity:.7!important}';true");
                capture("v28-giving-tree-1-min.png",object("({brightness:'minimum',opacity:getComputedStyle(document.querySelector('.character-halo')).opacity})"));
                evaluate("document.getElementById('alignment-preview').textContent='.character-halo{animation:none!important;opacity:1!important}';true");
            }
            if(ch>=3){
                String anchor=ch==3?"[.2,.28]":ch==4?"[.22,.65]":"[.2,.64]";
                assertTrue("The full tree must be tappable beyond its face",Boolean.TRUE.equals(evaluate("(()=>{const r=document.querySelector('.illustration-stage').getBoundingClientRect(),p="+anchor+";return document.elementFromPoint(r.left+r.width*p[0],r.top+r.height*p[1])?.dataset.action==='chapter-event'})()")));
            }
            evaluate("document.querySelector('.character-hotspot').click();true");waitFor("document.querySelector('#chapter-event').open");
            assertTrue(Boolean.TRUE.equals(evaluate("document.querySelector('#chapter-event .chapter-event-portrait').src.includes('portrait-"+(ch<=2?"boy":"tree")+".png')")));
            evaluate("document.querySelector('#chapter-event-answer').value='윤곽 정렬 검사 '+"+ch+";document.querySelector('#chapter-event-form').requestSubmit();true");
            waitFor("!document.querySelector('#chapter-event-next').disabled");
            evaluate("document.querySelector('#chapter-event-next').click();true");
        }
        waitFor("document.querySelector('#book-review').open");
        evaluate("document.querySelector('#book-review').close();true");
        for(String bookId:new String[]{"bremen-musicians","little-prince"}){
            evaluate("location.hash='#book/"+bookId+"/reader';true");
            waitFor("document.querySelector('.chapter-illustration')?.src.includes('"+(bookId.equals("bremen-musicians")?"bremen":"little-prince")+"')");
            evaluate("document.querySelector('.illustration-stage').scrollIntoView({block:'center',behavior:'instant'});true");
            waitFor("document.querySelector('.chapter-illustration').complete&&document.querySelector('.chapter-illustration').naturalWidth>0");
            assertTrue(Boolean.TRUE.equals(evaluate("!!document.querySelector('#shared-event-glow')")));
            evaluate("document.querySelector('.illustration-stage').scrollIntoView({block:'center',behavior:'instant'});true");
            SystemClock.sleep(600);
            capture("v28-"+bookId+".png",object("({book:'"+bookId+"'})"));
        }
    }


    @Test public void glossaryClickWinsInsideAHighlightAndOriginalQuoteIsUnchanged() throws Exception {
        enterHighlightReader();
        assertTrue(Boolean.TRUE.equals(evaluate("document.querySelector('#paragraph-0').textContent===BOOK_CATALOG.find(b=>b.id==='bremen-musicians').chapters[0].paragraphs[0]")));
        evaluate("(()=>{const p=document.querySelector('#paragraph-0'),r=document.createRange();r.selectNodeContents(p);const s=getSelection();s.removeAllRanges();s.addRange(r);document.dispatchEvent(new PointerEvent('pointerup',{bubbles:true}));return true})()");
        waitFor("document.querySelector('#highlight-dialog').open");
        assertTrue(Boolean.TRUE.equals(evaluate("document.querySelector('.highlight-quote').textContent===BOOK_CATALOG.find(b=>b.id==='bremen-musicians').chapters[0].paragraphs[0]")));
        evaluate("document.querySelector('#highlight-memo').value='V28 주석과 함께 있는 메모';document.querySelector('#highlight-form').requestSubmit();true");
        waitFor("!document.querySelector('#highlight-dialog').open");
        evaluate("[...document.querySelectorAll('#paragraph-0 .reader-gloss')].find(g=>g.textContent==='방앗간').querySelector('mark').click();true");
        waitFor("document.querySelector('#dialog').open");
        assertFalse(Boolean.TRUE.equals(evaluate("document.querySelector('#highlight-dialog').open")));
        assertTrue(String.valueOf(evaluate("document.querySelector('#dialog-content').textContent")).contains("곡식"));
        capture("v28-glossary-priority.png",object("({definition:true,highlight:false})"));
        evaluate("document.querySelector('#dialog .primary[data-action=close-dialog]').click();true");
        waitFor("!document.querySelector('#dialog').open");
        assertTrue(Boolean.TRUE.equals(evaluate("document.activeElement.matches('.reader-gloss')")));
        evaluate("document.querySelector('#paragraph-0 mark[data-action=open-highlight]').click();true");
        waitFor("document.querySelector('#highlight-dialog').open");
        assertEquals("V28 주석과 함께 있는 메모",evaluate("document.querySelector('.highlight-memo-text').textContent"));
        capture("v28-highlight-outside-glossary.png",object("({definition:false,highlight:true})"));
    }

    @Test public void littlePrinceV28HasThreeInlineImagesInEveryChapter() throws Exception {
        evaluate("location.hash='#book/little-prince/reader';true");
        waitFor("document.querySelector('.chapter-illustration')?.src.includes('little-prince')");
        for(int chapter=1;chapter<=6;chapter++){
            assertEquals(3,((Number)evaluate("document.querySelectorAll('.reading-inline-art').length")).intValue());
            assertTrue(Boolean.TRUE.equals(evaluate("document.querySelectorAll('.reading-text .reader-gloss').length>0")));
            for(int image=0;image<3;image++){
                String img="document.querySelectorAll('.reading-inline-art img')["+image+"]";
                evaluate(img+".scrollIntoView({block:'center',behavior:'instant'});true");
                waitFor(img+".complete&&"+img+".naturalWidth===768");
                assertTrue(Boolean.TRUE.equals(evaluate("(()=>{const r="+img+".getBoundingClientRect();return Math.abs(r.width/r.height-1.5)<.01&&r.left>=0&&r.right<=innerWidth+1})()")));
                if(image==0)capture("v28-prince-inline-"+chapter+".png",object("({book:'little-prince',chapter:"+chapter+",inline:true})"));
                evaluate(img+".click();true");
                assertFalse(Boolean.TRUE.equals(evaluate("document.querySelector('#chapter-event').open")));
            }
            evaluate("document.querySelector('.character-hotspot').click();true");
            waitFor("document.querySelector('#chapter-event').open");
            evaluate("document.querySelector('#chapter-event-answer').value='V28 어린왕자 삽화 검증';document.querySelector('#chapter-event-form').requestSubmit();true");
            waitFor("!document.querySelector('#chapter-event-next').disabled");
            evaluate("document.querySelector('#chapter-event-next').click();true");
            waitFor(chapter==6?"document.querySelector('#book-review').open":"document.querySelector('.chapter-label').textContent.includes('0"+(chapter+1)+"')");
        }
    }

    private void showKeyboard(String id) throws Exception {
        dismissEmulatorError();
        double before=((Number)evaluate("BookbagViewport.state.height")).doubleValue();
        InstrumentationRegistry.getInstrumentation().runOnMainSync(()->webView.requestFocus());
        evaluate("document.getElementById('"+id+"').focus();true");
        InstrumentationRegistry.getInstrumentation().runOnMainSync(()->
            ((InputMethodManager)activity.getSystemService(Context.INPUT_METHOD_SERVICE)).showSoftInput(webView,InputMethodManager.SHOW_FORCED));
        waitFor("!!window.BOOKBAG_NATIVE_VIEWPORT?.keyboardVisible&&!!window.BookbagViewport?.state?.keyboardVisible");
        waitFor("BookbagViewport.state.height<"+(before-100));
        // Wait for the IME animation and the resulting native/WebView layout to settle.
        SystemClock.sleep(600);
    }

    private void hideKeyboard() throws Exception {
        evaluate("document.activeElement.blur();true");
        InstrumentationRegistry.getInstrumentation().runOnMainSync(()->
            ((InputMethodManager)activity.getSystemService(Context.INPUT_METHOD_SERVICE)).hideSoftInputFromWindow(webView.getWindowToken(),0));
    }

    private void assertNativeWindowAboveIme() {
        InstrumentationRegistry.getInstrumentation().runOnMainSync(()->{
            View parent=(View)webView.getParent();
            WindowInsetsCompat insets=ViewCompat.getRootWindowInsets(parent);
            assertNotNull(insets);assertTrue(insets.isVisible(WindowInsetsCompat.Type.ime()));
            int bottom=insets.getInsets(WindowInsetsCompat.Type.ime()).bottom;
            assertTrue("WebView extends behind the native keyboard",webView.getBottom()<=parent.getHeight()-bottom+2);
        });
    }

    private Object evaluate(String script) throws Exception {
        CountDownLatch done=new CountDownLatch(1);AtomicReference<String> raw=new AtomicReference<>();
        InstrumentationRegistry.getInstrumentation().runOnMainSync(()->webView.evaluateJavascript(script,value->{raw.set(value);done.countDown();}));
        assertTrue("JavaScript callback timed out",done.await(10,TimeUnit.SECONDS));
        return new JSONTokener(raw.get()).nextValue();
    }
    private JSONObject object(String expression) throws Exception {return new JSONObject(String.valueOf(evaluate("JSON.stringify("+expression+")")));}
    private void waitFor(String condition) throws Exception {
        long end=SystemClock.uptimeMillis()+20000;
        while(SystemClock.uptimeMillis()<end){if(Boolean.TRUE.equals(evaluate(condition)))return;SystemClock.sleep(100);}
        fail("Condition not reached: "+condition);
    }
    private void capture(String name,JSONObject bounds) throws Exception {
        dismissEmulatorError();
        CountDownLatch rendered=new CountDownLatch(1);
        InstrumentationRegistry.getInstrumentation().runOnMainSync(()->webView.postVisualStateCallback(SystemClock.uptimeMillis(),new WebView.VisualStateCallback(){
            @Override public void onComplete(long requestId){rendered.countDown();}
        }));
        assertTrue("WebView visual state timed out",rendered.await(10,TimeUnit.SECONDS));
        InstrumentationRegistry.getInstrumentation().waitForIdleSync();
        SystemClock.sleep(350); // Let the WebView compositor present the asserted DOM state.
        File directory=activity.getExternalFilesDir(null);
        Bitmap screenshot=InstrumentationRegistry.getInstrumentation().getUiAutomation().takeScreenshot();
        try(FileOutputStream file=new FileOutputStream(new File(directory,name))){screenshot.compress(Bitmap.CompressFormat.PNG,100,file);}
        try(FileOutputStream file=new FileOutputStream(new File(directory,name+".json"))){file.write(bounds.toString().getBytes(java.nio.charset.StandardCharsets.UTF_8));}
    }
}
