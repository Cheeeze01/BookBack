import json
from pathlib import Path

from fastapi.testclient import TestClient
from server.app import app
from server.catalog import BookPayload


ROOT = Path(__file__).resolve().parents[1]
BOOK = json.loads((ROOT / 'data/books/giving-tree.json').read_text(encoding='utf-8'))


def test_giving_tree_has_five_matching_chapters_and_activities():
    valid = BookPayload.model_validate(BOOK)
    assert len(valid.chapters) == len(valid.activities) == 5
    assert (valid.gradeMin, valid.gradeMax) == (3, 4)
    assert set(valid.personas) == {'tree', 'boy'}
    assert [item['chapter'] for item in BOOK['activities']] == [1, 2, 3, 4, 5]
    assert BOOK['activities'][0]['question'] == '나무와 나는 함께 무엇을 하며 놀았을까?'
    assert [a['persona'] for a in BOOK['activities']] == ['소년', '소년', '나무', '나무', '나무']
    assert BOOK['activities'][4]['question'].endswith('왜 행복했을까?')
    assert next(b for b in json.loads((ROOT/'data/catalog.json').read_text(encoding='utf-8'))
                if b['id'] == BOOK['id']) == BOOK
    for chapter in range(1, 6):
        assert (ROOT/f'web/assets/giving-tree/chapter-{chapter}-v23.png').is_file()
    assert (ROOT/'web/assets/giving-tree/cover.png').is_file()


def test_giving_tree_is_shelf_gated_and_discussion_uses_its_own_text(client):
    payload = {'book_id': 'giving-tree', 'chapter': 2,
               'question': '소년은 왜 사과를 가져갔어?', 'personas': ['tree', 'boy']}
    client.post('/api/auth/signup', json={'username': 'tree-reader',
        'password': 'TreeReader!2026', 'nickname': '나무 친구'})
    assert client.post('/api/chat', json=payload).status_code == 403
    assert client.post('/api/me/shelf/giving-tree').status_code == 200
    response = client.post('/api/chat', json=payload)
    assert response.status_code == 200
    result = response.json()
    assert [r['name'] for r in result['replies']] == ['나무', '소년']
    assert all(s['book_id'] == 'giving-tree' and s['chapter'] <= 2 for s in result['sources'])
    assert client.post('/api/chat', json={**payload, 'chapter': 6}).status_code == 422
