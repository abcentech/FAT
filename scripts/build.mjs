/** Makes _site/, the only thing GitHub Pages serves: the app page and a robots.txt, nothing else from the repository. */
import {createHash} from 'node:crypto';
import {mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';

/** Adds a content policy: only this exact script may run, and the page may not contact any server. */
export function sitePage(html = readFileSync('index.html', 'utf8')) {
  const script = html.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
  const hash = createHash('sha256').update(script).digest('base64');
  const policy = `default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'`;
  return html.replace('<meta charset="utf-8">', `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}">`);
}

if (process.argv[1]?.endsWith('build.mjs')) {
  rmSync('_site', {recursive: true, force: true});
  mkdirSync('_site');
  writeFileSync('_site/index.html', sitePage());
  writeFileSync('_site/robots.txt', 'User-agent: *\nDisallow: /\n');
  console.log('Built _site/');
}
