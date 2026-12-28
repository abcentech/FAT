/** Makes _site/, the only thing GitHub Pages serves. It copies named files only, so nothing else in the repository is published. */
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {FAMILY_FILE, lockedProblems} from './check-private.mjs';

const read = path => readFileSync(path, 'utf8');
export const ASSETS = ['app.css', 'icon.svg', 'fonts/fraunces.woff2', 'src/app.mjs', 'src/core.mjs', 'src/db.mjs', 'src/account.mjs', 'src/scene.mjs', 'src/tree.mjs'];
export const ONLINE_FILE = 'shared/online.json';
/** Only this site's own files may run. The page may contact no server except the family's own database, when there is one. */
export const POLICY = "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'";
/** The one service the page may contact, once signing in by email is switched on. */
export function onlineAddress(text) {
  const {address = '', signin = false} = JSON.parse(text);
  if (address && !/^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)?\.workers\.dev$/.test(address)) throw Error('The online database address is not one this site accepts.');
  return signin ? address : '';
}
const hash = (...parts) => { const h = createHash('sha256'); for (const p of parts) h.update(p); return h.digest('hex').slice(0, 16); };

/** Returns every published file as path → contents. */
export function siteFiles({words = read('words/simple-words.txt'), family = existsSync(FAMILY_FILE) ? read(FAMILY_FILE).trim() : '', online = existsSync(ONLINE_FILE) ? onlineAddress(read(ONLINE_FILE)) : ''} = {}) {
  if (!/^([a-z]+\n)+$/.test(words)) throw Error('The word list holds something other than words.');
  const problems = family ? lockedProblems(family) : [];
  if (problems.length) throw Error('The family file is not safely locked: ' + problems.join(', '));
  const files = {}, version = family ? hash(family) : '';
  // Files sit in a folder named after their contents, so a phone never mixes an old page with new code.
  const folder = 'a/' + hash(...ASSETS.map(p => readFileSync(p)), version);
  for (const path of ASSETS) files[`${folder}/${path}`] = readFileSync(path);
  if (family) files[`${folder}/src/family.mjs`] = `export default ${JSON.stringify(family)};\n`;
  let page = read('index.html').replace(/(href|src)="(app\.css|icon\.svg|fonts\/[\w.]+|src\/[\w.]+)"/g, (_, a, p) => `${a}="${folder}/${p}"`);
  page = page.replace('<meta charset="utf-8">', () => `<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="${POLICY}${online && `; connect-src ${online}`}">`)
    .replace('<!--site-data-->', () => `<script type="application/json" id="site">${JSON.stringify({family: version, online})}</script>\n<script type="text/plain" id="phraseWords">${words}</script>`);
  files['index.html'] = page;
  files['robots.txt'] = 'User-agent: *\nDisallow: /\n';
  return files;
}
export function writeSite(files, to = '_site') {
  rmSync(to, {recursive: true, force: true});
  for (const [path, data] of Object.entries(files)) { mkdirSync(dirname(join(to, path)), {recursive: true}); writeFileSync(join(to, path), data); }
}

if (process.argv[1]?.endsWith('build.mjs')) {
  const files = siteFiles();
  writeSite(files);
  console.log(`Built _site/ ${Object.keys(files).some(p => p.endsWith('family.mjs')) ? 'with the locked family file' : 'with no family file'}`);
}
