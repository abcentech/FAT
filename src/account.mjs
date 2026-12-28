/** Talks to the family's own service: signing in, reading, saving and the admin page. Nothing else on the site uses the network. */
import {clean, cleanPeople} from './core.mjs';

export class AccountError extends Error { constructor(message, status = 0) { super(message); this.status = status; } }

export function accountService(address, fetcher = (...a) => fetch(...a)) {
  async function call(path, {method = 'GET', token, body} = {}) {
    let response, out = {};
    try {
      response = await fetcher(address + path, {method, mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', signal: AbortSignal.timeout?.(30000), headers: {...(token && {Authorization: 'Bearer ' + token}), ...(body && {'Content-Type': 'application/json'})}, body: body && JSON.stringify(body)});
      out = await response.json();
    } catch { if (!response || response.ok) throw new AccountError('The family service can’t be reached. Check your connection.'); }
    if (!response.ok) throw new AccountError(out.error || 'The family service had a problem. Try again later.', response.status);
    return out;
  }
  const about = me => ({...me, people: cleanPeople(me.people)});
  const one = id => '/records/' + encodeURIComponent(id);
  return {
    askCode: email => call('/code', {method: 'POST', body: {email}}),
    async signIn(email, code) { const {token, me} = await call('/session', {method: 'POST', body: {email, code}}); return {token, me: about(me)}; },
    /** The newest copy for the six family words: which one it is, and its locked text. */
    locked: () => call('/locked'),
    async lockedText({id, parts}) { let text = ''; for (let i = 0; i < parts; i++) text += (await call(`/locked?id=${id}&part=${i}`)).data; return text; },
    /** Everything this person may do, once signed in. */
    with(token) {
      const go = (path, options) => call(path, {...options, token});
      return {
        me: async () => about(await go('/me')),
        signOut: () => go('/session', {method: 'DELETE'}),
        /** Everything added, changed or removed since `after`. */
        async news(after = 0) {
          // One testimony can show up on two pages if it changes meanwhile. The newest row is the one that counts.
          const rows = new Map(); let more = true, last = after;
          while (more) {
            const page = await go('/records?after=' + last);
            for (const row of page.rows) { last = Math.max(last, row.ver); rows.set(row.id, row); }
            more = page.more && page.rows.length > 0;
          }
          const all = [...rows.values()], changed = all.filter(x => x.record).map(x => ({ver: x.ver, record: clean(x.record)})), gone = all.filter(x => !x.record).map(x => x.id);
          return {changed, gone, last};
        },
        /** Pictures added, changed or taken off since `after`. Only a plain JPEG is let through. */
        async photos(after = 0) {
          const rows = new Map(); let more = true, last = after;
          while (more) {
            const page = await go('/photos?after=' + last);
            for (const r of page.rows) { last = Math.max(last, r.ver); rows.set(r.name, /^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(r.data) ? r.data : ''); }
            more = page.more && page.rows.length > 0;
          }
          return {rows: [...rows], last};
        },
        async putLocked(text, id) {
          const size = 9e5, parts = Math.ceil(text.length / size);
          for (let part = 0; part < parts; part++) await go('/admin/locked', {method: 'PUT', body: {id, part, parts, data: text.slice(part * size, (part + 1) * size)}});
        },
        setPhoto: (name, photo) => go('/admin/photo', {method: 'PUT', body: {name, photo}}),
        save: (record, base) => go(one(record.id), {method: 'PUT', body: {record, base}}),
        remove: (id, base) => go(`${one(id)}?base=${base}`, {method: 'DELETE'}),
        history: async id => (await go(one(id) + '/history')).versions.map(v => ({...v, record: clean(v.record)})),
        restore: (id, ver) => go(one(id) + '/restore', {method: 'POST', body: {ver}}),
        members: async () => (await go('/admin/members')).members,
        invite: (email, person, admin) => go('/admin/members', {method: 'PUT', body: {email, person, admin}}),
        uninvite: email => go('/admin/members?email=' + encodeURIComponent(email), {method: 'DELETE'}),
        savePerson: person => go('/admin/person', {method: 'PUT', body: person}),
        orderHomes: homes => go('/admin/homes', {method: 'PUT', body: {homes}}),
        removePerson: name => go('/admin/person?name=' + encodeURIComponent(name), {method: 'DELETE'}),
        removed: async () => (await go('/admin/removed')).removed,
        async importAll(records, people, step = () => {}) {
          let added = 0, here = 0;
          for (let i = 0; i < Math.max(1, records.length); i += 40) {
            const r = await go('/admin/import', {method: 'POST', body: {records: records.slice(i, i + 40), people: i ? [] : people}});
            added += r.added; here += r.here; step(Math.min(records.length, i + 40));
          }
          return {added, here};
        },
      };
    },
  };
}
