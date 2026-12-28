/** The page: what is on screen, what each button does, and which archive is open. */
import * as core from './core.mjs';
import {openDatabase} from './db.mjs';
import {accountService} from './account.mjs';
import {createScene} from './scene.mjs';
import {createTree} from './tree.mjs';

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

let db = null, scene = null, tree = null, archive = null, turn = 0, busy = false;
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
const fewerMoves = matchMedia('(prefers-reduced-motion: reduce)');
/** Someone who asked their phone for less motion gets a still page. */
const calm = () => fewerMoves.matches;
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
  for (const id of ['gate', 'welcome', 'family', 'person']) { $(id).hidden = id !== place; $(id).classList.remove('leaving', 'arrive'); }
  $(place).classList.add('arrive');
}
function placeOrb() {
  if ($('gate').hidden) return;
  const r = $('orb').getBoundingClientRect();
  scene?.moveGate(r.left + r.width / 2, r.top + r.height / 2, r.width / 2); tree?.move();
}
const growAtGate = () => { $('tree').classList.remove('behind'); tree?.grow(() => { const o = $('orb').getBoundingClientRect(); return [[o.left + o.width / 2, o.bottom], o.height * 1.02]; }, 4.2, calm()); };
function toGate() {
  show('gate');
  gateForms();
  scrollTo(0, 0);
  const r = $('orb').getBoundingClientRect();
  scene?.clear(); scene?.gate(r.left + r.width / 2, r.top + r.height / 2, r.width / 2);
  growAtGate();
}

/** Shows an opened archive. `fresh` plays the bubble bursting and everyone floating out. */
function present(next, {fresh = false} = {}) {
  archive = {...next, everyone: core.peopleIn(next.records, next.people, next.kind === 'account')};
  archive.index = core.buildIndex(archive.records, archive.everyone);
  $('familyTitle').textContent = archive.kind === 'own' ? 'My archive' : 'Our family';
  const me = archive.me?.person && archive.everyone.find(p => p.name === archive.me.person);
  $('familyCount').textContent = (me ? `Welcome, ${me.name.split(' ')[0]}. ` : '') + (archive.records.length ? `${many(archive.records.length)}${me ? ' to read.' : '. Tap a name to read.'}` : '');
  $('oldCopy').hidden = !(service && archive.kind === 'family' && !archive.people.some(p => p.group));
  $('empty').hidden = !!archive.records.length || archive.kind === 'account'; $('searchAll').hidden = !archive.records.length;
  $('addHere').hidden = archive.kind !== 'account' || !(archive.me.admin || archive.me.mine.length); $('lock').textContent = archive.kind === 'account' ? 'Sign out' : 'Lock';
  $('names').replaceChildren(...archive.everyone.map(p => new Option(p.name)));
  drawFamily(fresh);
  if (view.person === null) return;
  // Someone is being read: stay with them, now with the newest records.
  if (view.person && !archive.everyone.some(p => p.name === view.person)) return leavePerson();
  fillPerson();
}

let drawn = '';
const bubbles = [], lines = $('limbs'), SVG = lines.namespaceURI;
const leafSeen = globalThis.IntersectionObserver ? new IntersectionObserver(all => { for (const e of all) if (e.isIntersecting) { e.target.classList.add('grown'); leafSeen.unobserve(e.target); } }, {rootMargin: '0px 0px -8% 0px'}) : null;
/** The homes in the order they stand on the tree: grandparents at the top, whole-family entries at the foot. */
function homesInOrder() {
  const homes = new Map();
  archive.everyone.forEach((p, i) => { if (!homes.has(p.group)) homes.set(p.group, []); homes.get(p.group).push({p, i}); });
  const place = list => list.some(x => x.p.child) ? 1 : list.length > 1 ? 0 : 2;
  return [...homes].sort((a, b) => place(a[1]) - place(b[1]));
}
function drawFamily(fresh) {
  const now = archive.everyone.map(p => p.group + '|' + p.name + '|' + p.child).join('\n');
  if (!fresh && now === drawn && bubbles.length === archive.everyone.length) {
    // The same people, so only the numbers change and nobody jumps.
    archive.everyone.forEach(p => { bubbles.find(x => x.name === p.name).b.lastChild.textContent = p.count ? many(p.count) : 'None yet'; });
    drawFaces(); return;
  }
  drawn = now; bubbles.length = 0; $('groups').classList.toggle('young', !calm());
  $('groups').replaceChildren(lines, ...homesInOrder().map(([title, members]) => {
    const box = el('div', 'group'), parents = el('ul'), children = el('ul', 'children');
    if (title) box.append(el('h3', '', title));
    for (const {p, i} of members) {
      const li = el('li'), b = el('button', 'bubble');
      li.style.setProperty('--h', HUES[i % HUES.length]);
      b.type = 'button'; const [first, ...rest] = p.name.split(' '), name = el('b', '', first); if (rest.length) name.append(' ', el('small', '', rest.join(' '))); b.dataset.face = first[0];
      b.append(name, el('span', '', p.count ? many(p.count) : 'None yet'));
      if (p.also) b.title = p.also;
      const n = bubbles.push({li, b, name: p.name}) - 1;
      b.addEventListener('click', () => enterPerson(p.name, n));
      b.addEventListener('focus', () => { if (b.matches(':focus-visible')) li.scrollIntoView({block: 'center', behavior: calm() ? 'auto' : 'smooth'}); });
      li.append(b); (p.child ? children : parents).append(li);
    }
    box.append(...[parents, children].filter(ul => ul.children.length));
    // Two people are drawn as a couple only when the list gives them a home of their own.
    const grown = members.filter(x => !x.p.child).length, couple = !!title && grown === 2 && (members.length > 2 || / (and|&) /i.test(title));
    box.classList.add(couple ? 'couple' : 'plain');
    if (!children.children.length) box.classList.add(couple ? 'elders' : members.length > 1 ? 'loose' : 'all');
    return box;
  }));
  drawFaces(); measure();
  // One generation after another: the grandparents, the boughs, each home, then the grandchildren.
  const wide = innerWidth >= 700 ? 4 : 2;
  [...$('groups').querySelectorAll('.group')].forEach((g, i) => { const at = g.classList.contains('elders') ? 0 : g.classList.contains('all') ? 3 : 1.15 + (i - 1) % wide * .22 + Math.floor((i - 1) / wide) * .5; g.style.setProperty('--at', at.toFixed(2) + 's'); [...g.querySelectorAll('li')].forEach((li, j) => li.style.setProperty('--j', j)); });
  requestAnimationFrame(() => requestAnimationFrame(() => { $('groups').classList.remove('young'); }));
}
/** Draws the family's lines: grandparents joined, a bough down to every home, each couple joined, and a line to each child. */
function drawLimbs() {
  const box = $('groups'), svg = lines; if ($('family').hidden) return;
  const r = box.getBoundingClientRect(), mid = r.width / 2, made = [];
  svg.setAttribute('viewBox', `0 0 ${r.width} ${r.height}`); svg.setAttribute('width', r.width); svg.setAttribute('height', r.height);
  const path = (d, cls, at) => { const p = document.createElementNS(SVG, 'path'); p.setAttribute('d', d); p.setAttribute('class', cls); p.setAttribute('pathLength', 1); p.style.setProperty('--at', at); made.push(p); };
  const line = (d, cls, at) => { path(d, cls + ' glow', at); path(d, cls, at); path(d, cls + ' light', at); path(d, cls + ' sap', at); };
  const spot = n => { const g = n.offsetParent, face = parseFloat(getComputedStyle(n).getPropertyValue('--face')) || 60; return {x: g.offsetLeft + n.offsetLeft + n.offsetWidth / 2, y: g.offsetTop + n.offsetTop + face / 2, face}; };
  if (!box.querySelector('.couple')) return svg.replaceChildren();
  const groups = [...box.querySelectorAll('.group')], elders = groups.find(g => g.classList.contains('elders')), from = elders ? spot(elders.querySelector('li')).y : 0;
  let low = from;
  for (const g of groups) {
    const at = g.style.getPropertyValue('--at') || '0s', h = g.querySelector('h3'), hx = h && g.offsetLeft + h.offsetLeft + h.offsetWidth / 2, hy = h && g.offsetTop + h.offsetTop, [ups, kids] = [...g.querySelectorAll('ul')].map(ul => [...ul.children].map(spot));
    if (g !== elders && h) { const x = hx, y = hy, y0 = Math.max(from, y - 64); low = Math.max(low, y0); if (Math.abs(x - mid) < 8) low = Math.max(low, y); else line(`M${mid} ${y0} C${mid} ${y - 8} ${x} ${y0 + 10} ${x} ${y + 4}`, 'limb', at); }
    if (!ups?.length || g.classList.contains('all') || g.classList.contains('loose')) continue;
    const a = ups[0], z = ups[1] && g.classList.contains('couple') && Math.abs(ups[1].y - a.y) < 20 ? ups[1] : a, x = (a.x + z.x) / 2;
    if (h && g !== elders) line(`M${x} ${hy + h.offsetHeight - 4} L${x} ${a.y}`, 'twig', `calc(${at} + .35s)`);
    if (z !== a) line(`M${a.x} ${a.y} L${z.x} ${z.y}`, 'twig', `calc(${at} + .5s)`);
    for (const k of kids || []) line(`M${x} ${a.y} C${x} ${k.y - k.face / 2 - 6} ${k.x} ${k.y - k.face / 2 - 40} ${k.x} ${k.y}`, 'twig', `calc(${at} + .85s)`);
    if (z !== a) { const c = document.createElementNS(SVG, 'path'); c.setAttribute('d', `M${x} ${a.y + 8} c-14 -9 -9 -20 0 -13 c9 -7 14 4 0 13z`); c.setAttribute('class', 'heart'); c.style.setProperty('--at', `calc(${at} + .8s)`); made.push(c); }
  }
  let trunk = `M${mid} ${from}`; for (let y = from, i = 0; y < low; y += 120, i++) trunk += ` Q${mid + (i % 2 ? 5 : -5)} ${Math.min(low, y + 120) / 2 + y / 2} ${mid} ${Math.min(low, y + 120)}`;
  const boughs = made.splice(0); if (low > from) line(trunk, 'trunk', '.6s');
  svg.replaceChildren(...made, ...boughs);
}
function measure() {
  placeOrb();
  if (!archive || $('family').hidden) return;
  drawLimbs(); if (!scene) return;
  scene.layout([], document.documentElement.scrollHeight);
  scene.scroll(scrollY);
}

