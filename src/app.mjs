/** The page: what is on screen, what each button does, and which archive is open. */
import * as core from './core.mjs';
import {openDatabase} from './db.mjs';
import {onlineDatabase, familyKeys, ownerToken, isOnlineId, newDeviceSecret, removerFor} from './online.mjs';
import {createScene} from './scene.mjs';

const $ = id => document.getElementById(id);
const el = (tag, cls, text) => { const x = document.createElement(tag); if (cls) x.className = cls; if (text !== undefined) x.textContent = text; return x; };
const OLD_VAULT = 'FAT_ENCRYPTED_VAULT_V2'; // where the page before this one kept a personal archive
const HUES = [30, 332, 262, 196, 292, 12, 222, 318, 174, 246, 352, 44];
const PAGE = 30;

const words = ($('phraseWords')?.textContent || '').trim().split(/\s+/).filter(Boolean);
const site = JSON.parse($('site')?.textContent || '{}');
const readFamilyFile = async () => {
  try { return (await import('./family.mjs')).default; }
  catch { throw Error('The family archive did not load. Check your connection, reload this page and try again.'); }
};

let db = null, scene = null, archive = null, turn = 0, busy = false;
let view = {person: null, query: '', year: '', category: '', shown: PAGE, hits: []}, familyScroll = 0, reading = -1, readingId = '';

// ---------- small helpers ----------

function notice(text) {
  const t = $('toast');
  ([...document.querySelectorAll('dialog[open]')].pop() || document.body).append(t);
  t.textContent = text; t.classList.remove('on'); void t.offsetWidth; t.classList.add('on');
  clearTimeout(notice.timer); notice.timer = setTimeout(() => t.classList.remove('on'), Math.max(4200, text.length * 62));
}
const many = (n, one = 'testimony', more = 'testimonies') => `${n.toLocaleString('en')} ${n === 1 ? one : more}`;
const say = err => notice(err?.message || 'Something went wrong. Please try again.');
const wait = ms => new Promise(ok => setTimeout(ok, ms));
const calm = () => !scene;
function download(name, data) {
  const url = URL.createObjectURL(new Blob([data], {type: 'application/json'})), a = el('a');
  a.href = url; a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
}
function options(select, items, all) {
  const had = select.value;
  select.replaceChildren(...(all ? [new Option(all, '')] : []), ...items.map(x => new Option(x, x)));
  if (items.includes(had)) select.value = had;
}

// ---------- the three places: gate, family, person ----------

function show(place) {
  document.body.classList.toggle('at-gate', place === 'gate');
  for (const id of ['gate', 'family', 'person']) { $(id).hidden = id !== place; $(id).classList.remove('leaving', 'arrive'); }
  $(place).classList.add('arrive');
}
function placeOrb() {
  if ($('gate').hidden) return;
  const r = $('orb').getBoundingClientRect();
  scene?.moveGate(r.left + r.width / 2, r.top + r.height / 2, r.width / 2);
}
function toGate() {
  show('gate');
  $('gateForm').hidden = !site.family;
  scrollTo(0, 0);
  const r = $('orb').getBoundingClientRect();
  scene?.clear(); scene?.gate(r.left + r.width / 2, r.top + r.height / 2, r.width / 2);
}

/** Shows an opened archive. `fresh` plays the bubble bursting and everyone floating out. */
function present(next, {fresh = false} = {}) {
  archive = {...next, everyone: core.peopleIn(next.records, next.people)};
  archive.index = core.buildIndex(archive.records, archive.everyone);
  $('familyTitle').textContent = archive.kind === 'own' ? 'My archive' : 'Our family';
  $('familyCount').textContent = archive.records.length ? `${many(archive.records.length)}. Tap a bubble to read.` : '';
  $('empty').hidden = !!archive.records.length; $('searchAll').hidden = !archive.records.length;
  $('follow').hidden = archive.kind !== 'own'; $('addHere').hidden = !shared.open;
  $('names').replaceChildren(...archive.everyone.map(p => new Option(p.name)));
  drawFamily(fresh);
  if (view.person === null) return;
  // Someone is being read: stay with them, now with the newest records.
  if (view.person && !archive.everyone.some(p => p.name === view.person)) return leavePerson();
  fillPerson();
}

