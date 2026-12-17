import csv
import sqlite3

from server.conversation_logs import ConversationLogs, export_csv


def test_original_dialogue_is_exported_in_order_without_repeating_history(tmp_path):
    path = tmp_path / 'tester-conversations.sqlite3'
    logs = ConversationLogs(path)
    logs.record(turn_id='turn-one', user_id='reader-1', book_id='bremen-musicians',
                chapter=2, scope='chapter', question='왜 함께 갔어?\n궁금해.',
                replies=[{'role': 'dog', 'name': '개', 'content': '친구니까!'},
                         {'role': 'cat', 'name': '고양이', 'content': '나는 신중하게 생각했어.'}])
    logs.record(turn_id='turn-two', user_id='reader-2', book_id='little-prince',
                chapter=1, scope='chapter', question='안녕?',
                replies=[{'role': 'pilot', 'name': '조종사', 'content': '안녕!'}])
    output = tmp_path / 'dialogue.csv'
    export_csv(path, output)
    with output.open(encoding='utf-8-sig', newline='') as file:
        rows = list(csv.DictReader(file))
    assert [(r['turn_id'], r['position'], r['role'], r['content']) for r in rows] == [
        ('turn-one', '0', 'user', '왜 함께 갔어?\n궁금해.'),
        ('turn-one', '1', 'dog', '친구니까!'),
        ('turn-one', '2', 'cat', '나는 신중하게 생각했어.'),
        ('turn-two', '0', 'user', '안녕?'),
        ('turn-two', '1', 'pilot', '안녕!')]
    assert [r['user_id'] for r in rows] == ['reader-1'] * 3 + ['reader-2'] * 2
    assert [r['recorded_at'] for r in rows[:3]] == [rows[0]['recorded_at']] * 3


def test_chat_endpoint_records_success_only_for_signed_in_book_owner(client, monkeypatch):
    from server.app import app
    monkeypatch.delenv('CONVERSATION_LOG_ENABLED', raising=False)
    payload = {'book_id': 'bremen-musicians', 'chapter': 1,
               'question': '당나귀는 왜 친구를 불렀어?', 'personas': ['donkey']}
    assert client.post('/api/chat', json=payload).status_code == 401
    client.post('/api/auth/signup', json={'username': 'log-reader',
        'password': 'LogReader!2026', 'nickname': '독자'})
    assert client.post('/api/chat', json=payload).status_code == 403
    assert client.post('/api/me/shelf/bremen-musicians').status_code == 200
    response = client.post('/api/chat', json=payload)
    assert response.status_code == 200
    with sqlite3.connect(app.state.conversation_logs.path) as db:
        rows = db.execute('SELECT role,content FROM messages ORDER BY id').fetchall()
    assert rows == [('user', payload['question'])] + [
        (reply['role'], reply['content']) for reply in response.json()['replies']]
    assert client.get('/api/conversation-logs').status_code == 404


def test_dialogue_collection_can_be_paused_explicitly(client, monkeypatch):
    from server.app import app
    monkeypatch.setenv('CONVERSATION_LOG_ENABLED', '0')
    client.post('/api/auth/signup', json={'username': 'no-log-reader',
        'password': 'NoLogReader!2026', 'nickname': '독자'})
    client.post('/api/me/shelf/bremen-musicians')
    result = client.post('/api/chat', json={'book_id': 'bremen-musicians',
        'chapter': 1, 'question': '안녕?', 'personas': ['donkey']})
    assert result.status_code == 200
    with sqlite3.connect(app.state.conversation_logs.path) as db:
        assert db.execute('SELECT count(*) FROM messages').fetchone()[0] == 0