/* The phone's Back button comes back to the family instead of leaving and locking. The address never holds a name. */
function enterPerson(name, n, then) {
  if (view.person !== null) return;
  if (!history.state?.person) history.pushState({person: true}, '');
  familyScroll = scrollY;
  view = {person: name, query: '', year: '', category: '', shown: PAGE, hits: []};
  $('query').value = '';
  scene?.dive(n ?? -1);
  const mine = turn; $('family').classList.add('leaving');
  setTimeout(() => { if (mine !== turn || view.person !== name) return; show('person'); scrollTo(0, 0); fillPerson(); $('personName').focus({preventScroll: true}); then?.(); }, calm() ? 0 : 430);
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
  $('personAlso').textContent = p?.also || ''; facePerson();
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
  const paper = el('div', 'paper'); paper.append(el('p', 'meta', core.dateLabel(x) + who), el('h3', '', x.title), el('p', '', x.originalText.trim().slice(0, 260))); b.append(paper);
  b.addEventListener('click', e => read(i, e)); li.append(b); if (leafSeen && !calm()) { li.classList.add('rolled'); leafSeen.observe(li); } return li;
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
  writeOut(x.originalText); placeReader(i);
  const own = archive.kind === 'own', change = archive.kind === 'account' && mayChange(x);
  $('follow').hidden = !own && !change; for (const id of ['edit', 'takeOut', 'earlier']) $(id).hidden = !change;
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
/** The first words come out in ink one after another, the rest follows. The text itself stays exactly as it was written. */
function writeOut(text) {
  const box = $('readText'); if (calm()) { box.textContent = text; return; }
  const words = text.match(/\s*\S+/g) || [], first = words.slice(0, 70), rest = text.slice(first.join('').length);
  box.replaceChildren(...first.map((w, i) => { const s = el('span', 'ink', w); s.style.setProperty('--i', i); return s; }), el('span', 'ink late', rest));
  document.querySelector('#reader .embers')?.remove();
  const embers = el('div', 'embers'); embers.setAttribute('aria-hidden', 'true');
  embers.append(...Array.from({length: 26}, (_, i) => { const e = el('i'); for (const [k, v] of [['--x', (Math.random() * 100).toFixed(1) + '%'], ['--dx', (Math.random() * 90 - 45).toFixed(0) + 'px'], ['--dy', (-120 - Math.random() * 380).toFixed(0) + 'px'], ['--w', (.35 + Math.random() * 1.3).toFixed(2) + 's'], ['--s', (3 + Math.random() * 6).toFixed(1) + 'px']]) e.style.setProperty(k, v); return e; }));
  $('reader').querySelector('article').append(embers); setTimeout(() => embers.remove(), 4200);
}
function emptyReader() { for (const id of ['readMeta', 'readTitle', 'readWho', 'readText', 'readPlace', 'readMore']) $(id).replaceChildren(); reading = -1; readingId = ''; }
$('reader').addEventListener('close', emptyReader);
// The sky slows down behind any open sheet, to save the battery.
new MutationObserver(() => scene?.rest(!!document.querySelector('dialog[open]'))).observe(document.body, {subtree: true, attributes: true, attributeFilter: ['open']});
$('reader').addEventListener('keydown', e => { if (e.key === 'ArrowRight' && !$('next').disabled) $('next').click(); if (e.key === 'ArrowLeft' && !$('prev').disabled) $('prev').click(); });

// ---------- locking and the family phrase ----------

function lockAll(message) {
  turn++; archive = null; Object.assign(account, {token: '', api: null, me: null, rows: new Map(), last: 0, synced: 0, photos: new Map(), photoLast: 0}); shutPhoto(); clearFace(); drafts.clear(); editing = ''; shown = {}; followed = null; mailTo = ''; clearAdmin(); for (const id of ['signedAs', 'codeLabel', 'sureTitle', 'sureText', 'wroteOn', 'entryWho', 'treatWho', 'treatTitle', 'treatText', 'historyList', 'toast']) $(id).replaceChildren(); $('treatRead').onclick = null; reading = -1; familyScroll = 0; view = {person: null, query: '', year: '', category: '', shown: PAGE, hits: []};
  for (const d of document.querySelectorAll('dialog[open]')) d.close();
  for (const f of document.forms) f.reset();
  for (const id of ['groups', 'cards', 'years', 'names', 'category', 'personName', 'personAlso', 'count', 'familyCount', 'welcomeTitle', 'welcomeNames', 'welcomeCount']) $(id).replaceChildren();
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

/** The copy that the owner locked on the admin page: the tree, the newest testimonies and the pictures. With no connection, the one kept here opens. */
async function openNewest(secret) {
  if (!service) return null;
  const kept = await db?.sealed.load().catch(() => null), head = await Promise.race([service.locked().catch(() => null), wait(9000)]);
  let text = kept?.text, id = kept?.id;
  if (head?.id && head.id !== id) try { text = await service.lockedText(head); id = head.id; } catch { /* the kept copy, or the site's own file */ }
  if (!text) return null;
  try { const opened = await core.openFamily(text, secret); if (id !== kept?.id) db?.sealed.save(id, text).then(storeText, () => {}); return opened; }
  catch { return null; /* other words may still open the site's own file */ }
}
/** Uses the locked copy on this device when it is the newest one. Otherwise it reads the site's file and stores it. */
async function openFamilyArchive(phrase) {
  const secret = core.tidyPhrase(phrase), newest = await openNewest(secret); if (newest) return newest;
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
    await reveal({kind: 'family', records: opened.records, people: opened.people, photos: new Map(opened.photos || [])});
  } catch (err) {
    if (mine !== turn) return;
    scene?.refuse(); core.wrongSecret(err) ? notice('Those words don’t open the archive. Check each word and its order.') : say(err);
  } finally { busy = false; go.disabled = false; go.textContent = 'Open'; if (mine !== turn || !archive) scene?.working(false); }
});
const behind = () => [[innerWidth / 2, innerHeight * 1.04], Math.min(innerHeight * .98, innerWidth * 1.9)];
async function reveal(next) {
  const mine = ++turn;
  if (!calm() && !$('gate').hidden) {
    $('gate').classList.add('leaving'); scene?.release(); await wait(320); if (mine !== turn) return;
    await welcome(next); if (mine !== turn) return;
  }
  if (calm()) tree?.stop(); else { $('tree').classList.add('behind'); tree?.grow(behind, 2.5); }
  show('family'); scrollTo(0, 0); present(next.kind === 'account' ? accountView() : next, {fresh: true}); measure();
}
/** The tree grows across the whole screen and every name in the family comes to light in its branches. */
async function welcome(next) {
  const people = core.peopleIn(next.records, next.people, next.kind === 'account'), me = next.me?.person;
  const homes = Map.groupBy ? Map.groupBy(people, p => p.group) : null, names = people.filter(p => p.child || !homes || homes.get(p.group).length > 1);
  if (!names.length || !tree) return;
  $('welcomeTitle').textContent = me ? `Welcome, ${me.split(' ')[0]}` : 'Welcome home';
  $('welcomeCount').textContent = `${many(next.records.length)}. One family.`;
  $('welcomeNames').replaceChildren();
  $('tree').classList.remove('behind'); show('welcome'); scrollTo(0, 0);
  tree.grow(() => [[innerWidth / 2, innerHeight * 1.0], Math.min(innerHeight * .86, innerWidth * 1.75)], 2.6);
  await Promise.race([wait(2900), new Promise(ok => { $('welcome').onclick = ok; })]);
  if (!$('gate').hidden) return; // signed out while it grew
  $('welcome').onclick = null; $('welcome').classList.add('leaving'); $('tree').classList.add('leaving'); await wait(480);
  $('tree').classList.remove('leaving'); $('welcomeNames').replaceChildren(); $('welcomeTitle').textContent = '';
}