let drawn = '';
const bubbles = [], ruler = document.createElement('canvas').getContext('2d');
/** The largest size at which a name fits inside its bubble without breaking a word. */
function nameSize(name, d) {
  ruler.font = '620 100px Fraunces, Georgia, serif';
  const parts = name.replace(/-/g, '- ').split(' '), width = t => ruler.measureText(t).width / 100;
  for (let f = 25; f > 12; f -= .5) {
    let lines = 1, line = '';
    for (const w of parts) { const next = line ? line + (line.endsWith('-') ? '' : ' ') + w : w; if (line && width(next) * f > d * .77) { lines++; line = w; } else line = next; }
    if (Math.max(...parts.map(width)) * f <= d * .77 && lines * f * 1.08 + 20 <= d * (lines > 3 ? .8 : .7)) return f;
  }
  return 12;
}
function drawFamily(fresh) {
  const now = archive.everyone.map(p => p.group + '|' + p.name).join('\n');
  if (!fresh && now === drawn && bubbles.length === archive.everyone.length) {
    // The same people, so only the numbers change and nobody jumps.
    archive.everyone.forEach((p, i) => { bubbles[i].b.lastChild.textContent = many(p.count); });
    return;
  }
  drawn = now;
  const groups = new Map();
  archive.everyone.forEach((p, i) => { if (!groups.has(p.group)) groups.set(p.group, []); groups.get(p.group).push({p, i}); });
  bubbles.length = 0;
  $('groups').replaceChildren(...[...groups].map(([title, members]) => {
    const box = el('div', 'group'), ul = el('ul');
    if (title) box.append(el('h3', '', title));
    for (const {p, i} of members) {
      const li = el('li'), b = el('button', 'bubble'), hue = HUES[i % HUES.length];
      const d = Math.round(Math.min(164, 122 + 5.5 * Math.log2(p.count + 1) + (members.length <= 2 ? 14 : 0)));
      li.style.setProperty('--d', d + 'px'); li.style.setProperty('--h', hue); li.style.setProperty('--f', nameSize(p.name, d) + 'px');
      b.type = 'button'; b.append(el('b', '', p.name), el('span', '', many(p.count)));
      if (p.also) b.title = p.also;
      const n = bubbles.push({li, b, r: d / 2, hue, seed: (i * .618034 + .11) % 1, name: p.name}) - 1;
      b.addEventListener('click', () => enterPerson(p.name, n));
      b.addEventListener('pointerdown', () => scene?.press(n, true));
      for (const e of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(e, () => scene?.press(n, false));
      b.addEventListener('focus', () => { if (scene && b.matches(':focus-visible')) li.scrollIntoView({block: 'center', behavior: 'smooth'}); });
      const layer = el('div', 'layer'); layer.append(b); li.append(layer); ul.append(li);
    }
    box.append(ul); return box;
  }));
  if (!scene) return;
  scene.people(bubbles.map(x => ({r: x.r, hue: x.hue, seed: x.seed, place: (px, py, s, a) => {
    const seen = a > .03 && py > -x.r * 1.5 && py < innerHeight + x.r * 1.5;
    if (seen !== x.seen) { x.seen = seen; x.b.style.opacity = seen ? 1 : 0; x.b.style.pointerEvents = seen ? '' : 'none'; }
    if (!seen) return;
    x.b.style.transform = `translate3d(${(px - x.r).toFixed(1)}px,${(py - x.r).toFixed(1)}px,0) scale(${s.toFixed(3)})`;
    if (a !== x.a) { x.a = a; x.b.style.opacity = a.toFixed(2); }
  }})), {burstOut: fresh});
  if (view.person !== null) scene.dive(bubbles.findIndex(x => x.name === view.person));
  measure();
}
/** Tells the scene where each bubble rests on the page. */
function measure() {
  placeOrb();
  if (!scene || !archive || $('family').hidden) return;
  scene.layout(bubbles.map(x => { const r = x.li.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2 + scrollY, x.r]; }), document.documentElement.scrollHeight);
  scene.scroll(scrollY);
}

/* The phone's Back button comes back to the family instead of leaving and locking. The address never holds a name. */
function enterPerson(name, n) {
  if (view.person !== null) return;
  if (!history.state?.person) history.pushState({person: true}, '');
  familyScroll = scrollY;
  view = {person: name, query: '', year: '', category: '', shown: PAGE, hits: []};
  $('query').value = '';
  scene?.dive(n ?? -1);
  const mine = turn; $('family').classList.add('leaving');
  setTimeout(() => { if (mine !== turn || view.person !== name) return; show('person'); scrollTo(0, 0); fillPerson(); $('personName').focus({preventScroll: true}); }, calm() ? 0 : 430);
}
function leavePerson() {
  if (view.person === null) return;
  const back = bubbles.find(x => x.name === view.person);
  view.person = null;
  if ($('reader').open) $('reader').close();
  $('cards').replaceChildren(); $('personName').textContent = $('personAlso').textContent = '';
  show('family'); scrollTo(0, familyScroll); measure(); scene?.surface();
  back?.b.focus({preventScroll: true});
}
const goBack = () => history.state?.person ? history.back() : leavePerson();

