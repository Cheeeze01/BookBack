"""Regression coverage for the dog-poop edition and current catalog."""
import json
import unittest
from pathlib import Path
from server.catalog import BookPayload

ROOT=Path(__file__).resolve().parents[1]


class DogBookTests(unittest.TestCase):
    def test_published_metadata_chapters_and_assets(self):
        book=json.loads((ROOT/'data/books/dog-poop.json').read_text(encoding='utf-8'))
        BookPayload.model_validate(book)
        self.assertEqual(book['readingLevel'],3)
        self.assertEqual(len(book['chapters']),4)
        self.assertEqual(len(book['activities']),4)
        self.assertEqual(set(book['personas']),{'poop','soil','hen','dandelion'})
        self.assertEqual([a['persona'] for a in book['activities']],
                         ['강아지똥','흙덩이','엄마 닭','민들레'])
        self.assertNotIn('괴롬이',' '.join(p for c in book['chapters'] for p in c['paragraphs']))
        assets=list((ROOT/'web/assets/dog-poop').glob('*.webp'))
        self.assertEqual(len(assets),17)
        self.assertTrue(all(p.stat().st_size>1000 for p in assets))
        catalog=json.loads((ROOT/'data/catalog.json').read_text(encoding='utf-8'))
        self.assertEqual(len(catalog),6)
        self.assertEqual({b['id']:b['readingLevel'] for b in catalog},
                         {'little-prince':5,'bremen-musicians':1,'giving-tree':3,'dog-poop':3,'moon-lost-smile':2,'prince-and-swallow':4})


if __name__=='__main__':
    unittest.main()
