from server.rag import BookIndex
from server.discussion import build_graph


def test_langgraph_round_order_and_facilitator(tmp_path):
    index=BookIndex(tmp_path/'book.sqlite3')
    state={'question':'다들 바오밥나무는 왜 뽑아야 할까?','chapter':5,'personas':['prince','pilot'],'history':[],'sources':[],'replies':[],'cursor':0,'mode':'demo'}
    result=build_graph(index).invoke(state)
    assert [r['role'] for r in result['replies']]==['prince','pilot','guide']
    assert all(r['chapter']<=5 for r in result['sources'])
    assert all('체험' in r['label'] for r in result['replies'])


def test_live_adapter_receives_previous_speakers_and_context(tmp_path):
    seen=[]
    def fake_generate(s,role):
        seen.append((role,len(s['replies']),len(s['sources']),s['history']))
        return '검증용 응답'
    state={'question':'모두 여우와 친구가 되려면?','chapter':5,'personas':['fox','rose','prince'],'history':[{'role':'user','content':'내 친구 이야기야'}],'sources':[],'replies':[],'cursor':0,'mode':'live'}
    result=build_graph(BookIndex(tmp_path/'book.sqlite3'),generate=fake_generate).invoke(state)
    assert [(x[0],x[1]) for x in seen]==[('fox',0),('rose',1),('prince',2),('guide',3)]
    assert all(x[2]>0 and x[3] for x in seen)
    assert len(result['replies'])==4
