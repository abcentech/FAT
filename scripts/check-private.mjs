/** Stops family records from being committed or published by accident. Run by `npm test` and before every publish. */
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {basename} from 'node:path';

/** Files that show the format with invented records. */
const SAMPLES = /^(data\/EXAMPLE_FORMAT\.json|README\.md|schema\/testimony\.schema\.json|tests\/[\w.-]+\.test\.mjs)$/;
/** The one family file that may be here. It must be locked with the site's own six-word phrase. */
export const FAMILY_FILE = 'shared/family.locked.json';

/** Lists every reason a file is not a sound locked family file. An empty list means nothing in it can be read. */
export function lockedProblems(text) {
  let e;
  try { e = JSON.parse(text); } catch { return ['not a locked file']; }
  if (!e || typeof e !== 'object' || Array.isArray(e)) return ['not a locked file'];
  const found = [];
  if (JSON.stringify(e) !== text.trim()) found.push('repeated or extra content');
  if (Object.keys(e).sort().join() !== 'algorithm,ciphertext,format,iterations,iv,salt') found.push('fields other than the lock itself');
  if (e.format !== 'FAT-Family-v1') found.push('not made with "Make family file"');
  if (e.algorithm !== 'PBKDF2-SHA256+AES-256-GCM' || e.iterations !== 1000000) found.push('weaker lock');
  const bytes = x => { const b = Buffer.from(String(x), 'base64'); return b.toString('base64') === x ? b : Buffer.alloc(0); };
  if (bytes(e.salt).length !== 16 || bytes(e.iv).length !== 12) found.push('bad salt or nonce');
  const body = bytes(e.ciphertext);
  if (body.length < 65552 || (body.length - 16) % 65536) found.push('wrong size');
  // Locked bytes look random: every value turns up about equally often.
  const counts = new Array(256).fill(0);
  for (const b of body) counts[b]++;
  const even = body.length / 256;
  if (!body.length || counts.reduce((sum, n) => sum + (n - even) ** 2 / even, 0) > 400) found.push('readable content');
  return found;
}

export function problems(path, text) {
  if (path === FAMILY_FILE) return lockedProblems(text);
  const found = [];
  if (/^FAT_PRIVATE|^FAT-(archive|encrypted)-/i.test(basename(path))) found.push('private archive file name');
  if (/\.(docx?|xlsx?|pdf|csv|eml|mbox|jpe?g|png|heic|mp3|m4a|mp4|wav|zip)$/i.test(path)) found.push('document, photo or recording');
  if (!/(^|\/)\.gitignore$|\.(html|css|mjs|md|json|yml)$/.test(path) && !['words/simple-words.txt', 'icon.svg', 'fonts/fraunces.woff2'].includes(path)) found.push('a kind of file this site does not use');
  const flat = text.replace(/\0/g, '').replace(/\\+"/g, '"');
  if (!SAMPLES.test(path) && /"(originalText|testimonies|people|aka)"\s*:\s*["[]/.test(flat)) found.push('testimony records');
  if (!SAMPLES.test(path) && /"ciphertext"\s*:/.test(flat)) found.push('locked file in the wrong place');
  if (/[\w.+-]+@(?!example\.)[\w-]+\.[a-z]{2,}/i.test(text)) found.push('email address');
  if (/(docs|drive)\.google\.com\/(?!\.\.\.)[\w-]|mail\.google\.com/i.test(text)) found.push('family Drive or Gmail link');
  return found;
}

if (process.argv[1]?.endsWith('check-private.mjs')) {
  const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {encoding: 'utf8'}).split('\n').filter(Boolean);
  const bad = files.flatMap(path => problems(path, readFileSync(path, 'latin1')).map(why => `${path}: ${why}`));
  if (bad.length) { console.error('Do not publish. Private material found:\n' + bad.join('\n')); process.exit(1); }
  console.log(`${files.length} files checked, no family records found.`);
}
