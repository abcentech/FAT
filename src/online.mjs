/**
 * The shared database that relatives add to. Off until `shared/online.json` names one.
 *
 * Each testimony is locked on the phone before it is sent. From the six words the phone makes two separate things:
 * a token that lets it read and add, and a key that unlocks. Only the token is ever sent.
 */
import {random, toBase64, fromBase64, lock, unlock, clean} from './core.mjs';

const encoder = new TextEncoder(), ROUNDS = 1000000, OWNER_ROUNDS = 600000;
const urlSafe = bytes => toBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
export const isOnlineId = id => /^FAT-ADD-[0-9a-f-]{36}$/.test(id);

async function stretch(secret, purpose, rounds) {
  const salt = await crypto.subtle.digest('SHA-256', encoder.encode(purpose));
  const raw = await crypto.subtle.importKey('raw', encoder.encode(secret), 'PBKDF2', false, ['deriveBits']);
  return crypto.subtle.importKey('raw', await crypto.subtle.deriveBits({name: 'PBKDF2', salt, iterations: rounds, hash: 'SHA-256'}, raw, 256), 'HKDF', false, ['deriveBits', 'deriveKey']);
}
const part = info => ({name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: encoder.encode(info)});
const tokenFrom = async (base, info) => urlSafe(await crypto.subtle.deriveBits(part(info), base, 256));

export async function familyKeys(phrase, address) {
  const base = await stretch(phrase, 'FAT-Online-v1 ' + address, ROUNDS);
  return {token: await tokenFrom(base, 'door'), key: await crypto.subtle.deriveKey(part('testimonies'), base, {name: 'AES-GCM', length: 256}, false, ['encrypt', 'decrypt'])};
}
export const ownerToken = async (pass, address) => tokenFrom(await stretch(pass, 'FAT-Owner-v1 ' + address, OWNER_ROUNDS), 'owner');

/** Spaces round the length up, so the size says little about what was written. */
export async function lockEntry(record, key) {
  const text = JSON.stringify(record), {iv, data} = await lock({text: text + ' '.repeat((2048 - text.length % 2048) % 2048)}, key);
  return {id: record.id, iv: toBase64(iv), data: toBase64(data)};
}
/** An entry that is damaged, or not made with this family's words, is left out and the rest still show. */
export async function openEntry(row, key) {
  try {
    const record = clean(JSON.parse((await unlock({iv: fromBase64(row.iv), data: fromBase64(row.data)}, key)).text));
    return isOnlineId(record.id) && record.id === row.id ? record : null;
  } catch { return null; }
}

export class OnlineError extends Error { constructor(message, status = 0) { super(message); this.status = status; } }

export function onlineDatabase(address, fetcher = (...a) => fetch(...a)) {
  async function call(path, {method = 'GET', token, remove, body} = {}) {
    let response, out = {};
    try {
      response = await fetcher(address + path, {method, mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', signal: AbortSignal.timeout?.(20000),
        headers: {...(token && {Authorization: 'Bearer ' + token}), ...(remove && {'X-Remove': remove}), ...(body && {'Content-Type': 'application/json'})}, body: body && JSON.stringify(body)});
      out = await response.json();
    } catch { if (!response || response.ok) throw new OnlineError('The shared database can’t be reached. Check your connection.'); }
    if (!response.ok) throw new OnlineError(out.error || 'The shared database had a problem. Try again later.', response.status);
    return out;
  }
  return {
    ready: async () => (await call('/')).ready === true,
    setup: (family, owner) => call('/setup', {method: 'POST', body: {family, owner}}),
    /** Everything added or removed since `after`. */
    async news(keys, after = 0) {
      const added = [], gone = []; let more = true, last = after;
      while (more) {
        const page = await call('/entries?after=' + last, {token: keys.token});
        for (const row of page.entries) { last = Math.max(last, row.ver); if (row.gone) gone.push(row.id); else { const record = await openEntry(row, keys.key); if (record) added.push(record); } }
        more = page.more && page.entries.length > 0;
      }
      return {added, gone, last};
    },
    add: async (keys, record, remover) => call('/entries', {method: 'POST', token: keys.token, body: {...await lockEntry(record, keys.key), remover}}),
    remove: (keys, id, token) => call('/entries/' + id, {method: 'DELETE', token: keys.token, remove: token}),
  };
}
export const newDeviceSecret = () => urlSafe(random(32));
/** The token that lets this phone remove what it added. */
export async function removerFor(deviceSecret, id) { return urlSafe(await crypto.subtle.digest('SHA-256', encoder.encode(deviceSecret + ' ' + id))); }