// ---------- signing in with an emailed code ----------

const service = site.online ? accountService(site.online) : null;
const account = {token: '', api: null, me: null, rows: new Map(), last: 0, synced: 0, photos: new Map(), photoLast: 0};
const SESSION = 'FAT_SESSION';
const keep = {
  get() { try { return JSON.parse(localStorage.getItem(SESSION)) || null; } catch { return null; } },
  set(v) { try { v ? localStorage.setItem(SESSION, JSON.stringify(v)) : localStorage.removeItem(SESSION); } catch { /* no storage here: signed in until the page closes */ } },
};
let gateMode = service ? 'mail' : 'words', mailTo = '';
/** Shows the one form that fits: email, code, the six words, or none while a signed-in person's page opens. */
function gateForms(mode = gateMode) {
  gateMode = mode;
  $('mailForm').hidden = mode !== 'mail'; $('codeForm').hidden = mode !== 'code'; $('gateForm').hidden = mode !== 'words' || !site.family; $('gateNote').hidden = mode !== 'opening';
  $('useWords').hidden = !(service && site.family && mode === 'mail'); $('useMail').hidden = !(service && mode === 'words');
  const own = !!oldVault() || ownHere; $('ownLink').hidden = mode === 'opening' || !!service && !own;
}
let ownHere = false;

$('mailForm').addEventListener('submit', async e => {
  e.preventDefault();
  const email = $('mail').value.trim().toLowerCase(), go = $('mailGo');
  if (busy) return;
  busy = true; go.disabled = true; go.textContent = 'Sending…'; scene?.working(true);
  try {
    await service.askCode(email);
    mailTo = email; $('codeLabel').textContent = `Type the code sent to ${email}`; $('code').value = ''; gateForms('code'); placeOrb(); $('code').focus();
  } catch (err) { scene?.refuse(); say(err); } finally { busy = false; go.disabled = false; go.textContent = 'Send code'; scene?.working(false); }
});
$('code').addEventListener('input', () => scene?.words(Math.min(6, $('code').value.replace(/\D/g, '').length)));
$('codeForm').addEventListener('submit', async e => {
  e.preventDefault();
  const go = $('codeGo'), code = $('code').value.replace(/\D/g, '');
  if (busy) return;
  if (code.length < 4) { scene?.refuse(); notice('Type the whole code from the email.'); return; }
  busy = true; go.disabled = true; go.textContent = 'Opening…'; $('code').blur(); scene?.working(true);
  const mine = turn;
  try {
    const {token, me} = await service.signIn(mailTo, code);
    if (mine !== turn) return;
    Object.assign(account, {token, api: service.with(token), me, rows: new Map(), last: 0, photos: new Map(), photoLast: 0});
    const news = await account.api.news();
    if (mine !== turn) return;
    keep.set({token, email: me.email}); take(news); saveSnapshot();
    $('code').value = $('mail').value = ''; gateMode = 'mail';
    await openAccount();
  } catch (err) { if (mine === turn) { account.token = ''; scene?.refuse(); scene?.words(0); say(err); } }
  finally { busy = false; go.disabled = false; go.textContent = 'Open'; if (!archive) scene?.working(false); }
});
$('otherMail').addEventListener('click', () => { scene?.words(0); gateForms('mail'); placeOrb(); });
$('useWords').addEventListener('click', () => { gateForms('words'); placeOrb(); }); $('useMail').addEventListener('click', () => { scene?.words(0); gateForms('mail'); placeOrb(); });

