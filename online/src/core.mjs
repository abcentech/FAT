/** Testimony rules, dates, people, search and locking. No page and no storage in here, so it can be tested on its own. */

export const CATEGORIES = ['Family', 'Protection', 'Health', 'Provision', 'Ministry', 'Education', 'Business', 'Marriage', 'Children', 'Travel', 'Spiritual Growth', 'Thanksgiving', 'Other'];
export const ALGORITHM = 'PBKDF2-SHA256+AES-256-GCM';
export const OWN_ROUNDS = 600000;
export const OLD_ROUNDS = 310000;
export const FAMILY_ROUNDS = 1000000;
export const PHRASE_WORDS = 6;
const MAX_RECORDS = 50000;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const encoder = new TextEncoder(), decoder = new TextDecoder();

// ---------- dates ----------

export function validDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
/** A date may be a day, a month or a year. It is never filled in. */
export function validPartialDate(s) {
  if (/^\d{4}$/.test(s)) return validDate(s + '-01-01');
  if (/^\d{4}-\d{2}$/.test(s)) return validDate(s + '-01');
  return validDate(s);
}
export function readableDate(s) {
  if (!validPartialDate(s)) return s;
  const [y, m, d] = s.split('-');
  return (d ? Number(d) + ' ' : '') + (m ? MONTHS[Number(m) - 1] + ' ' : '') + y;
}
export function lagosToday(now = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit'}).formatToParts(now).map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}
const yearIn = s => s.match(/\b(?:19|20)\d{2}\b/)?.[0];
export const yearOf = x => (x.eventDate || yearIn(x.eventDateText) || x.submittedDate).slice(0, 4);
export const dateLabel = x => readableDate(x.eventDate) || x.eventDateText || 'Date not stated';
export const sortKey = x => x.eventDate || (yearIn(x.eventDateText) ? yearIn(x.eventDateText) + '-00-00' : x.submittedDate);

// ---------- records ----------

const text = x => typeof x === 'string' ? x : '';
const list = x => Array.isArray(x) ? x : [];
function httpsOnly(url) {
  let parsed;
  try { parsed = new URL(url); } catch { throw Error('Invalid source or attachment link'); }
  if (parsed.protocol !== 'https:') throw Error('Links must start with https://');
}

/** Checks one record and returns it in the one shape the rest of the app uses. The author's wording is never changed. */
export function clean(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error('Invalid record');
  if (list(input.followups).length > 200) throw Error('Too many follow-ups for one record');
  const x = {
    id: text(input.id),
    title: text(input.title).trim(),
    author: text(input.author).trim(),
    originalText: text(input.originalText),
    eventDate: text(input.eventDate),
    eventDateText: text(input.eventDateText).slice(0, 150),
    submittedDate: text(input.submittedDate),
    category: text(input.category) || 'Other',
    sourceUrl: text(input.sourceUrl),
    sourceMessageIds: list(input.sourceMessageIds).filter(v => typeof v === 'string').slice(0, 100),
    media: list(input.media).filter(m => m && typeof m === 'object' && ['image', 'audio', 'document'].includes(m.type) && typeof m.name === 'string').slice(0, 100).map(m => ({type: m.type, name: m.name.slice(0, 180), url: text(m.url)})),
    scriptures: text(input.scriptures).slice(0, 600),
    notes: text(input.notes),
    visibility: 'private',
    followups: list(input.followups).filter(f => f && typeof f === 'object' && text(f.text).trim() && validPartialDate(text(f.date))).map(f => ({id: text(f.id).slice(0, 140), date: f.date, author: text(f.author).slice(0, 160), text: f.text})),
    recordType: ['testimony', 'compilation'].includes(input.recordType) ? input.recordType : 'testimony',
    reviewStatus: ['unreviewed', 'extracted', 'verified'].includes(input.reviewStatus) ? input.reviewStatus : 'unreviewed',
  };
  if (!x.id || x.id.length > 140 || !x.title || x.title.length > 220 || !x.author || x.author.length > 160 || !x.originalText.trim()) throw Error('Every record needs an ID, a title, a testifier and the original words');
  if (!validPartialDate(x.submittedDate) || x.eventDate && !validPartialDate(x.eventDate)) throw Error('Invalid calendar date');
  if (!CATEGORIES.includes(x.category)) throw Error('Invalid category');
  for (const url of [x.sourceUrl, ...x.media.map(m => m.url)]) if (url) httpsOnly(url);
  return x;
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const bare = x => ({...x, followups: []});

/** Adds what is new. Follow-ups made on another device are joined. Different wording under one ID stops the whole import. */
export function mergeRecords(current, incoming) {
  const byId = new Map(current.map(x => [x.id, x])), changed = new Map(), conflicts = [];
  let added = 0, duplicates = 0;
  for (const item of incoming) {
    const had = byId.get(item.id);
    if (!had) { byId.set(item.id, item); changed.set(item.id, item); added++; continue; }
    if (same(had, item)) { duplicates++; continue; }
    if (!same(bare(had), bare(item))) { conflicts.push(item.id); continue; }
    const known = new Set(had.followups.map(f => JSON.stringify(f))), extra = item.followups.filter(f => !known.has(JSON.stringify(f)));
    if (!extra.length) { duplicates++; continue; }
    const joined = clean({...had, followups: [...had.followups, ...extra]});
    byId.set(item.id, joined); changed.set(item.id, joined); added++;
  }
  if (conflicts.length) throw Error(`Import stopped: ${conflicts.length} record ID conflict(s), including ${conflicts.slice(0, 3).join(', ')}. Nothing was changed.`);
  return {all: [...byId.values()], changed: [...changed.values()], added, duplicates};
}

// ---------- people ----------

/** The people list says who is who. It lives only in private or locked data. A damaged one is ignored. */
export function cleanPeople(input) {
  const short = (v, n) => text(v).trim().slice(0, n);
  const strings = (v, n, max) => [...new Set(list(v).filter(s => typeof s === 'string' && s.trim()).map(s => s.slice(0, n)))].slice(0, max);
  const seen = new Set();
  return list(input).slice(0, 500).filter(p => p && typeof p === 'object')
    .map(p => ({name: short(p.name, 120), also: short(p.also, 160), group: short(p.group, 80), aka: strings(p.aka, 160, 40), with: strings(p.with, 140, 2000), child: p.child === true}))
    .filter(p => p.name && !seen.has(p.name) && seen.add(p.name));
}
/** Everyone with a testimony, and children without one, spellings joined. `everyone` keeps the rest of the list too. Names the list doesn't know still get their own entry. */
export function peopleIn(records, people, everyone = false) {
  const known = new Set(people.flatMap(p => [p.name, ...p.aka]));
  const rest = [...new Set(records.map(x => x.author))].filter(a => !known.has(a)).sort((a, b) => a.localeCompare(b));
  return [...people, ...rest.map(name => ({name, also: '', group: people.length ? 'More of the family' : '', aka: [], with: [], child: false}))]
    .map(p => {
      const names = new Set([p.name, ...p.aka]), shared = new Set(p.with);
      const mine = x => names.has(x.author) || shared.has(x.id);
      return {...p, mine, count: records.filter(mine).length};
    })
    .filter(p => p.count || p.child || everyone);
}

/** Whose testimonies a signed-in person may add and change: their own, and those of the children in their household. */
export function namesFor(person, people) {
  const me = people.find(p => p.name === person);
  if (!me) return [];
  return [me, ...people.filter(p => p.child && p !== me && !me.child && p.group && p.group === me.group)];
}

// ---------- quick search ----------

const fold = s => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’‘]/g, "'");

