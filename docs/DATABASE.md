# The database

Every device that opens the site keeps its own database, in the browser (IndexedDB, named `fat-testimonies`). Until a shared database is connected, nothing is stored anywhere else and the page may not contact any server.

| Store | Holds | Readable without the words |
|---|---|---|
| `shelves` | One row for each archive: `family`, `online` for what relatives added, and `own` if the person keeps one. Salt, number of rounds, a check value, the locked people list, the version of the family file | Salt, rounds and version |
| `records` | One row for each testimony: shelf, a random reference, a revision number, a nonce, the locked record | How many there are, and roughly how long each is |

Each testimony is locked on its own with AES-256-GCM. The key comes from the six family words, or from the person's own passphrase, and is never stored. Names, dates, titles and categories are inside the lock, so they cannot be looked up in the database itself. When an archive opens, `buildIndex` in `src/core.mjs` prepares a search index in memory, and search and the filters for person, year and category are answered from it. It goes when the page is locked or closed.

## How it behaves

- **First visit:** the six words open `family.locked.json`, and every testimony is stored in the database, locked one by one.
- **Later visits:** the database is used and the file is not downloaded again. When a new family file is published its version changes, and the whole shelf is replaced in one step.
- **A damaged copy** is replaced from the site's file.
- **A phone that allows no storage** still opens the archive. It downloads the file each time.
- **Own archive:** every save checks the revision number, so two open tabs cannot overwrite each other. One save is all or nothing.
- **Archives from before v1.0** were kept in `localStorage` under `FAT_ENCRYPTED_VAULT_V2`. They are carried over the first time the person opens their own archive, checked, and the earlier copy is left where it was.

A browser may clear its storage when a phone runs out of room. The family archive comes back by itself. A personal archive does not, so save a backup.

## The shared database

It lets relatives add testimonies from their phones, so that everyone in the family sees them. The code is in `online/`: a small Cloudflare Worker with a D1 database, on the owner's own account. `shared/online.json` holds its address. While that is empty, the page has no **Add a testimony** button and contacts nobody.

**How a relative proves they may add.** From the six words, the phone makes two separate things: a token and a key. The token goes with each request, and the service keeps only its SHA-256 hash. The key locks and unlocks testimonies and never leaves the phone. The token can't be turned into the key or the words.

| Who | Read | Add | Remove |
|---|---|---|---|
| Someone who finds the address | No | No | No |
| Anyone with the six words | Yes | Yes, up to 150 a day for the whole family | Only what the same phone added |
| The owner, with the owner's passphrase | Yes | Yes | Any entry |

- Nobody can change an entry once it is added. A wrong one is removed and added again.
- Removing wipes the locked text at once. Cloudflare can restore a database to an earlier moment for 7 days on the free plan.
- The name on an entry is what the person typed. Someone with the words could write under another person's name, or add something unwanted, and the owner removes it.
- Cloudflare sees locked text, its size, the time and the internet address of the phone. It does not see who wrote what.
- A leaked phrase lets a stranger read and add. Then choose new words for the family file, and set up a new database, because the old one goes with the old words. Save what relatives added first.
- The free plan allows 100,000 requests a day. If someone floods it, the shared part stops until midnight UTC and the rest of the site still works.

**Setting it up**

1. The owner deploys `online/` to their own Cloudflare account with the button in `online/README.md`, and accepts Cloudflare's terms themselves.
2. The address it gives, ending in `workers.dev`, goes in `shared/online.json`. Run `npm test`, push, and publish. The address is meant to be public.
3. The owner opens the site, then **Menu**, then **Connect the shared database**, and types the six words and a new owner's passphrase. This works once. If the page says it is already set up and the owner did not do it, delete the Worker and its database and start again.

`tests/online.test.mjs` runs the service against real SQLite in memory, with made-up records.