function take(news) {
  for (const id of news.gone) account.rows.delete(id);
  for (const x of news.changed) account.rows.set(x.record.id, x);
  account.last = news.last; account.synced = Date.now();
}
const saveSnapshot = () => { const {me, rows, last, photos, photoLast} = account; return db?.snapshot.save({me, last, rows: [...rows.values()], photos: [...photos], photoLast}).catch(() => {}); };
const accountView = () => ({kind: 'account', session: accountSession, me: account.me, records: [...account.rows.values()].map(x => x.record), people: account.me.people});
const mayChange = x => archive?.kind === 'account' && (account.me.admin || core.namesFor(account.me.person, account.me.people).some(p => p.name === x.author || p.aka.includes(x.author)));
async function openAccount() {
  if (!account.photoLast) syncPhotos();
  await reveal(accountView());
  const mine = turn; setTimeout(() => { if (mine === turn) treat(); }, calm() ? 500 : 2600);
}
/** The pictures come after the words, so a slow connection never holds the testimonies back. */
async function syncPhotos() {
  const {api} = account, news = await api?.photos(account.photoLast).catch(() => null);
  if (account.api !== api || !news?.rows.length) return;
  for (const [name, data] of news.rows) data ? account.photos.set(name, data) : account.photos.delete(name);
  account.photoLast = news.last; saveSnapshot(); drawFaces();
}
const photoOf = name => (archive?.kind === 'account' ? account.photos : archive?.photos)?.get(name) || '';
function putFace(box, name) {
  const data = photoOf(name), had = box.querySelector(':scope > .face'); box.classList.toggle('pic', !!data);
  if (!data) return had?.remove();
  const src = 'data:image/jpeg;base64,' + data; if (had?.src === src) return;
  const img = had || el('img', 'face'); img.alt = ''; img.draggable = false; img.src = src; if (!had) box.prepend(img);
}
function drawFaces() {
  if (!archive) return;
  for (const x of bubbles) putFace(x.b, x.name);
  if (view.person) facePerson();
}
function clearFace() { const b = $('face'); b.hidden = true; b.classList.remove('pic'); b.querySelector('.face')?.remove(); b.removeAttribute('aria-label'); delete b.dataset.face; delete $('photo').dataset.name; $('photoTitle').textContent = ''; }
/** The round picture on a person's own page. Only an admin can change it. */
function facePerson() {
  const p = archive.everyone.find(x => x.name === view.person), b = $('face'), admin = archive.kind === 'account' && archive.me.admin && !!p;
  b.hidden = !p || !(photoOf(p.name) || admin); if (b.hidden) return b.querySelector('.face')?.remove();
  b.dataset.face = p.name[0]; b.style.setProperty('--h', HUES[Math.max(0, archive.everyone.indexOf(p)) % HUES.length]); putFace(b, p.name);
  b.disabled = !admin; $('faceNote').textContent = admin ? photoOf(p.name) ? 'Change picture' : 'Add a picture' : '';
  b.setAttribute('aria-label', admin ? `${photoOf(p.name) ? 'Change' : 'Add'} the picture of ${p.name}` : `Picture of ${p.name}`);
}
/** Brings in what changed since this phone last looked. */
async function sync() {
  const mine = turn, {api} = account;
  if (!api) return;
  syncPhotos();
  const [me, news] = await Promise.all([api.me(), api.news(account.last)]);
  if (mine !== turn || account.api !== api) return;
  const same = JSON.stringify(me) === JSON.stringify(account.me) && !news.changed.length && !news.gone.length;
  account.me = me; take(news);
  if (!same) { saveSnapshot(); if (archive?.kind === 'account') present(accountView()); }
}
function syncQuietly() {
  sync().catch(err => {
    if (err.status !== 401) notice(err.message + ' You are reading what this phone last saw.');
    // Never take away words that someone is still writing.
    else if ($('entry').open || $('followup').open || drafts.size) notice('You were signed out. Copy the words you have not saved, then sign in again.');
    else signedOut('Please sign in again.');
  });
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && archive?.kind === 'account' && Date.now() - account.synced > 60000) syncQuietly(); });
/** Saves through the service, with the same shape as the archive kept on this device. */
const accountSession = {
  load: async () => accountView(),
  async save(change, {base: started} = {}) {
    const {api} = account;
    for (const record of change(accountView().records)) {
      const base = started || account.rows.get(record.id)?.ver || 0;
      try { await api.save(record, base); }
      catch (err) {
        if (err.status !== 409) throw err;
        await sync().catch(() => {});
        // A new testimony whose first answer was lost is already there, so this becomes a change to it.
        const there = account.rows.get(record.id); if (base || !there) throw err;
        await api.save(record, there.ver);
      }
    }
    await sync().catch(() => {});
    return accountView();
  },
};
/** Opens straight away for someone who is still signed in on this phone. */
async function comeBack() {
  const had = service && keep.get(); if (!had?.token) return;
  const mine = turn; Object.assign(account, {token: had.token, api: service.with(had.token)});
  gateForms('opening'); scene?.working(true);
  const kept = await db?.snapshot.load().catch(() => null);
  if (mine !== turn) return;
  if (kept?.me?.email === had.email) { Object.assign(account, {me: {...kept.me, people: core.cleanPeople(kept.me.people)}, last: kept.last, rows: new Map(kept.rows.map(x => [x.record.id, x])), photos: new Map(kept.photos || []), photoLast: kept.photoLast || 0}); gateMode = 'mail'; await wait(scene ? 700 : 0); if (mine !== turn) return; const opening = openAccount(); syncQuietly(); await opening; return; }
  try { const [me, news] = await Promise.all([account.api.me(), account.api.news()]); if (mine !== turn) return; account.me = me; take(news); saveSnapshot(); gateMode = 'mail'; await openAccount(); }
  catch (err) { if (mine !== turn) return; if (err.status === 401) keep.set(null); scene?.working(false); gateForms('mail'); placeOrb(); err.status === 401 ? notice('Please sign in again.') : say(err); }
}
function signedOut(message) {
  // Another tab may belong to the next person by now, so only this tab's own sign-in is cleared.
  if (!keep.get() || keep.get().token === account.token) { keep.set(null); db?.snapshot.clear().catch(() => {}); }
  gateMode = 'mail'; lockAll(message);
}
addEventListener('storage', e => { if ((e.key === SESSION || e.key === null) && account.token && keep.get()?.token !== account.token) { gateMode = 'mail'; lockAll('Signed out in another tab.'); } });
async function signOut() { const {api} = account; signedOut('Signed out.'); await api?.signOut().catch(() => {}); }

// ---------- a surprise for grandparents ----------

