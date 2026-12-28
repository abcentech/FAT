/**
 * The database on each device: IndexedDB, with every testimony locked on its own.
 *
 * A shelf holds one archive: "family" (the locked file) or "own" (what a person records here). A signed-in person's copy
 * is one locked snapshot, under a key that this browser made and will not hand out. See docs/DATABASE.md.
 *
 *   shelves  {name, salt, iterations, check, people, version, legacy}   check opens only with the right words
 *   records  {shelf, ref, rev, iv, data}                                ref is random; nothing here can be read
 */
import {deriveKey, lock, unlock, random, toBase64, clean, cleanPeople} from './core.mjs';

const NAME = 'fat-testimonies', CHECK = 'open';

const done = request => new Promise((ok, no) => { request.onsuccess = () => ok(request.result); request.onerror = () => no(request.error); });
const finished = tx => new Promise((ok, no) => {
  tx.oncomplete = () => ok();
  tx.onabort = tx.onerror = () => no(tx.error?.name === 'QuotaExceededError' ? Error('This phone has no room left for the archive. Nothing was changed.') : tx.error || Error('Nothing was saved. Please try again.'));
});

export async function openDatabase(idb = globalThis.indexedDB, name = NAME) {
  const request = idb.open(name, 1);
  request.onupgradeneeded = () => {
    request.result.createObjectStore('shelves', {keyPath: 'name'});
    request.result.createObjectStore('records', {keyPath: ['shelf', 'ref']});
  };
  const db = await done(request);
  db.onversionchange = () => db.close();
  const range = shelf => IDBKeyRange.bound([shelf, ''], [shelf, '\uffff']);
  const read = store => db.transaction(store).objectStore(store);

  const info = shelf => done(read('shelves').get(shelf));

  /** Opens a shelf with a secret. Gives null when the shelf is empty; throws wrongSecret when the words are wrong. */
  async function open(shelf, secret, given) {
    const head = await info(shelf);
    if (!head) return null;
    const key = given || await deriveKey(secret, head.salt, head.iterations);
    if (await unlock(head.check, key) !== CHECK) throw Error('Damaged archive');
    return session(shelf, key, head);
  }

  /** Replaces a whole shelf in one step: all of it is saved or none of it. With `ifEmpty` it gives null instead of touching a shelf that is there. */
  async function replace(shelf, {records, people, key, salt, iterations, version = '', legacy = ''}, {ifEmpty = false} = {}) {
    const rows = await Promise.all(records.map(r => seal(shelf, r, key)));
    const head = {name: shelf, salt, iterations, check: await lock(CHECK, key), people: await lock(people, key), version, legacy};
    const tx = db.transaction(['shelves', 'records'], 'readwrite'), store = tx.objectStore('records'), over = finished(tx);
    if (ifEmpty && await done(tx.objectStore('shelves').get(shelf))) { await over; return null; }
    store.delete(range(shelf));
    for (const row of rows) store.put(row);
    tx.objectStore('shelves').put(head);
    await over;
    return session(shelf, key, head);
  }
  async function seal(shelf, record, key, ref = toBase64(random(12)), rev = 1) {
    return {shelf, ref, rev, ...await lock(record, key)};
  }

  function session(shelf, key, head) {
    return {
      key, salt: head.salt, iterations: head.iterations,
      /** Always the newest saved copy, so two open tabs never work from old data. */
      async load() {
        const [rows, now] = await Promise.all([done(read('records').getAll(range(shelf))), info(shelf)]);
        if (!now) throw Error('This archive was removed in another tab.');
        const records = await Promise.all(rows.map(async row => ({row, record: clean(await unlock(row, key))})));
        return {rows: new Map(records.map(x => [x.record.id, x.row])), records: records.map(x => x.record), people: cleanPeople(await unlock(now.people, key)), version: now.version, legacy: now.legacy};
      },
      /** `change` gets what is saved now and returns the records to add or update. If another tab saved first, it runs again. */
      async save(change, {people, legacy} = {}) {
        for (let attempt = 0; attempt < 5; attempt++) {
          const now = await this.load(), changed = change(now.records, now.people), before = now.rows;
          const rows = await Promise.all(changed.map(r => { const had = before.get(r.id); return seal(shelf, r, key, had?.ref, (had?.rev || 0) + 1); }));
          const locked = people?.length ? await lock(people, key) : null;
          const tx = db.transaction(['shelves', 'records'], 'readwrite'), store = tx.objectStore('records'), over = finished(tx);
          let stale = false;
          const shelfNow = await done(tx.objectStore('shelves').get(shelf));
          const ids = await done(store.getAllKeys(range(shelf)));
          if (!shelfNow || ids.length !== before.size) stale = true;
          for (const row of rows) { const had = stale ? null : await done(store.get([shelf, row.ref])); if (!stale && (had?.rev || 0) !== row.rev - 1) stale = true; }
          if (!stale) {
            for (const row of rows) store.put(row);
            if (locked || legacy !== undefined) tx.objectStore('shelves').put({...shelfNow, ...(locked && {people: locked}), ...(legacy !== undefined && {legacy})});
          }
          await over;
          if (!stale) { announce(shelf); return this.load(); }
          if (!shelfNow) throw Error('This archive was removed in another tab.');
        }
        throw Error('Another tab was saving at the same moment. Please try again.');
      },
    };
  }

  async function remove(shelf) {
    const tx = db.transaction(['shelves', 'records'], 'readwrite');
    tx.objectStore('records').delete(range(shelf));
    tx.objectStore('shelves').delete(shelf);
    await finished(tx);
    announce(shelf);
  }
  async function put(row) { const tx = db.transaction('shelves', 'readwrite'); tx.objectStore('shelves').put(row); await finished(tx); }
  const snapshot = {
    async save(value) {
      let key = (await info('snapshot-key'))?.key;
      if (!key) { key = await crypto.subtle.generateKey({name: 'AES-GCM', length: 256}, false, ['encrypt', 'decrypt']); await put({name: 'snapshot-key', key}); }
      await put({name: 'snapshot', ...await lock(value, key)});
    },
    async load() {
      const [key, row] = await Promise.all([info('snapshot-key'), info('snapshot')]);
      return key?.key && row ? unlock(row, key.key).catch(() => null) : null;
    },
    async clear() { const tx = db.transaction('shelves', 'readwrite'); tx.objectStore('shelves').delete('snapshot'); tx.objectStore('shelves').delete('snapshot-key'); await finished(tx); },
  };

  /** The locked text of the copy for the six family words, kept just as it came. */
  const sealed = {save: (id, text) => put({name: 'sealed', id, text}), load: () => info('sealed'), async clear() { const tx = db.transaction('shelves', 'readwrite'); tx.objectStore('shelves').delete('sealed'); await finished(tx); }};

  async function count(shelf) { return done(read('records').count(range(shelf))); }

  const channel = globalThis.BroadcastChannel ? new BroadcastChannel(name) : null;
  const announce = shelf => channel?.postMessage(shelf);
  const onChange = fn => { if (channel) channel.onmessage = e => fn(e.data); };
  return {info, snapshot, sealed, open, replace, remove, count, onChange, close: () => { channel?.close(); db.close(); }};
}