function fillPerson() {
  const p = archive.everyone.find(x => x.name === view.person);
  $('personName').textContent = p ? p.name : 'Everyone';
  $('personAlso').textContent = p?.also || '';
  options($('category'), archive.index.categories(view.person), 'All kinds'); view.category = $('category').value;
  const years = archive.index.years(view.person);
  if (!years.some(([y]) => y === view.year)) view.year = '';
  $('years').replaceChildren(...[['', years.reduce((n, y) => n + y[1], 0)], ...years].map(([y, n]) => {
    const b = el('button', '', y || 'All'); b.type = 'button'; b.append(el('small', '', String(n)));
    b.setAttribute('aria-pressed', String(view.year === y));
    b.addEventListener('click', () => { view.year = y; view.shown = PAGE; for (const c of $('years').children) c.setAttribute('aria-pressed', String(c === b)); list(); });
    return b;
  }));
  list();
}
function list() {
  view.hits = archive.index.find(view);
  if (readingId) placeReader(view.hits.findIndex(x => x.id === readingId));
  const narrowed = view.query || view.year || view.category;
  $('count').textContent = many(view.hits.length) + (narrowed ? ' found' : '');
  $('cards').replaceChildren(...view.hits.slice(0, view.shown).map(card));
  if (!view.hits.length) $('cards').append(el('li', 'none', 'Nothing matches. Try other words or another year.'));
  $('more').hidden = view.hits.length <= view.shown;
}
function card(x, i) {
  const li = el('li'), b = el('button', 'card'); b.type = 'button';
  li.style.setProperty('--i', Math.min(i % PAGE, 7));
  const who = view.person && x.author === view.person ? '' : ' · ' + x.author;
  b.append(el('p', 'meta', core.dateLabel(x) + who), el('h3', '', x.title), el('p', '', x.originalText.trim().slice(0, 260)));
  b.addEventListener('click', e => read(i, e)); li.append(b); return li;
}
$('more').addEventListener('click', () => {
  const at = view.shown; view.shown += PAGE;
  $('cards').append(...view.hits.slice(at, view.shown).map((x, i) => card(x, at + i)));
  $('more').hidden = view.hits.length <= view.shown;
});
if (globalThis.IntersectionObserver) new IntersectionObserver(e => { if (e[0].isIntersecting && !$('more').hidden) $('more').click(); }, {rootMargin: '700px'}).observe($('more'));

// ---------- reading ----------

/** The list can change while someone reads, when another tab saves. The open testimony stays the same one. */
function placeReader(i) {
  reading = i;
  $('readPlace').textContent = i < 0 ? '' : `${i + 1} of ${view.hits.length}`;
  $('prev').disabled = i <= 0; $('next').disabled = i < 0 || i === view.hits.length - 1;
}