/** Someone with no children in their own household gets a child's testimony, a new one each time. */
function treat(again) {
  if (archive?.kind !== 'account' || (!again && (view.person !== null || document.querySelector('dialog[open]')))) return;
  const people = account.me.people, me = people.find(p => p.name === account.me.person);
  if (!me || me.child || !me.group || people.some(p => p.child && p.group === me.group)) return;
  const names = new Map(people.filter(p => p.child).flatMap(p => [p.name, ...p.aka].map(n => [n, p])));
  const all = archive.records.filter(x => names.has(x.author)), last = treat.last || (() => { try { return localStorage.getItem('FAT_TREAT'); } catch { return ''; } })();
  const pool = all.length > 1 ? all.filter(x => x.id !== last) : all; if (!pool.length) return;
  const x = pool[core.random(4).reduce((n, b) => n * 256 + b, 0) % pool.length], who = names.get(x.author);
  treat.last = x.id; try { localStorage.setItem('FAT_TREAT', x.id); } catch { /* no storage here */ }
  $('treatWho').textContent = `From ${who.name.split(' ')[0]}`; $('treatTitle').textContent = x.title; $('treatText').textContent = x.originalText.trim().replace(/\s+/g, ' ').slice(0, 150) + (x.originalText.trim().length > 150 ? '…' : '');
  $('treatRead').onclick = () => { $('treat').close(); enterPerson(who.name, bubbles.findIndex(b => b.name === who.name), () => { const i = view.hits.findIndex(h => h.id === x.id); if (i >= 0) read(i); }); };
  const d = $('treat'); if (!d.open) d.showModal(); else { d.classList.remove('again'); void d.offsetWidth; d.classList.add('again'); }
  scene?.celebrate(innerWidth / 2, innerHeight / 2);
}
$('treatNext').addEventListener('click', () => treat(true));
$('treat').addEventListener('close', () => { for (const id of ['treatWho', 'treatTitle', 'treatText']) $(id).textContent = ''; $('treat').classList.remove('again'); });

// ---------- adding and changing ----------

/** `editing` is the testimony in the form, `shown` what the form said about it at first, and `started` the version it had then. */
const drafts = new Map(); let editing = '', shown = {}, started = 0;
const entryValues = () => { const f = $('entryForm').elements, v = {}; for (const x of f) if (x.name) v[x.name] = x.type === 'checkbox' ? x.checked : x.value; return v; };
function fillEntry(v = {}) { const f = $('entryForm').elements; for (const x of f) if (x.name) { if (x.type === 'checkbox') x.checked = !!v[x.name]; else x.value = v[x.name] ?? (x.name === 'category' ? core.CATEGORIES[0] : ''); } }
/** Opens the form for a new testimony, or for the one with this ID. A closed draft is still there. */
function openEntry(id = '') {
  const had = id && archive.records.find(x => x.id === id), mine = archive?.kind === 'account';
  if (id && !had) return;
  // A draft whose answer was lost, but which did arrive, is finished. The next one starts empty.
  if (!id && account.rows.has(drafts.get('new')?.draftId)) drafts.delete('new');
  editing = id;
  $('entryTitle').textContent = id ? 'Change this testimony' : 'Record a testimony'; $('entrySave').textContent = id ? 'Save changes' : 'Save testimony';
  $('entryWhere').textContent = !mine ? 'It is kept locked on this device.' : id ? 'The version before your change is kept.' : 'Everyone in the family who signs in will be able to read it.';
  const first = had && had.media[0]?.url ? had.media[0] : {}, draft = drafts.get(id || 'new'), wrote = $('entryForm').elements.submittedDate;
  // Many older dates are only a month or a year, which a date box can't show. They are told in words, and kept as they are.
  const vague = had && !core.validDate(had.eventDate) ? core.readableDate(had.eventDate) : '', yearOnly = !!had && !core.validDate(had.submittedDate);
  wrote.required = !yearOnly; $('wroteOn').textContent = yearOnly ? `Written down (${core.readableDate(had.submittedDate)})` : 'Written down on';
  fillEntry(had ? {...had, eventDateText: had.eventDateText || vague, mediaType: first.type, mediaName: first.name, mediaUrl: first.url, compilation: had.recordType === 'compilation'} : {submittedDate: core.lagosToday(), author: view.person || ''});
  shown = entryValues(); started = account.rows.get(id)?.ver || 0;
  if (draft) fillEntry(draft);
  const author = $('entryForm').elements.author, pick = $('entryWho'), names = !mine ? [] : account.me.admin ? account.me.people.map(p => p.name) : account.me.mine;
  author.required = !mine; $('whoType').hidden = mine; $('whoPick').hidden = !mine;
  if (mine) {
    if (had && !names.includes(had.author)) names.unshift(had.author);
    pick.replaceChildren(...names.map(n => new Option(n, n))); pick.value = names.includes(author.value) ? author.value : names.includes(account.me.person) ? account.me.person : names[0]; author.value = pick.value;
    pick.disabled = !!id && !account.me.admin;
  }
  $('entry').showModal();
  if (draft?.started && draft.started !== started) notice('This testimony was changed on another phone since you began. If you save, yours takes its place, and the other stays under Earlier versions.');
}
$('entryWho').addEventListener('change', () => { $('entryForm').elements.author.value = $('entryWho').value; });
$('entry').addEventListener('close', () => { 
  const v = entryValues(), key = editing || 'new'; if (!archive) return;
  if (editing ? Object.keys(v).some(k => v[k] !== shown[k]) : v.originalText.trim()) drafts.set(key, {...v, started, draftId: drafts.get(key)?.draftId}); else drafts.delete(key);
});
async function removeOpen() {
  const id = readingId, title = view.hits[reading]?.title || '', row = account.rows.get(id);
  if (!row || !await sure('Remove this testimony?', `“${title}” will be gone from everyone’s page. An admin can bring it back.`, 'Remove it')) return;
  const mine = turn; await account.api.remove(id, row.ver);
  if (mine !== turn) return;
  if ($('reader').open) $('reader').close(); await sync(); notice('Removed.');
}
async function showEarlier() {
  const id = readingId, mine = turn, list = await account.api.history(id);
  if (mine !== turn || readingId !== id) return;
  if (!list.length) { notice('This testimony has not been changed.'); return; }
  $('historyList').replaceChildren(...list.map(v => {
    const li = el('li', 'entryrow'), back = el('button', 'link', 'Bring this version back'); back.type = 'button';
    li.append(el('p', 'meta', `Saved ${core.readableDate(core.lagosToday(new Date(v.at)))}` + (v.by ? ` · ${v.by}` : '')), el('b', '', v.record.title), el('p', 'old', v.record.originalText), back);
    back.addEventListener('click', async () => {
      try { await account.api.restore(id, v.ver); await sync(); $('history').close(); const i = view.hits.findIndex(x => x.id === id); if (i >= 0) read(i); notice('That version is back. The one it replaced is kept too.'); } catch (err) { say(err); }
    });
    return li;
  }));
  $('history').showModal();
}
$('history').addEventListener('close', () => $('historyList').replaceChildren());

// ---------- the admin page ----------

