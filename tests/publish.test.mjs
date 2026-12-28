import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {problems, FAMILY_FILE, lockedProblems} from '../scripts/check-private.mjs';
import {siteFiles, onlineAddress, ASSETS} from '../scripts/build.mjs';
import * as core from '../src/core.mjs';

const words = readFileSync('words/simple-words.txt', 'utf8').trim().split('\n');
const record = core.clean({id: 'FAT-SAMPLE-9', title: 'Fictional title', author: 'Fictional Person', originalText: 'Fictional words.', submittedDate: '2020', category: 'Family'});
const locked = await core.sealFamily([record], core.pickWords(words), words);
const files = siteFiles({family: locked, online: ''}), page = files['index.html'], folder = page.match(/a\/[0-9a-f]{16}/)[0];

test('family records are refused, locked or not', () => {
  assert.ok(problems('FAT_PRIVATE_2010.json', '{}').length);
  assert.ok(problems('data/2010.json', '{"originalText": "We give thanks"}').length);
  assert.ok(problems('data/backup.json', '{"ciphertext":"abc"}').length);
  assert.ok(problems('notes.md', 'write to someone' + '@' + 'family.org').length);
  assert.ok(problems('photos/reunion.jpg', '').length);
  assert.ok(problems('other.svg', '').length);
  assert.deepEqual(problems('README.md', 'The testimonies stay private.'), []);
});
test('the only sample record says it is fictional', () => {
  for (const x of JSON.parse(readFileSync('data/EXAMPLE_FORMAT.json', 'utf8')).testimonies) assert.match(x.originalText, /fictional/);
});
test('only named files are published', () => {
  assert.deepEqual(Object.keys(files).sort(), ['index.html', 'robots.txt', `${folder}/src/family.mjs`, ...ASSETS.map(p => `${folder}/${p}`)].sort());
});
test('every file the page and its code ask for is there', () => {
  for (const [, path] of page.matchAll(/(?:href|src)="([^"#]+)"/g)) assert.ok(files[path], path);
  for (const path of ASSETS.filter(p => p.endsWith('.mjs'))) for (const [, to] of String(files[`${folder}/${path}`]).matchAll(/(?:from|import\()\s*'\.\/([\w.]+)'/g)) assert.ok(files[`${folder}/src/${to}`], `${path} asks for ${to}`);
});
test('until there is a shared database the page may not contact any server, run inline code or be listed', () => {
  assert.match(page, /default-src 'none'/);
  assert.doesNotMatch(page.replace(/(<script type="text\/plain"[^>]*>)[^<]*/, '$1'), /connect-src|unsafe/);
  assert.match(page, /noindex/);
  assert.doesNotMatch(page, / on\w+=| style="/);
  for (const [, attrs] of page.matchAll(/<script([^>]*)>/g)) assert.match(attrs, /type="(application\/json|text\/plain)"|src="a\//);
  for (const p of ASSETS) if (/\.(mjs|css)$/.test(p) && p !== 'src/account.mjs') assert.doesNotMatch(readFileSync(p, 'utf8'), /\bfetch\(|XMLHttpRequest|WebSocket|sendBeacon|https?:\/\/(?!\/)[\w.-]+\.\w+/, p);
});
test('the family file goes out only when it is locked, and its version is on the page', () => {
  assert.equal(files[`${folder}/src/family.mjs`], `export default ${JSON.stringify(locked)};\n`);
  assert.match(page, /"family":"[0-9a-f]{16}"/);
  assert.throws(() => siteFiles({family: '{"testimonies":[]}'}), /not safely locked/);
  assert.throws(() => siteFiles({words: 'good\n</script>\n', family: ''}), /word list/);
  const none = siteFiles({family: ''});
  assert.ok(!Object.keys(none).some(p => p.includes('family')));
  assert.match(none['index.html'], /"family":""/);
});
test('the family file in this repository is locked', {skip: !existsSync(FAMILY_FILE)}, () => assert.deepEqual(lockedProblems(readFileSync(FAMILY_FILE, 'utf8').trim()), []));
test('with a shared database the page may contact that one address and no other', () => {
  const on = siteFiles({family: locked, online: 'https://family.example.workers.dev'})['index.html'];
  assert.match(on, /connect-src https:\/\/family\.example\.workers\.dev"/);
  assert.equal(onlineAddress('{"address":"https://a-b.c-d.workers.dev","signin":true}'), 'https://a-b.c-d.workers.dev');
  assert.equal(onlineAddress('{"address":"https://a-b.c-d.workers.dev"}'), '');
  for (const bad of ['http://a.b.workers.dev', 'https://workers.dev.evil.example', 'https://a.b.workers.dev/x', 'https://a.workers.dev; script-src *', 'https://*.workers.dev']) assert.throws(() => onlineAddress(JSON.stringify({address: bad})), bad);
});
