import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {problems} from '../scripts/check-private.mjs';
import {sitePage} from '../scripts/build.mjs';

test('family records are refused, locked or not', () => {
  assert.ok(problems('FAT_PRIVATE_2010.json', '{}').length);
  assert.ok(problems('data/2010.json', '{"originalText": "We give thanks"}').length);
  assert.ok(problems('data/backup.json', '{"ciphertext":"abc"}').length);
  assert.ok(problems('notes.md', 'write to someone' + '@' + 'family.org').length);
  assert.ok(problems('photos/reunion.jpg', '').length);
  assert.deepEqual(problems('README.md', 'The testimonies stay private.'), []);
});
test('the only sample record says it is fictional', () => {
  const sample = JSON.parse(readFileSync('data/EXAMPLE_FORMAT.json', 'utf8'));
  for (const x of sample.testimonies) assert.match(x.originalText, /fictional/);
});
test('the published page may not contact any server', () => {
  const page = sitePage();
  assert.match(page, /default-src 'none'/);
  assert.doesNotMatch(page, /connect-src/);
  assert.match(page, /noindex/);
});