function clearAdmin() { for (const id of ['memberList', 'removedList', 'memberWho', 'homes', 'homeList', 'everyName', 'unusedList']) $(id).replaceChildren(); }
async function openAdmin() {
  if (!$('admin').open) $('admin').showModal();
  const mine = turn, people = account.me.people, homes = [...new Set(people.map(p => p.group).filter(Boolean))];
  options($('memberWho'), people.filter(p => !p.child).map(p => p.name), 'Choose a person');
  if (people.length && !account.me.person && !$('memberMail').value) { $('memberMail').value = account.me.email; $('memberAdmin').checked = true; }
  $('whoAmI').hidden = !people.length || !!account.me.person;
  $('everyName').replaceChildren(...people.map(p => new Option(p.name))); $('homes').replaceChildren(...homes.map(h => new Option(h))); $('needPeople').hidden = !!people.length; $('inviteForm').hidden = !people.length;
  $('homesBox').hidden = homes.length < 2;
  $('homeList').replaceChildren(...homes.map((h, i) => {
    const li = el('li', 'entryrow line'), up = el('button', 'x', '↑'); up.type = 'button'; up.disabled = !i; up.setAttribute('aria-label', `Move ${h} up`); li.append(el('b', '', h), up);
    up.addEventListener('click', async () => { up.disabled = true; const next = [...homes]; [next[i - 1], next[i]] = [next[i], next[i - 1]]; try { await account.api.orderHomes(next); await sync(); await openAdmin(); } catch (err) { say(err); up.disabled = false; } }); return li;
  }));
  const [members, removed] = await Promise.all([account.api.members(), account.api.removed()]);
  if (mine !== turn) return;
  $('memberList').replaceChildren(...members.map(m => {
    const li = el('li', 'entryrow'), out = el('button', 'link', 'Remove'); out.type = 'button';
    li.append(el('b', '', m.email), el('p', 'meta', [m.person || 'No person chosen yet', m.owner ? 'Owner' : m.admin ? 'Admin' : '', m.seen ? 'last signed in ' + core.readableDate(core.lagosToday(new Date(m.seen))) : 'has not signed in yet'].filter(Boolean).join(' · ')));
    if (!m.owner && m.email !== account.me.email) { li.append(out); out.addEventListener('click', async () => { if (!await sure('Take this email off the list?', `${m.email} will be signed out at once. Their testimonies stay.`, 'Take it off')) return; try { await account.api.uninvite(m.email); await openAdmin(); } catch (err) { say(err); } }); }
    return li;
  }));
  const unused = archive.everyone.filter(p => !p.count && !members.some(m => m.person === p.name)); $('unusedBox').hidden = !unused.length;
  $('unusedList').replaceChildren(...unused.map(p => {
    const li = el('li', 'entryrow'), out = el('button', 'link', 'Take off the list'); out.type = 'button'; li.append(el('b', '', p.name), el('p', 'meta', p.group), out);
    out.addEventListener('click', async () => { try { await account.api.removePerson(p.name); await sync(); await openAdmin(); } catch (err) { say(err); } }); return li;
  }));
  $('removedBox').hidden = !removed.length;
  $('removedList').replaceChildren(...removed.map(x => {
    const li = el('li', 'entryrow'), back = el('button', 'link', 'Bring it back'); back.type = 'button';
    li.append(el('b', '', x.title), el('p', 'meta', `${x.author} · removed by ${x.by}`), back);
    back.addEventListener('click', async () => { try { await account.api.restore(x.id); await sync(); await openAdmin(); notice('It is back for everyone.'); } catch (err) { say(err); } }); return li;
  }));
}
$('admin').addEventListener('close', () => { $('inviteForm').reset(); $('personForm').reset(); clearAdmin(); });
async function during(form, label, work) {
  const b = form.querySelector('[type=submit]'), was = b.textContent; if (b.disabled) return;
  b.disabled = true; b.textContent = label; try { await work(); } catch (err) { say(err); } finally { b.disabled = false; b.textContent = was; }
}
$('inviteForm').addEventListener('submit', e => { e.preventDefault(); during(e.currentTarget, 'Adding…', async () => {
  const email = $('memberMail').value.trim(), who = $('memberWho').value, admin = $('memberAdmin').checked;
  if (admin && email.toLowerCase() !== account.me.email && !await sure('Make this person an admin?', `${email} will be able to change and remove every testimony, and decide who signs in.`, 'Make admin')) return;
  await account.api.invite(email, who, admin); $('inviteForm').reset(); await sync(); await openAdmin(); notice(email.toLowerCase() === account.me.email ? `You are ${who} here now.` : `${email} can sign in now. The site doesn’t email them, so let them know.`);
}); });
$('personForm').addEventListener('submit', e => { e.preventDefault(); during(e.currentTarget, 'Adding…', async () => {
  const name = $('newName').value.trim().replace(/\s+/g, ' '), group = $('newHome').value.trim(), child = $('newChild').checked, had = account.me.people.find(p => p.name.toLowerCase() === name.toLowerCase());
  if (/@/.test(name + group)) throw Error('That looks like an email. Put it under “Who can sign in” instead, and choose whose it is.');
  if (had && !await sure('Change this person?', `${had.name} will be ${child ? 'a child' : 'an adult'} in “${group}”.` + (child && !had.child ? ' Their own sign-in stops.' : ''), 'Change')) return;
  await account.api.savePerson({name: had?.name || name, group, child});
  $('personForm').reset(); await sync(); await openAdmin(); notice(`${had?.name || name} was ${had ? 'changed' : 'added'}.`);
}); });
$('pickPrivate').addEventListener('change', e => picked(e.target, async got => {
  const mine = turn; if (!account.me?.admin) return;
  const records = core.familyCopy(core.mergeRecords([], got.records).all);
  if (!await sure('Bring these in?', `${many(records.length)} and ${many(got.people.length, 'person', 'people')} will go to your family database. What is there already stays as it is.`, 'Bring them in')) return;
  const {added, here} = await account.api.importAll(records, got.people, n => notice(`Bringing in ${n} of ${records.length}…`));
  if (mine !== turn) return;
  await sync(); if ($('admin').open) await openAdmin(); notice(`${many(added)} added.` + (here ? ` ${here} were already here.` : ''));
}));
async function saveEverything() {
  const pass = await askSecret('Save a copy of everything', 'Choose a passphrase of 12 characters or more for this copy. Write it down, because it can’t be recovered.', 'Save the copy');
  if (pass === null) return;
  if (pass.length < 12) throw Error('Use a passphrase of at least 12 characters.');
  await sync(); const salt = core.random(16), v = accountView();
  download(`FAT-encrypted-${core.lagosToday()}.json`, await core.sealBackup(v.records, account.me.people, await core.deriveKey(pass, salt, core.OWN_ROUNDS), salt, core.OWN_ROUNDS));
  notice(`Saved, with ${many(v.records.length)}. It opens only with that passphrase.`);
}

// ---------- my own archive ----------

const ownSession = () => archive?.kind === 'own' ? archive.session : null;
/** Whatever can be written to now: the archive on this device, or the family's service. */
const writer = () => ['own', 'account'].includes(archive?.kind) ? archive.session : null;
function oldVault() { try { return localStorage.getItem(OLD_VAULT); } catch { return null; } }
async function ownState() { return {head: await db?.info('own').catch(() => null), old: oldVault()}; }

