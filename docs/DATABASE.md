# The database

There are two databases. One is on each device, in the browser (IndexedDB, named `fat-testimonies`). The other is the family's own, behind the sign-in, and is described at the end. Until signing in is switched on, the page may not contact any server.

| Store | Holds | Readable without the words |
|---|---|---|
| `shelves` | One row for each archive: `family`, and `own` if the person keeps one. Salt, number of rounds, a check value, the locked people list, the version of the family file | Salt, rounds and version |
| `records` | One row for each testimony: shelf, a random reference, a revision number, a nonce, the locked record | How many there are, and roughly how long each is |

A signed-in person's copy is one locked snapshot in `shelves`, under a key that the browser makes and will not hand out. It is there so the page opens at once and can be read with no connection. Someone who can use the unlocked phone can open it. **Sign out** deletes it, with its key.

Each testimony is locked on its own with AES-256-GCM. The key comes from the six family words, or from the person's own passphrase, and is never stored. Names, dates, titles and categories are inside the lock, so they cannot be looked up in the database itself. When an archive opens, `buildIndex` in `src/core.mjs` prepares a search index in memory, and search and the filters for person, year and category are answered from it. It goes when the page is locked or closed.

## How it behaves

- **First visit:** the six words open `family.locked.json`, and every testimony is stored in the database, locked one by one.
- **Later visits:** the database is used and the file is not downloaded again. When a new family file is published its version changes, and the whole shelf is replaced in one step.
- **A damaged copy** is replaced from the site's file.
- **A phone that allows no storage** still opens the archive. It downloads the file each time.
- **Own archive:** every save checks the revision number, so two open tabs cannot overwrite each other. One save is all or nothing.
- **Archives from before v1.0** were kept in `localStorage` under `FAT_ENCRYPTED_VAULT_V2`. They are carried over the first time the person opens their own archive, checked, and the earlier copy is left where it was.

A browser may clear its storage when a phone runs out of room. The family archive comes back by itself. A personal archive does not, so save a backup.

## The family's database

It is a small Cloudflare Worker with a D1 database, on the owner's own account. The code is in `online/`. `shared/online.json` holds its address, and the page uses it only when `signin` is `true` there.

People type their email and get a one-time code. Only emails that an admin has put on the list get one. The codes are made, mailed and checked by Descope, on the owner's own free account.

| Who | Read | Add and change | Remove | Bring back, invite, import |
|---|---|---|---|---|
| Someone not on the list | No | No | No | No |
| A parent | Everything | Their own and their children's | Their own and their children's | An earlier version of those |
| An admin | Everything | Everything | Everything | Yes |

- **Homes.** The family list puts people in homes (`group`) and marks children (`child`). Children have no sign-in. Their parents add for them.
- **Nothing is overwritten.** The version before each change is kept, and a removed testimony stays until an admin brings it back. If two people change the same one, the second is told.
- **Original words.** A follow-up is the way to add to a testimony. Changing one is allowed for its own author, and the first wording stays under **Earlier versions**.
- **Signing in lasts 30 days** on a phone, or until **Sign out**. Taking an email off the list ends it at once. The service keeps only a SHA-256 hash of each phone's token.
- **Limits.** Five codes in half an hour and six tries in 15 minutes for each email.
- **Who else could read it.** Testimonies are stored as readable text, because an email code can't unlock anything by itself. So whoever gets into the owner's Cloudflare account, or an invited person's mailbox, can read them. Both need a strong password and two-step sign-in. Descope sees the emails, never a testimony.

**Setting it up**

1. The owner deploys `online/` to their own Cloudflare account (see `online/README.md`), and opens a free Descope account.
2. In Cloudflare, under the Worker's **Settings**, **Variables and Secrets**, they add two of type **Secret**: `DESCOPE_PROJECT_ID`, and `ADMIN_EMAIL`, the first admin's email. Neither goes in this repository.
3. The Worker's address goes in `shared/online.json` with `"signin": true`. Run `npm test`, push, and publish.
4. The admin signs in, opens **Menu**, **Admin page**, brings in the private file, and adds each parent's email.

`tests/account.test.mjs` runs the service against real SQLite in memory, with made-up people.

## Pictures and the six-words page

- **Pictures.** `photos` holds one small square JPEG per person, made in the admin's browser. Only signed-in family can fetch them.
- **Six-words page.** On the admin page, "Update the six-words page" locks the testimonies, the tree and the pictures with the family words in the browser, and sends only the locked text to `locked`. Anyone can fetch that text, and nobody can read it without the words. A new copy takes over only when all its parts have arrived.