/** Built once when an archive opens, then every search and filter is answered from memory. */
export function buildIndex(records, family) {
  const rows = records.map(record => {
    const who = family.filter(p => p.mine(record));
    return {
      record, year: yearOf(record), key: sortKey(record), who: new Set(who.map(p => p.name)),
      title: fold(record.title),
      hay: fold([record.title, record.author, ...who.flatMap(p => [p.name, p.also]), record.originalText, record.notes, record.category, record.eventDate, dateLabel(record), record.submittedDate, record.scriptures, ...record.followups.flatMap(f => [f.author, f.text]), record.recordType].join('\n')),
    };
  }).sort((a, b) => b.key.localeCompare(a.key));
  return {
    find({query = '', person = '', year = '', category = ''} = {}) {
      const words = fold(query).split(/\s+/).filter(Boolean);
      const hits = rows.filter(r => (!person || r.who.has(person)) && (!year || r.year === year) && (!category || r.record.category === category) && words.every(w => r.hay.includes(w)));
      if (words.length) hits.sort((a, b) => words.filter(w => b.title.includes(w)).length - words.filter(w => a.title.includes(w)).length);
      return hits.map(r => r.record);
    },
    years(person = '') {
      const count = new Map();
      for (const r of rows) if (!person || r.who.has(person)) count.set(r.year, (count.get(r.year) || 0) + 1);
      return [...count].sort((a, b) => b[0].localeCompare(a[0]));
    },
    categories(person = '') {
      const found = new Set(rows.filter(r => !person || r.who.has(person)).map(r => r.record.category));
      return CATEGORIES.filter(c => found.has(c));
    },
  };
}