async function refreshTools() {
  const {head, old} = await ownState(), open = !!ownSession(), exists = !!(head || old);
  const mine = archive?.kind === 'account';
  $('toolsTitle').textContent = archive ? 'Menu' : 'My own archive'; $('accountTools').hidden = !mine; $('localTools').hidden = mine; $('makeRow').hidden = !!service;
  if (mine) { $('signedAs').textContent = `Signed in as ${account.me.email}.` + (account.me.mine.length ? ` You can add and change testimonies for ${account.me.mine.join(', ')}.` : ''); $('adminRow').hidden = $('copyRow').hidden = !account.me.admin; return; }
  $('ownForm').hidden = open; $('ownTools').hidden = !open;
  $('ownHelp').textContent = !db && !old ? 'This browser is not letting the site store anything, so a personal archive can’t be kept here.' : exists ? 'Type your own passphrase to open your own archive, the one you keep on this device.' : 'You can also keep testimonies of your own on this device. Choose a passphrase of 12 characters or more. It can’t be recovered if you lose it.';
  $('own2Field').hidden = exists; $('own2').required = !exists; $('ownGo').textContent = exists ? 'Open my archive' : 'Create my archive'; $('ownGo').disabled = !db && !old;
  $('erase').hidden = !exists || !db; await storeText();
}
async function storeText() {
  const [f, o] = db ? await Promise.all([db.count('family').then(async n => n || (await db.sealed.load() ? 1 : 0)), db.count('own')]).catch(() => [0, 0]) : [0, 0];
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
const showSaved = saved => present(archive.kind === 'account' ? accountView() : {kind: 'own', session: archive.session, records: saved.records, people: saved.people});

$('entryForm').addEventListener('submit', async e => {
  e.preventDefault();
  const session = writer(), button = $('entrySave'), key = editing || 'new', id = editing, toFamily = archive?.kind === 'account', mine = turn;
  if (!session || button.disabled) return;
  if (session.readOnly) { notice('This phone has no room to save changes.'); return; }
  button.disabled = true; const label = button.textContent; button.textContent = 'Saving…';
  try {
    const v = entryValues(), had = id ? archive.records.find(x => x.id === id) : null;
    if (id && !had) throw Error('That testimony is no longer here.');
    if (!v.mediaUrl && (v.mediaName || v.mediaType)) throw Error('Add the link to the photo, audio or document, or clear its name.');
    // A retry sends the same ID, so a lost answer never makes a second copy.
    const draft = drafts.get(key), newId = draft?.draftId || 'FAT-' + crypto.randomUUID(); if (!id) drafts.set(key, {...v, draftId: newId});
    const attached = v.mediaUrl ? [{type: v.mediaType || 'document', name: v.mediaName || 'Attachment', url: v.mediaUrl}] : [];
    const media = had?.media[0]?.url ? [...attached, ...had.media.slice(1)] : [...attached, ...(had?.media || [])];
    const next = {...had, ...v, id: id || newId, recordType: v.compilation ? 'compilation' : 'testimony', media};
    if (had) {
      // What they left alone stays exactly as it was stored.
      const left = k => v[k] === shown[k];
      for (const k of ['title', 'author', 'originalText', 'eventDate', 'eventDateText', 'submittedDate', 'category', 'sourceUrl', 'scriptures', 'notes']) if (left(k)) next[k] = had[k];
      if (left('compilation')) next.recordType = had.recordType;
      if (['mediaType', 'mediaName', 'mediaUrl'].every(left)) next.media = had.media;
      if (left('eventDate') && !left('eventDateText') && !had.eventDateText && !core.validDate(had.eventDate)) next.eventDate = '';
    }
    const record = core.clean(next), base = started;
    const saved = await session.save(() => [record], toFamily ? {base} : {}).catch(err => { throw toFamily ? Object.assign(Error(err.message + ' Your words are still here.'), {status: err.status}) : err; });
    if (mine !== turn || writer() !== session) return;
    fillEntry(); shown = entryValues(); $('entry').close(); drafts.delete(key); if ($('tools').open) $('tools').close(); showSaved(saved); scene?.celebrate(innerWidth / 2, innerHeight * .45);
    if (id) { const i = view.hits.findIndex(x => x.id === id); if (i >= 0 && readingId === id) read(i); }
    notice(toFamily ? id ? 'Saved. The version before it is kept.' : 'Added. The whole family can read it now.' : 'Testimony saved on this device.');
  } catch (err) { if (mine === turn) err.status === 401 ? notice('You were signed out. Copy your words, then sign in again.') : say(err); } finally { button.disabled = false; button.textContent = label; }
});
let followed = null;
$('followForm').addEventListener('submit', async e => {
  e.preventDefault();
  const session = writer(), id = readingId, author = $('followAuthor').value.trim(), text = $('followText').value, button = e.currentTarget.querySelector('[type=submit]');
  if (!session || !id || button.disabled) return;
  if (session.readOnly) { notice('This phone has no room to save changes.'); return; }
  if (!author || !text.trim()) { notice('Write your name and the follow-up.'); return; }
  button.disabled = true;
  try {
    // The same words keep one ID, so a lost answer never makes a second copy.
    if (followed?.key !== id + '\n' + author + '\n' + text) followed = {key: id + '\n' + author + '\n' + text, id: 'FAT-FOLLOWUP-' + crypto.randomUUID()};
    const entry = {id: followed.id, date: core.lagosToday(), author, text};
    const saved = await session.save(all => { const now = all.find(x => x.id === id); if (!now) throw Error('That testimony is no longer here.'); return now.followups.some(f => f.id === entry.id) ? [] : [core.clean({...now, followups: [...now.followups, entry]})]; });
    followed = null;
    if (writer() !== session) return;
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

let making = null; const MAKE_TITLE = $('makeTitle').textContent;
function makeMode(same) {
  making.same = same; $('makeTyped').value = '';
  making.phrase = same ? '' : core.pickWords(words);
  $('makeWords').replaceChildren(...(same ? [] : making.phrase.split(' ').map(w => el('li', '', w))));
  $('makeWords').hidden = $('makeWarn').hidden = same;
  const online = !!making.online; $('makeTitle').textContent = online ? 'Update the six-words page' : MAKE_TITLE; $('makeGo').textContent = online ? 'Lock and update' : 'Lock and download'; $('makeOther').hidden = online;
  $('makeHelp').textContent = online ? `${many(making.records.length)}, the family tree and ${making.photos.length === 1 ? '1 picture' : making.photos.length + ' pictures'} will open with your six words. Type the words your family already uses. They stay on this device.` : `${many(making.records.length)} will be locked in one file. ` + (same ? 'Type the six words your family already uses, so nobody has to learn new ones.' : 'These six words open it:');
  $('makeLabel').textContent = same ? 'Your six family words' : 'Type the six words from your paper';
  $('makeOther').textContent = same ? 'Use new words instead' : 'Show me different words';
  $('makeKeep').hidden = same || !site.family;
}
/** Locks everything on this device with the six words, then puts only the locked copy online. */
async function startOnline() {
  if (account.synced && navigator.onLine !== false) await sync().catch(() => {});
  await syncPhotos(); if (!account.api) return;
  making = {records: core.mergeRecords([], accountView().records).all, people: account.me.people, photos: [...account.photos], online: true, api: account.api};
  if (!making.records.length) throw Error('There are no testimonies on the site yet.');
  makeMode(true); $('make').showModal();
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
    const file = await core.sealFamily(job.records, typedNow, words, job.people, job.photos);
    if ((await core.openFamily(file, typedNow)).records.length !== job.records.length) throw Error('The file did not check out, so it was not saved. Try again.');
    if (making !== job || job.same !== same) return;
    const ids = new Set(job.records.map(x => x.id)), lost = before.filter(x => !ids.has(x.id)).length;
    if (lost && job.online) { if (!await sure('Go on without them?', `${lost} of the testimonies in the older copy ${lost === 1 ? 'is' : 'are'} not on your family’s site now, so the six words won’t show ${lost === 1 ? 'it' : 'them'} any more.`, 'Go on') || making !== job) return; }
    else if (lost) throw Error(`Stopped: ${lost} of the testimonies on the site now are missing from this file. Pick the newest private file.`);
    if (job.online) {
      go.textContent = 'Updating…'; const id = [...core.random(16)].map(b => b.toString(16).padStart(2, '0')).join('');
      await job.api.putLocked(file, id); const head = await service.locked();
      if (head.id !== id || await service.lockedText(head) !== file) throw Error('The new copy did not arrive whole. Try again.');
      if (making === job) $('make').close(); notice('Done. The six words now open the family tree.'); return;
    }
    download('family.locked.json', file); $('make').close(); if ($('tools').open) $('tools').close();
    notice(`Saved as family.locked.json, with ${many(job.records.length)}. ` + (same ? 'The same six words open it.' : 'Keep your six words safe.'));
  } catch (err) { say(err); } finally { for (const b of buttons) b.disabled = false; go.textContent = job.online ? 'Lock and update' : 'Lock and download'; }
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
  takeOut: () => removeOpen(), earlier: () => showEarlier(), edit() { openEntry(readingId); }, add() { openEntry(); },
  admin: () => openAdmin(), wordsPage: () => startOnline(), copy: () => saveEverything(), signout: () => signOut(), private() { $('pickPrivate').click(); },
  import() { $('pickImport').click(); },
  async backup() {
    const session = ownSession(); if (!session) return;
    const now = await session.load();
    download(`FAT-encrypted-${core.lagosToday()}.json`, await core.sealBackup(now.records, now.people, session.key, session.salt, session.iterations));
    notice('Backup saved. It opens only with your passphrase.');
  },
  async family() { const session = ownSession(); if (session) startMake(await session.load()); else $('pickFamily').click(); },
  async forget() { await db.remove('family'); await db.sealed.clear(); await storeText(); notice('Removed. The site will fetch it again next time you open it.'); },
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
  if (!$(b.dataset.open).open) $(b.dataset.open).showModal();
});
for (const d of document.querySelectorAll('dialog')) d.addEventListener('click', e => { if (e.target === d && d.id !== 'reader' && d.id !== 'entry' && d.id !== 'make' && d.id !== 'admin') d.close(); });
$('tools').addEventListener('close', () => $('ownForm').reset());
$('toMail').addEventListener('click', () => { lockAll(''); gateForms('mail'); placeOrb(); $('mail').focus(); });
$('lock').addEventListener('click', () => archive?.kind === 'account' ? signOut() : lockAll('Locked.'));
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

function startScene() {
  if (!fewerMoves.matches) scene = createScene($('sky'), {onLost: () => { scene = null; motion(); }});
  tree = createTree($('tree'));
  motion();
}
function motion() { document.documentElement.classList.toggle('three', !calm()); document.documentElement.classList.toggle('flat', !scene); }
fewerMoves.addEventListener?.('change', () => { if (fewerMoves.matches) { scene?.stop(); scene = null; motion(); if (!$('gate').hidden) growAtGate(); for (const x of document.querySelectorAll('#family .group :is(li, h3), #cards li')) { x.classList.add('grown'); x.classList.remove('rolled'); } } });

startScene(); toGate();
openDatabase().then(x => {
  db = x;
  db.count('own').then(async n => { ownHere = n > 0 || !!await db.info('own'); if (!$('gate').hidden) gateForms(); }).catch(() => {});
  // Another tab saved something in my own archive: show it here too.
  db.onChange(async shelf => { const s = ownSession(); if (shelf !== 'own' || !s || s.readOnly) return; try { const saved = await s.load(); if (ownSession() === s) showSaved(saved); } catch { lockAll('Your archive was changed in another tab. Open it again.'); } });
}, () => {}).then(comeBack);

// ---------- a person's picture ----------

let shot = null;
const SIDE = 384;
function shutPhoto() { shot?.img?.close?.(); shot = null; $('photoCanvas').getContext('2d')?.clearRect(0, 0, SIDE, SIDE); if ($('photo').open) $('photo').close(); }
function paintPhoto() {
  if (!shot) return; const {img} = shot, g = $('photoCanvas').getContext('2d'), k = SIDE / Math.min(img.width, img.height) * shot.zoom, w = img.width * k, h = img.height * k;
  shot.x = Math.min(0, Math.max(SIDE - w, shot.x)); shot.y = Math.min(0, Math.max(SIDE - h, shot.y));
  g.fillStyle = '#fff'; g.fillRect(0, 0, SIDE, SIDE); g.imageSmoothingQuality = 'high'; g.drawImage(img, shot.x, shot.y, w, h);
}
$('face').addEventListener('click', () => { if (!photoOf(view.person)) return $('pickPhoto').click(); openPhoto(null); });
function openPhoto(img) {
  const name = view.person; shutPhoto(); if (!name) return;
  $('photoTitle').textContent = `Picture of ${name.split(' ')[0]}`; $('photoEdit').hidden = $('photoSave').hidden = !img; $('photoOff').hidden = !!img || !photoOf(name); $('photoOther').textContent = img ? 'Choose another' : 'Choose a new picture'; $('photo').dataset.name = name;
  if (img) { const k = SIDE / Math.min(img.width, img.height); shot = {img, zoom: 1, x: (SIDE - img.width * k) / 2, y: (SIDE - img.height * k) * .3}; $('photoZoom').value = 1; paintPhoto(); }
  $('photo').showModal();
}
$('photoOther').addEventListener('click', () => $('pickPhoto').click());
$('pickPhoto').addEventListener('change', async e => {
  const file = e.target.files[0], mine = turn, name = view.person; e.target.value = ''; if (!file) return;
  try {
    const img = await createImageBitmap(file, {imageOrientation: 'from-image'}).catch(() => { throw Error('This picture can’t be opened here. Choose a JPG or PNG picture.'); });
    if (mine !== turn || view.person !== name) return img.close();
    openPhoto(img);
  } catch (err) { say(err); }
});
$('photoZoom').addEventListener('input', e => { if (!shot) return; const z = +e.target.value, r = z / shot.zoom, c = SIDE / 2; shot.x = c - (c - shot.x) * r; shot.y = c - (c - shot.y) * r; shot.zoom = z; paintPhoto(); });
$('photoCanvas').addEventListener('pointerdown', e => { if (!shot) return; e.target.setPointerCapture(e.pointerId); shot.from = [e.clientX, e.clientY]; });
$('photoCanvas').addEventListener('pointermove', e => { if (!shot?.from) return; const k = SIDE / e.target.getBoundingClientRect().width; shot.x += (e.clientX - shot.from[0]) * k; shot.y += (e.clientY - shot.from[1]) * k; shot.from = [e.clientX, e.clientY]; paintPhoto(); });
for (const t of ['pointerup', 'pointercancel']) $('photoCanvas').addEventListener(t, () => { if (shot) shot.from = null; });
async function savePhoto(data) {
  const name = $('photo').dataset.name, mine = turn, buttons = [$('photoSave'), $('photoOff')]; for (const b of buttons) b.disabled = true;
  try { await account.api.setPhoto(name, data); if (mine !== turn) return; await syncPhotos(); shutPhoto(); notice(data ? `${name.split(' ')[0]}’s picture is on the family tree.` : 'The picture is off.'); }
  catch (err) { if (mine === turn) say(err); }
  finally { for (const b of buttons) b.disabled = false; }
}
$('photoSave').addEventListener('click', () => { if (shot) savePhoto($('photoCanvas').toDataURL('image/jpeg', .84).split(',')[1]); });
$('photoOff').addEventListener('click', () => savePhoto(''));
$('photo').addEventListener('close', () => { if (shot) shutPhoto(); });
