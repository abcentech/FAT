# The database

Every device that opens the site keeps its own database, in the browser (IndexedDB, named `fat-testimonies`). Nothing is stored anywhere else, and the page may not contact any server.

| Store | Holds | Readable without the words |
|---|---|---|
| `shelves` | One row for each archive: `family`, and `own` if the person keeps one. Salt, number of rounds, a check value, the locked people list, the version of the family file | Salt, rounds and version |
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

## Adding an online database

The page uses only the functions that `openDatabase()` returns: `info`, `open`, `replace`, `remove`, `count`, `onChange`, and `load` and `save` on an open shelf. An online store should offer a shelf with the same `load` and `save`, and receive only records that were locked on the phone.
