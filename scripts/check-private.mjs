/** Stops family records from being committed or published by accident. Run by `npm test` and before every publish. */
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {basename} from 'node:path';

const ALLOWED = new Set(['data/EXAMPLE_FORMAT.json']);
export function problems(path, text) {
  const found = [];
  if (/^FAT_PRIVATE|^FAT-(archive|encrypted)-/i.test(basename(path))) found.push('private archive file name');
  if (/\.(docx?|xlsx?|pdf|csv|eml|mbox|jpe?g|png|heic|mp3|m4a|mp4|wav|zip)$/i.test(path)) found.push('document, photo or recording');
  if (/\.json$/i.test(path) && !ALLOWED.has(path) && /"originalText"\s*:\s*"/.test(text)) found.push('testimony records');
  if (/\.json$/i.test(path) && /"ciphertext"\s*:/.test(text)) found.push('encrypted backup (keep these out too)');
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