function read(i, e) {
  const x = view.hits[i]; if (!x) return;
  if (x.id !== readingId) $('followForm').reset();
  readingId = x.id;
  $('readMeta').textContent = [x.category, x.recordType === 'compilation' ? 'Several testimonies' : ''].filter(Boolean).join(' · ');
  $('readTitle').textContent = x.title; $('readWho').textContent = `${x.author}, ${core.dateLabel(x)}`;
  $('readText').textContent = x.originalText; placeReader(i);
  $('takeOut').hidden = !(shared.open && isOnlineId(x.id));
  const more = $('readMore'); more.replaceChildren();
  if (x.followups.length) { more.append(el('h3', '', 'What happened next')); for (const f of x.followups) { const box = el('div', 'later'); box.append(el('b', '', `${f.author || 'Family'}, ${core.readableDate(f.date)}`), el('p', '', f.text)); more.append(box); } }
  if (x.scriptures) more.append(el('p', '', 'Scriptures: ' + x.scriptures));
  const link = (url, text) => { const a = el('a', '', text); a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer'; more.append(a); };
  for (const m of x.media) if (m.url) link(m.url, ({image: 'Photo: ', audio: 'Audio: ', document: 'Document: '})[m.type] + m.name);
  if (x.sourceUrl) link(x.sourceUrl, 'Open where this was first written');
  more.append(el('p', 'note', `Written down: ${core.readableDate(x.submittedDate)}.` + (x.notes ? `\nArchive note, not part of the testimony: ${x.notes}` : '')));
  const d = $('reader');
  if (!d.open) { const r = e?.currentTarget?.getBoundingClientRect?.(); d.style.setProperty('--x', `${e?.clientX || (r ? r.left + r.width / 2 : innerWidth / 2)}px`); d.style.setProperty('--y', `${e?.clientY || (r ? r.top + r.height / 2 : innerHeight / 2)}px`); d.showModal(); }
  $('readScroll').scrollTop = 0; $('readTitle').focus({preventScroll: true});
}
$('prev').addEventListener('click', () => read(reading - 1)); $('next').addEventListener('click', () => read(reading + 1));
function emptyReader() { for (const id of ['readMeta', 'readTitle', 'readWho', 'readText', 'readPlace', 'readMore']) $(id).replaceChildren(); reading = -1; readingId = ''; }
$('reader').addEventListener('close', emptyReader);
// The sky slows down behind any open sheet, to save the battery.
new MutationObserver(() => scene?.rest(!!document.querySelector('dialog[open]'))).observe(document.body, {subtree: true, attributes: true, attributeFilter: ['open']});
$('reader').addEventListener('keydown', e => { if (e.key === 'ArrowRight' && !$('next').disabled) $('next').click(); if (e.key === 'ArrowLeft' && !$('prev').disabled) $('prev').click(); });

// ---------- locking and the family phrase ----------

function lockAll(message) {
  turn++; archive = null; Object.assign(shared, {keys: null, open: false, base: null, added: [], last: 0, pending: null}); reading = -1; familyScroll = 0; view = {person: null, query: '', year: '', category: '', shown: PAGE, hits: []};
  for (const d of document.querySelectorAll('dialog[open]')) d.close();
  for (const f of document.forms) f.reset();
  for (const id of ['groups', 'cards', 'years', 'names', 'category', 'personName', 'personAlso', 'count', 'familyCount']) $(id).replaceChildren();
  $('query').value = ''; bubbles.length = 0; drawn = ''; emptyReader(); typed(); toGate();
  if (message) notice(message);
}
/** Lights one small bubble for each phrase word as it is typed. */
function typed() {
  const got = core.tidyPhrase($('phrase').value).split(' ').filter(Boolean), done = /\s$/.test($('phrase').value) ? got : got.slice(0, -1);
  const good = done.filter(w => words.includes(w)).length + (got.length > done.length && words.includes(got.at(-1)) ? 1 : 0);
  scene?.words(Math.min(core.PHRASE_WORDS, good));
  $('phraseHelp').textContent = got.length ? (got.length > 6 ? `That is ${got.length} words. The phrase has six.` : `${Math.min(6, good)} of 6 words`) : 'Capitals and extra spaces don’t matter.';
}
$('phrase').addEventListener('input', typed);

/** Uses the locked copy on this device when it is the newest one. Otherwise it reads the site's file and stores it. */
async function openFamilyArchive(phrase) {
  const secret = core.tidyPhrase(phrase);
  const head = await db?.info('family').catch(() => null);
  if (head?.version === site.family) try {
    const saved = await (await db.open('family', secret)).load();
    return {records: saved.records, people: saved.people};
  } catch { /* wrong words, or a damaged copy: the site's own file decides */ }
  const opened = await core.openFamily(await readFamilyFile(), secret);
  db?.replace('family', {...opened, iterations: core.FAMILY_ROUNDS, version: site.family}).then(storeText, () => {});
  return opened;
}
$('gateForm').addEventListener('submit', async e => {
  e.preventDefault();
  const phrase = $('phrase').value, problem = core.phraseProblem(phrase, words), go = $('phraseGo');
  if (problem) { scene?.refuse(); notice(problem); return; }
  if (busy) return;
  busy = true; go.disabled = true; go.textContent = 'Opening…'; $('phrase').blur(); scene?.working(true);
  const mine = turn, began = performance.now();
  try {
    const opened = await openFamilyArchive(phrase);
    if (scene) await wait(Math.max(0, 1150 - (performance.now() - began)));
    if (mine !== turn) return;
    $('phrase').value = '';
    shared.base = {records: opened.records, people: opened.people};
    await reveal({kind: 'family', ...shared.base});
    if (site.online) joinOnline(core.tidyPhrase(phrase));
  } catch (err) {
    if (mine !== turn) return;
    scene?.refuse(); core.wrongSecret(err) ? notice('Those words don’t open the archive. Check each word and its order.') : say(err);
  } finally { busy = false; go.disabled = false; go.textContent = 'Open'; if (mine !== turn || !archive) scene?.working(false); }
});
async function reveal(next) {
  const mine = ++turn;
  if (scene && !$('gate').hidden) { $('gate').classList.add('leaving'); scene.release(); await wait(260); if (mine !== turn) return; }
  show('family'); scrollTo(0, 0); present(next, {fresh: true}); measure();
}

// ---------- what relatives add ----------

const online = site.online ? onlineDatabase(site.online) : null;
const shared = {keys: null, open: false, base: null, added: []};
function deviceSecret() {
  let s = null; try { s = localStorage.getItem('FAT_DEVICE'); if (!s) { s = newDeviceSecret(); localStorage.setItem('FAT_DEVICE', s); } } catch { s ||= deviceSecret.once ||= newDeviceSecret(); }
  return s;
}
function showShared() {
  const known = new Set(shared.base.records.map(x => x.id));
  present({kind: 'family', people: shared.base.people, records: [...shared.base.records, ...shared.added.filter(x => !known.has(x.id))]});
}
/** Runs after the family is on screen: first what this phone last saw, then what is new. */
async function joinOnline(phrase) {
  const mine = turn;
  try {
    const keys = await familyKeys(phrase, site.online);
    if (mine !== turn) return;
    shared.keys = keys;
    const kept = await db?.open('online', '', keys.key).then(s => s?.load()).catch(() => null);
    if (mine !== turn) return;
    shared.added = kept?.records || []; shared.last = Number(kept?.version) || 0;
    if (shared.added.length) showShared();
    if (!await online.ready()) return;
    await catchUp();
  } catch (err) { if (mine === turn && shared.keys) notice('What relatives added can’t be updated now. ' + err.message); }
}
async function catchUp() {
  const mine = turn, news = await online.news(shared.keys, shared.last);
  if (mine !== turn) return;
  const gone = new Set([...news.gone, ...news.added.map(x => x.id)]);
  shared.added = [...shared.added.filter(x => !gone.has(x.id)), ...news.added]; shared.last = news.last; shared.open = true;
  showShared();
  db?.replace('online', {records: shared.added, people: [], key: shared.keys.key, salt: new Uint8Array(16), iterations: 0, version: String(shared.last)}).catch(() => {});
}
async function removeShared(id) {
  const theirs = await removerFor(deviceSecret(), id), title = view.hits[reading]?.title || '';
  if (!await sure('Remove this testimony?', `“${title}” will be gone for the whole family, on every phone. It can’t be brought back.`, 'Remove it')) return;
  const mine = turn;
  try { await online.remove(shared.keys, id, theirs); }
  catch (err) {
    if (err.status !== 403) throw err;
    const pass = await askSecret('Owner only', 'Another phone added this testimony. Only that phone or the owner of the site can remove it. Type the owner’s passphrase.', 'Remove it');
    if (!pass) return;
    try { await online.remove(shared.keys, id, await ownerToken(pass, site.online)); }
    catch (again) { throw again.status === 403 ? Error('That isn’t the owner’s passphrase. Nothing was removed.') : again; }
  }
  if (mine !== turn) return;
  if ($('reader').open) $('reader').close();
  await catchUp(); notice('Removed for the whole family.');
}
$('setupForm').addEventListener('submit', async e => {
  e.preventDefault();
  const phrase = core.tidyPhrase($('setupWords').value), pass = $('setupOwner').value, problem = core.phraseProblem(phrase, words), go = $('setupGo');
  if (go.disabled) return;
  if (problem) { notice(problem); return; }
  if (pass.length < 12) { notice('Use an owner’s passphrase of at least 12 characters.'); return; }
  if (pass !== $('setupOwner2').value) { notice('The two passphrases are not the same. Type them again.'); return; }
  go.disabled = true; go.textContent = 'Connecting…';
  try {
    if (site.family) try { await core.openFamily(await readFamilyFile(), phrase); } catch (err) { throw core.wrongSecret(err) ? Error('Those aren’t the words that open the site. Check each word and its order.') : err; }
    const [keys, owner] = await Promise.all([familyKeys(phrase, site.online), ownerToken(pass, site.online)]);
    await online.setup(keys.token, owner);
    $('setupForm').reset(); $('setup').close(); if ($('tools').open) $('tools').close();
    if (archive?.kind === 'family' && shared.base) { shared.keys = keys; shared.last = 0; await catchUp(); }
    notice('Connected. Everyone with the six words can now add testimonies.');
  } catch (err) { say(err); } finally { go.disabled = false; go.textContent = 'Connect'; }
});

// ---------- my own archive ----------

const ownSession = () => archive?.kind === 'own' ? archive.session : null;
function oldVault() { try { return localStorage.getItem(OLD_VAULT); } catch { return null; } }
async function ownState() { return {head: await db?.info('own').catch(() => null), old: oldVault()}; }

async function refreshTools() {
  const {head, old} = await ownState(), open = !!ownSession(), exists = !!(head || old);
  $('toolsTitle').textContent = archive ? 'Menu' : 'My own archive';
  $('ownForm').hidden = open; $('ownTools').hidden = !open;
  $('ownHelp').textContent = !db && !old ? 'This browser is not letting the site store anything, so a personal archive can’t be kept here.' : exists ? 'Type your own passphrase to open your own archive, the one you keep on this device.' : 'You can also keep testimonies of your own on this device. Choose a passphrase of 12 characters or more. It can’t be recovered if you lose it.';
  $('own2Field').hidden = exists; $('own2').required = !exists; $('ownGo').textContent = exists ? 'Open my archive' : 'Create my archive'; $('ownGo').disabled = !db && !old;
  $('erase').hidden = !exists || !db; await storeText();
  $('connect').hidden = true;
  if (online) online.ready().then(ready => { $('connect').hidden = ready; }, () => {});
}
async function storeText() {
  const [f, o] = db ? await Promise.all([db.count('family'), db.count('own')]).catch(() => [0, 0]) : [0, 0];
  $('storeText').textContent = f || o ? `${f && o ? 'The family archive and your own archive are' : f ? 'A copy of the family archive is' : 'Your own archive is'} kept here, locked. Nothing can be read without the words.` : 'Nothing is stored here yet.';
  $('forget').hidden = !f;
}

/** Opens or creates the personal archive, and carries over what the earlier page saved. That old copy is left where it is. */
async function openOwn(pass) {
  const {head, old} = await ownState();
  const oldMark = old ? await core.fingerprint(old) : '';
  if (!head && old) {
    const was = await core.openBackup(old, pass), ids = list => JSON.stringify(list.map(r => r.id).sort());
    try {
      const session = await db.replace('own', {...was, legacy: oldMark}, {ifEmpty: true});
      if (session) {
        if (ids((await session.load()).records) !== ids(was.records)) throw Error('Your archive could not be carried over.');
        return {session};
      }
    } catch {
      // No room or no storage here. The earlier copy is untouched, so it still opens, to read and to back up.
      return {session: {...was, readOnly: true, load: async () => was}, warning: 'This phone has no room to save changes. You can read your archive and save a backup.'};
    }
  } else if (!head) {
    const salt = core.random(16);
    const session = await db.replace('own', {records: [], people: [], key: await core.deriveKey(pass, salt, core.OWN_ROUNDS), salt, iterations: core.OWN_ROUNDS}, {ifEmpty: true});
    if (session) { navigator.storage?.persist?.().catch(() => {}); return {session}; }
  }
  // It is here already, or another tab made it a moment ago.
  const session = await db.open('own', pass), now = await session.load();
  let warning = '';
  if (old && now.legacy !== oldMark) {
    // The earlier page saved something after the move. Bring it in too.
    try { const was = await core.openBackup(old, pass); await session.save(all => core.mergeRecords(all, was.records).changed, {people: now.people.length ? null : was.people, legacy: oldMark}); }
    catch (err) { warning = 'Your archive is open, but something saved on the earlier page could not be joined to it. ' + (core.wrongSecret(err) ? 'It has a different passphrase.' : err.message); }
  }
  return {session, warning};
}
$('ownForm').addEventListener('submit', async e => {
  e.preventDefault();
  const pass = $('own1').value, go = $('ownGo');
  if (busy) return;
  if (pass.length < 12) { notice('Use a passphrase of at least 12 characters.'); return; }
  if (!$('own2Field').hidden && pass !== $('own2').value) { notice('The two passphrases are not the same. Type them again.'); return; }
  busy = true; go.disabled = true; const label = go.textContent; go.textContent = 'Opening…'; const mine = turn;
  try {
    const {session, warning} = await openOwn(pass), saved = await session.load();
    if (mine !== turn || !$('tools').open) return;
    $('ownForm').reset(); $('tools').close();
    if (archive) { lockAll(); }
    await reveal({kind: 'own', session, records: saved.records, people: saved.people});
    if (warning) notice(warning);
  } catch (err) { core.wrongSecret(err) ? notice('That passphrase doesn’t open your archive.') : say(err); }
  finally { busy = false; go.disabled = false; go.textContent = label; }
});
const showSaved = saved => present({kind: 'own', session: archive.session, records: saved.records, people: saved.people});

$('entryForm').addEventListener('submit', async e => {
  e.preventDefault();
  const session = ownSession(), button = e.currentTarget.querySelector('[type=submit]'), form = e.currentTarget, toFamily = !session && shared.open, mine = turn;
  if (!session && !toFamily || button.disabled) return;
  if (session?.readOnly) { notice('This phone has no room to save changes.'); return; }
  button.disabled = true; const label = button.textContent; button.textContent = toFamily ? 'Adding…' : 'Saving…';
  try {
    const v = Object.fromEntries(new FormData(form));
    if (!v.mediaUrl && (v.mediaName || v.mediaType)) throw Error('Add the link to the photo, audio or document, or clear its name.');
    const record = core.clean({...v, id: (toFamily ? 'FAT-ADD-' : 'FAT-') + crypto.randomUUID(), recordType: v.compilation ? 'compilation' : 'testimony', media: v.mediaUrl ? [{type: v.mediaType || 'document', name: v.mediaName || 'Attachment', url: v.mediaUrl}] : []});
    if (toFamily) {
      // A retry sends the same ID, so a lost answer never makes a second copy.
      if (shared.pending?.text === record.originalText && shared.pending.title === record.title) record.id = shared.pending.id;
      shared.pending = {id: record.id, text: record.originalText, title: record.title};
      const remover = await removerFor(deviceSecret(), record.id);
      try { await online.add(shared.keys, record, remover); } catch (err) { if (mine !== turn) return; if (err.status !== 409) throw Error(err.message + ' Your words are still here.'); }
      if (mine !== turn) return;
      shared.pending = null; form.reset(); $('entry').close(); scene?.celebrate(innerWidth / 2, innerHeight * .45); notice('Added. The whole family can read it now.');
      await catchUp(); return;
    }
    const saved = await session.save(() => [record]);
    if (ownSession() !== session) return;
    form.reset(); $('entry').close(); if ($('tools').open) $('tools').close(); showSaved(saved); scene?.celebrate(innerWidth / 2, innerHeight * .45); notice('Testimony saved on this device.');
  } catch (err) { say(err); } finally { button.disabled = false; button.textContent = label; }
});
$('followForm').addEventListener('submit', async e => {
  e.preventDefault();
  const session = ownSession(), id = readingId, author = $('followAuthor').value.trim(), text = $('followText').value, button = e.currentTarget.querySelector('[type=submit]');
  if (!session || !id || button.disabled) return;
  if (session.readOnly) { notice('This phone has no room to save changes.'); return; }
  if (!author || !text.trim()) { notice('Write your name and the follow-up.'); return; }
  button.disabled = true;
  try {
    const entry = {id: 'FAT-FOLLOWUP-' + crypto.randomUUID(), date: core.lagosToday(), author, text};
    const saved = await session.save(all => { const now = all.find(x => x.id === id); if (!now) throw Error('That testimony is no longer here.'); return [core.clean({...now, followups: [...now.followups, entry]})]; });
    if (ownSession() !== session) return;
    $('followForm').reset(); $('followup').close(); showSaved(saved);
    const i = view.hits.findIndex(x => x.id === id); if (i >= 0 && readingId === id) read(i);
    notice('Follow-up added. The first testimony is unchanged.');
  } catch (err) { say(err); } finally { button.disabled = false; }
});

function askSecret(title = 'Open this backup', help = 'Type the passphrase this backup was made with. It is used only on this device.', yes = 'Open') {
  return new Promise(ok => {
    $('secretTitle').textContent = title; $('secretHelp').textContent = help; $('secretGo').textContent = yes;
    let answer = null; const d = $('secret'), f = $('secretForm');
    f.reset(); f.onsubmit = e => { e.preventDefault(); answer = $('secretWord').value; d.close(); };
    d.addEventListener('close', () => { f.reset(); ok(answer); }, {once: true}); d.showModal();
  });
}
async function picked(input, use) {
  const file = input.files?.[0]; if (!file) return;
  try {
    if (file.size > 12 * 1024 * 1024) throw Error('That file is too big. The most is 12 MB.');
    let raw = await file.text(), got;
    try { got = await core.readPickedFile(raw, () => askSecret()); } catch (err) { throw err instanceof SyntaxError ? Error('This is not a testimonies file.') : err; }
    if (got) await use(got);
  } catch (err) { say(err); } finally { input.value = ''; }
}
$('pickImport').addEventListener('change', e => picked(e.target, async got => {
  const session = ownSession(); if (!session) return;
  if (session.readOnly) throw Error('This phone has no room to save changes.');
  let merged; const saved = await session.save(all => (merged = core.mergeRecords(all, got.records)).changed, {people: got.people});
  if (ownSession() !== session) return;
  if ($('tools').open) $('tools').close();
  showSaved(saved); notice(`${many(merged.added)} added.` + (merged.duplicates ? ` ${merged.duplicates} were already here.` : ''));
}));

// ---------- making the locked family file ----------

let making = null;
function makeMode(same) {
  making.same = same; $('makeTyped').value = '';
  making.phrase = same ? '' : core.pickWords(words);
  $('makeWords').replaceChildren(...(same ? [] : making.phrase.split(' ').map(w => el('li', '', w))));
  $('makeWords').hidden = $('makeWarn').hidden = same;
  $('makeHelp').textContent = `${many(making.records.length)} will be locked in one file. ` + (same ? 'Type the six words your family already uses, so nobody has to learn new ones.' : 'These six words open it:');
  $('makeLabel').textContent = same ? 'Your six family words' : 'Type the six words from your paper';
  $('makeOther').textContent = same ? 'Use new words instead' : 'Show me different words';
  $('makeKeep').hidden = same || !site.family;
}
function startMake({records, people}) {
  const all = core.mergeRecords([], records).all;
  if (!all.length) throw Error('There are no testimonies to put in the family file yet.');
  making = {records: all, people}; makeMode(!!site.family); $('make').showModal();
}
$('makeOther').addEventListener('click', () => makeMode(false)); $('makeKeep').addEventListener('click', () => makeMode(true));
$('make').addEventListener('close', () => { making = null; $('makeWords').replaceChildren(); $('makeForm').reset(); });
$('pickFamily').addEventListener('change', e => picked(e.target, startMake));
$('makeForm').addEventListener('submit', async e => {
  e.preventDefault();
  const job = making, same = job?.same, typedNow = core.tidyPhrase($('makeTyped').value), problem = core.phraseProblem(typedNow, words), go = $('makeGo');
  if (!job || go.disabled) return;
  if (problem || !same && typedNow !== job.phrase) { notice(problem || 'Those words don’t match the ones above. Check your paper.'); return; }
  const buttons = [go, $('makeOther'), $('makeKeep')]; for (const b of buttons) b.disabled = true; go.textContent = 'Locking…';
  try {
    let before = [];
    if (same) try { before = (await core.openFamily(await readFamilyFile(), typedNow)).records; } catch (err) { throw core.wrongSecret(err) ? Error('Those aren’t the words that open the site now. Check each word and its order.') : err; }
    const file = await core.sealFamily(job.records, typedNow, words, job.people);
    if ((await core.openFamily(file, typedNow)).records.length !== job.records.length) throw Error('The file did not check out, so it was not saved. Try again.');
    if (making !== job || job.same !== same) return;
    const ids = new Set(job.records.map(x => x.id)), lost = before.filter(x => !ids.has(x.id)).length;
    if (lost) throw Error(`Stopped: ${lost} of the testimonies on the site now are missing from this file. Pick the newest private file.`);
    download('family.locked.json', file); $('make').close(); if ($('tools').open) $('tools').close();
    notice(`Saved as family.locked.json, with ${many(job.records.length)}. ` + (same ? 'The same six words open it.' : 'Keep your six words safe.'));
  } catch (err) { say(err); } finally { for (const b of buttons) b.disabled = false; go.textContent = 'Lock and download'; }
});

// ---------- buttons ----------

function sure(title, text, yes) {
  return new Promise(ok => {
    let answer = false; $('sureTitle').textContent = title; $('sureText').textContent = text; $('sureGo').textContent = yes;
    $('sureForm').onsubmit = e => { e.preventDefault(); answer = true; $('sure').close(); };
    $('sure').addEventListener('close', () => ok(answer), {once: true}); $('sure').showModal();
  });
}
const acts = {
  async takeOut() { if (readingId) await removeShared(readingId); },
  import() { $('pickImport').click(); },
  async backup() {
    const session = ownSession(); if (!session) return;
    const now = await session.load();
    download(`FAT-encrypted-${core.lagosToday()}.json`, await core.sealBackup(now.records, now.people, session.key, session.salt, session.iterations));
    notice('Backup saved. It opens only with your passphrase.');
  },
  async family() { const session = ownSession(); if (session) startMake(await session.load()); else $('pickFamily').click(); },
  async forget() { await db.remove('family'); await db.remove('online'); await storeText(); notice('Removed. The site will fetch it again next time you open it.'); },
  async erase() {
    if (!await sure('Erase my own archive?', 'Every testimony you keep here on this device will be gone for good, with your passphrase. The family archive is not touched. Save a backup first if you may want them.', 'Erase for good')) return;
    await db.remove('own'); try { localStorage.removeItem(OLD_VAULT); } catch { /* no storage here */ }
    if (ownSession()) lockAll(); else await refreshTools();
    notice('Your own archive was erased from this device.');
  },
};
document.addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.hasAttribute('data-close')) { b.closest('dialog').close(); return; }
  if (b.dataset.act) { try { await acts[b.dataset.act](); } catch (err) { say(err); } return; }
  if (!b.dataset.open) return;
  if (b.dataset.open === 'tools') await refreshTools();
  if (b.dataset.open === 'entry') $('entryWhere').textContent = ownSession() ? 'It is kept locked on this device.' : 'It is locked on this phone, then shared with everyone who has the six words.';
  if (b.dataset.open === 'entry' && view.person) $('entryForm').elements.author.value ||= view.person;
  if (b.dataset.open === 'entry') $('entryForm').elements.submittedDate.value ||= core.lagosToday();
  if (!$(b.dataset.open).open) $(b.dataset.open).showModal();
});
for (const d of document.querySelectorAll('dialog')) d.addEventListener('click', e => { if (e.target === d && d.id !== 'reader' && d.id !== 'entry' && d.id !== 'make') d.close(); });
$('tools').addEventListener('close', () => $('ownForm').reset());
$('lock').addEventListener('click', () => lockAll('Locked.'));
$('back').addEventListener('click', goBack);
$('searchAll').addEventListener('click', () => { enterPerson('', -1); setTimeout(() => $('query').focus(), calm() ? 0 : 520); });
$('query').addEventListener('input', () => { view.query = $('query').value; view.shown = PAGE; list(); });
$('category').addEventListener('change', () => { view.category = $('category').value; view.shown = PAGE; list(); });
$('sky').addEventListener('pointerdown', e => scene?.pop(e.clientX, e.clientY));
document.addEventListener('pointerdown', e => { if (e.target.closest('button,input,select,textarea,dialog,a,label')) return; scene?.pop(e.clientX, e.clientY); }, {passive: true});
addEventListener('popstate', () => { if (view.person !== null) leavePerson(); });
if (history.state?.person) history.replaceState(null, '');
addEventListener('scroll', () => { if (!$('family').hidden) scene?.scroll(scrollY); }, {passive: true});
addEventListener('resize', () => requestAnimationFrame(measure));
document.fonts?.load('620 20px Fraunces').then(() => { if (archive && view.person === null) { drawn = ''; drawFamily(false); } }, () => {});
for (const c of core.CATEGORIES) $('entryCategory').add(new Option(c, c));

// ---------- start ----------

const fewerMoves = matchMedia('(prefers-reduced-motion: reduce)');
function startScene() {
  if (!fewerMoves.matches) scene = createScene($('sky'), {onLost: () => { scene = null; motion(); drawn = ''; if (archive) drawFamily(false); }});
  motion();
}
function motion() { document.documentElement.classList.toggle('three', !!scene); document.documentElement.classList.toggle('calm', !scene); }
fewerMoves.addEventListener?.('change', () => { if (fewerMoves.matches && scene) { scene.stop(); scene = null; motion(); for (const x of bubbles) x.b.removeAttribute('style'); } });

startScene(); toGate();
openDatabase().then(x => {
  db = x;
  // Another tab saved something in my own archive: show it here too.
  db.onChange(async shelf => { const s = ownSession(); if (shelf !== 'own' || !s || s.readOnly) return; try { const saved = await s.load(); if (ownSession() === s) showSaved(saved); } catch { lockAll('Your archive was changed in another tab. Open it again.'); } });
}, () => {});
