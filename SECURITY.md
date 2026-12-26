# FAT security and privacy

**Status: experimental, not production audited.**

- Treat this repository and its whole history as PUBLIC, because GitHub Pages serves the app from it. It holds only application code, fictional examples and documentation. Family records never go in it, locked or unlocked.
- NEVER push real testimony texts, scans, medical records, audio, children’s names, emails, original message-ID inventories, source authentication credentials, private Drive export JSON, or password recovery material to GitHub.
- The local app encrypts records using Web Crypto AES-256-GCM, with a PBKDF2 SHA-256 310,000-iteration passphrase-derived key. Random salt and 96-bit per-backup IVs are used. Passphrases and derived keys are not saved to localStorage.
- Browser localStorage is a limited-capacity data store and not secure from malware or script injection on the same origin. Use only trusted devices, HTTPS/localhost, strict code review, and browser hardening.
- No family user permissions are implemented in the prototype. A field reading `visibility: private` is not a substitute for real server-side authorization.
- The user is responsible for maintaining an encrypted backup and its passphrase. No recovery facility exists.
- No analytics, trackers or third-party scripts should be added by default.
- Source links may reveal private mailbox account context. Protect exports, backups, and browser devices.
- Production development requires external penetration/security review, threat modelling, CSP, encrypted server backups, MFA, least privilege, audit logs, reviewed consent for children and health details, secure attachment scanning, deletion workflows and recovery drills.
