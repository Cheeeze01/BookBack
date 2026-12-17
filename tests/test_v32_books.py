import pytest

@pytest.mark.parametrize('book_id,level,length,personas', [
    ('moon-lost-smile',2,3,{'star','moon'}),
    ('prince-and-swallow',4,5,{'prince','swallow'}),
])
def test_new_books_are_published_and_indexed(client,shelf_access,book_id,level,length,personas):
    shelf_access(client,book_id)
    book=next(b for b in client.get('/api/catalog').json()['books'] if b['id']==book_id)
    assert (book['readingLevel'],len(book['chapters']),len(book['activities']))==(level,length,length)
    assert set(book['personas'])==personas
    assert client.get('/'+book['coverImage']).status_code==200
    result=client.get('/api/search',params={'book_id':book_id,'chapter':1,'q':book['chapters'][0]['paragraphs'][0]}).json()
    assert result['sources']
    assert all(s['book_id']==book_id and s['chapter']==1 for s in result['sources'])

def test_quiz_removed_from_accounts_and_api(client,shelf_access):
    shelf_access(client,'moon-lost-smile')
    assert 'reading_level' not in client.get('/api/auth/me').json()['user']
    assert client.get('/api/me/reading-quiz').status_code==404
    assert client.post('/api/me/reading-quiz',json={}).status_code in (404,405)
    assert client.get('/api/me/shelf').json()['book_ids']==['moon-lost-smile']
