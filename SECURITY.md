# FAT security and privacy

**Status: experimental, not production audited.**

- Treat this repository and its whole history as PUBLIC, because GitHub Pages serves the app from it. It holds only application code, fictional examples and documentation. The only family record allowed in it is `shared/family.locked.json`, made on the site with **Make family file**. Unlocked records, personal backups and the phrase never go in it. Run `npm test` before every push, because a push is public at once.
- NEVER push real testimony texts, scans, medical records, audio, children’s names, emails, original message-ID inventories, source authentication credentials, private Drive export JSON, or password recovery material to GitHub.
- The local app encrypts records using Web Crypto AES-256-GCM, with a PBKDF2 SHA-256 passphrase-derived key (600,000 rounds for a personal archive, 310,000 for ones made before v0.4). Random salt and 96-bit per-backup IVs are used. Passphrases and derived keys are never saved.
- The browser database on each device holds a locked copy of the family file, and the personal archive if there is one. What it shows without the words is in `docs/DATABASE.md`. It is not secure from malware or script injection on the same origin. Use only trusted devices, HTTPS/localhost, strict code review, and browser hardening.
- Permissions are checked by the service in `online/`, never by the page. A field reading `visibility: private` is not a substitute for real server-side authorization.
- The user is responsible for maintaining an encrypted backup and its passphrase. No recovery facility exists.
- No analytics, trackers or third-party scripts should be added by default.
- Source links may reveal private mailbox account context. Protect exports, backups, and browser devices.
- Production development requires external penetration/security review, threat modelling, CSP, encrypted server backups, MFA, least privilege, audit logs, reviewed consent for children and health details, secure attachment scanning, deletion workflows and recovery drills.

## The locked family file

- The page itself picks six words at random from 2,785 simple ones, using the browser's secure random source, and accepts no other phrase for this file. That is about 68 bits, behind 1,000,000 rounds of PBKDF2 with a fresh salt.
- The phrase is shown once, on the device that makes the file. It is never saved or sent. Nobody can recover it.
- Anyone can download the locked file and keep it for ever. A phrase that leaks cannot be taken back: choose new words for the next file, but the old one stays in the history and still opens with the old words. The page lets a new file reuse words only after they have opened the file that is live.
- Only the lock's own fields are readable. The size is rounded up to 64 KB, so it gives no exact count.
- Anyone who has the words can read and copy everything. There are no separate accounts or per-person permissions.

## Signing in by email

- Off until `shared/online.json` says `"signin": true`. The page's content policy then allows that one address and no other.
- Reading needs a one-time code sent to an invited email. Permissions, limits and versions are enforced in the Worker, and tested in `tests/account.test.mjs`.
- Testimonies are stored as readable text in the owner's Cloudflare account. That account, and the mailbox of each invited person, are what protect them. Use two-step sign-in on both.
- No relative's or admin's email goes in this repository. The admin's email and the code service's project ID are secrets in Cloudflare.
- While `shared/family.locked.json` is on the site, the six words still open that file. Taking it off the site does not take it out of this repository's history.
- The page keeps the sign-in token in `localStorage`. The content policy allows no script but the site's own.