// ---------- locking ----------

export const random = n => crypto.getRandomValues(new Uint8Array(n));
export function toBase64(bytes) {
  const a = new Uint8Array(bytes);
  let s = '';
  for (let i = 0; i < a.length; i += 8192) s += String.fromCharCode(...a.subarray(i, i + 8192));
  return btoa(s);
}
export const fromBase64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

export async function deriveKey(secret, salt, iterations) {
  const material = await crypto.subtle.importKey('raw', encoder.encode(secret), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({name: 'PBKDF2', salt, iterations, hash: 'SHA-256'}, material, {name: 'AES-GCM', length: 256}, false, ['encrypt', 'decrypt']);
}
/** Locks any value. A new nonce every time. */
export async function lock(value, key) {
  const iv = random(12);
  return {iv, data: new Uint8Array(await crypto.subtle.encrypt({name: 'AES-GCM', iv}, key, encoder.encode(JSON.stringify(value))))};
}
export async function unlock({iv, data}, key) {
  return JSON.parse(decoder.decode(await crypto.subtle.decrypt({name: 'AES-GCM', iv}, key, data)));
}
export async function fingerprint(s) {
  return toBase64(await crypto.subtle.digest('SHA-256', encoder.encode(s)));
}
/** True when a lock would not open with the words given. */
export const wrongSecret = err => err?.name === 'OperationError';

function readArchive(value) {
  if (!Array.isArray(value?.testimonies) || value.testimonies.length > MAX_RECORDS) throw Error('Invalid or oversized archive');
  return {records: value.testimonies.map(clean), people: cleanPeople(value.people), photos: cleanPhotos(value.photos)};
}
/** Pictures by name. Only plain JPEGs are let through. */
export const cleanPhotos = list => (Array.isArray(list) ? list : []).filter(x => Array.isArray(x) && typeof x[0] === 'string' && /^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(x[1])).slice(0, 500).map(([name, data]) => [name, data]);

/** The personal backup file. The page before this one reads and writes the same format. */
export async function sealBackup(records, people, key, salt, iterations) {
  const {iv, data} = await lock({testimonies: records, people}, key);
  return JSON.stringify({format: 'FAT-Encrypted-v2', algorithm: ALGORITHM, iterations, salt: toBase64(salt), iv: toBase64(iv), ciphertext: toBase64(data)});
}
export async function openBackup(raw, secret) {
  const e = JSON.parse(raw);
  if (e.format !== 'FAT-Encrypted-v2' || e.algorithm !== ALGORITHM || ![OLD_ROUNDS, OWN_ROUNDS].includes(e.iterations)) throw Error('Unsupported encrypted archive');
  const salt = fromBase64(e.salt), key = await deriveKey(secret, salt, e.iterations);
  return {...readArchive(await unlock({iv: fromBase64(e.iv), data: fromBase64(e.ciphertext)}, key)), key, salt, iterations: e.iterations};
}

/** Reads any file a person may pick. `askSecret` is called only for a locked backup. */
export async function readPickedFile(raw, askSecret) {
  const e = JSON.parse(raw);
  if (e.format === 'FAT-Family-v1') throw Error('This is the locked family file for the website. It can’t be opened here.');
  if (e.format === 'FAT-Encrypted-v2') {
    const secret = await askSecret();
    if (!secret) return null;
    try { return await openBackup(raw, secret); } catch (err) { throw wrongSecret(err) ? Error('That passphrase does not open this backup.') : err; }
  }
  if (e.format !== 'FAT-Archive-v1') throw Error('This is not a testimonies file.');
  return readArchive(e);
}

// ---------- the family phrase and file ----------

export function pickWords(words, n = PHRASE_WORDS) {
  if (new Set(words).size < 2500) throw Error('The word list is missing, so no family phrase can be made here.');
  const limit = Math.floor(2 ** 32 / words.length) * words.length, out = [];
  while (out.length < n) {
    const [x] = crypto.getRandomValues(new Uint32Array(1));
    if (x < limit) out.push(words[x % words.length]);
  }
  return out.join(' ');
}
export const tidyPhrase = s => s.normalize('NFKC').toLowerCase().replace(/[^a-z]+/g, ' ').trim();
export function phraseProblem(phrase, words) {
  const typed = tidyPhrase(phrase).split(' ').filter(Boolean);
  if (typed.length !== PHRASE_WORDS) return `The family phrase has six words. You typed ${typed.length}.`;
  const odd = typed.find(w => !words.includes(w));
  return odd ? `Check the spelling of “${odd}”. It isn’t one of the phrase words.` : '';
}
/** Mailbox links and message numbers help nobody but the owner, so they stay out of the shared file. */
export function familyCopy(records) {
  const mailbox = url => /^https:\/\/mail\./i.test(url);
  return records.map(x => ({...x, sourceMessageIds: [], sourceUrl: mailbox(x.sourceUrl) ? '' : x.sourceUrl, media: x.media.filter(m => !mailbox(m.url))}));
}
export async function sealFamily(records, phrase, words, people = [], photos = []) {
  const problem = phraseProblem(phrase, words);
  if (problem) throw Error(problem);
  const salt = random(16), iv = random(12), key = await deriveKey(tidyPhrase(phrase), salt, FAMILY_ROUNDS);
  const body = encoder.encode(JSON.stringify({testimonies: familyCopy(records), people, ...(photos.length && {photos})}));
  // Spaces round the size up to 64 KB, so the file gives no exact count away.
  const padded = new Uint8Array(Math.ceil(body.length / 65536) * 65536).fill(32);
  padded.set(body);
  const data = await crypto.subtle.encrypt({name: 'AES-GCM', iv}, key, padded);
  return JSON.stringify({format: 'FAT-Family-v1', algorithm: ALGORITHM, iterations: FAMILY_ROUNDS, salt: toBase64(salt), iv: toBase64(iv), ciphertext: toBase64(data)});
}
export function familyLock(raw) {
  const e = JSON.parse(raw);
  if (e.format !== 'FAT-Family-v1' || e.algorithm !== ALGORITHM || e.iterations !== FAMILY_ROUNDS) throw Error('Unsupported family file');
  return {salt: fromBase64(e.salt), iv: fromBase64(e.iv), data: fromBase64(e.ciphertext)};
}
export async function openFamily(raw, phrase) {
  const e = familyLock(raw), key = await deriveKey(tidyPhrase(phrase), e.salt, FAMILY_ROUNDS);
  return {...readArchive(await unlock(e, key)), key, salt: e.salt};
}
