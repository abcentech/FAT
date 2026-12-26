/** Makes _site/, the only thing GitHub Pages serves: the app page and a robots.txt, nothing else from the repository. */
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {FAMILY_FILE, lockedProblems} from './check-private.mjs';

const read = path => readFileSync(path, 'utf8');

/** Puts in the phrase words and, once there is one, the locked family file. Neither can run as code. */
export function sitePage({html = read('index.html'), words = read('words/simple-words.txt'), family = existsSync(FAMILY_FILE) ? read(FAMILY_FILE) : ''} = {}) {
  if (!/^([a-z]+\n)+$/.test(words)) throw Error('The word list holds something other than words.');
  if (family && lockedProblems(family).length) throw Error('The family file is not safely locked: ' + lockedProblems(family).join(', '));
  const data = `<script type="text/plain" id="phraseWords">${words}</script>` + (family ? `<script type="application/json" id="familyFile">${family.trim()}</script>` : '');
  const script = html.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
  const hash = createHash('sha256').update(script).digest('base64');
  // Only this exact script may run, and the page may not contact any server.
  const policy = `default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'`;
  return html.replace('<!--site-data-->', () => data)
    .replace('<meta charset="utf-8">', () => `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}">`);
}

if (process.argv[1]?.endsWith('build.mjs')) {
  const page = sitePage();
  rmSync('_site', {recursive: true, force: true});
  mkdirSync('_site');
  writeFileSync('_site/index.html', page);
  writeFileSync('_site/robots.txt', 'User-agent: *\nDisallow: /\n');
  console.log('Built _site/' + (page.includes('id="familyFile"') ? ' with the locked family file' : ' with no family file'));
}
