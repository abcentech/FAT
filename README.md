# FAT — Family Altar of Testimonies

> “One generation shall praise thy works to another.” — Psalm 145:4

FAT is a **private-first family testimony archive** designed to preserve the original words, dates, people and sources of the Nathaniel family's accounts across generations.

## Current release: v0.5 (local-first)

The website is the app and, once there is one, a single locked family file. A relative types the six-word family phrase and reads, with nothing to download or set up. Nobody without the words can read anything in it. Anyone can also keep a personal archive, locked with their own passphrase and never uploaded.

**Sharing with the family**

1. On the site, tap **Make family file** and pick the private archive file. If you keep your own archive on the site, unlock it first and that is used.
2. Write the six words on paper, type them back, and tap **Lock and download**.
3. Put `family.locked.json` in `shared/`, run `npm test`, push, and publish. Never put any other family file here.
4. Give the words to family by voice or on paper.

To add testimonies later, tap **My own archive**, then **Make family file**, and pick the updated private file. Type the same six words, so the family has nothing new to learn, or choose new ones. See `SECURITY.md` for what a leaked phrase means.

**Choosing a person**

Once open, the page lists everyone and how many testimonies each has. Tap a name to read theirs. The private file can carry a `people` list that joins spellings of one name, groups the family and links records written by several people (see the schema). It travels inside the lock. Without it, each name as written is its own entry.

**Keeping your own archive**

1. Open the site and tap **Unlock / Create vault**. Choose a passphrase of 12 characters or more and type it twice.
2. Tap **Import** and pick the family file, either the private JSON archive or an encrypted backup.
3. Search by word, year, testifier or category, and read each testimony in its original words.
4. Tap **Encrypted backup** after adding anything. That file is the safest one to pass to family: it opens only with its passphrase, so send the passphrase another way.

**What it does**

- Locks the archive with AES-256-GCM under a passphrase-derived key (PBKDF2 SHA-256, 600,000 rounds, 1,000,000 for the family file, random salt and nonce).
- Keeps the event date apart from the date documented. A date can be a day, a month or a year, and is never filled in.
- Keeps the author's wording as entered, with editorial notes and dated follow-ups held separately.
- Skips records it already has, joins follow-ups made on another device, and stops an import whose wording conflicts with what is saved.
- Keeps two open tabs from overwriting each other.

## Publishing

`npm test` checks that no family records are in the repository, then runs the tests. `npm run build` makes `_site/`, which is the only thing published. To publish, open **Actions**, then **Publish to GitHub Pages**, then **Run workflow**. The published page carries a content policy that stops it contacting any server, and asks search engines not to list it.

The words come from the [EFF large word list](https://www.eff.org/dice) (CC BY 3.0 US), cut to common words of three to six letters.

## Limits you must understand

This is a **working personal-device prototype**, NOT a hosted family application. There is no server account system, authenticated sharing, password recovery, team collaboration, Google Drive/Gmail sync, media upload, or independent security audit. Data is encrypted in browser localStorage and is subject to browser storage limits (often only a few megabytes). Losing the passphrase or browser data may permanently lose entries. Export encrypted backups frequently and verify that you can restore one.

Do **not** deploy unlocked testimonies, commit Gmail messages, or copy identifiable children’s medical stories to this repository, and do not assume an encrypted local prototype provides secure multi-user permissions. If running a website version, use HTTPS and trusted devices.

## JSON import (fictional example)

```json
{
  "format":"FAT-Archive-v1",
  "testimonies":[{
    "id":"FAT-SAMPLE-001",
    "title":"A sample account — fictional",
    "author":"Sample Member",
    "originalText":"This is fictional sample text, not a family's real testimony.",
    "eventDate":"",
    "submittedDate":"2026-11-08",
    "category":"Thanksgiving",
    "sourceUrl":"",
    "notes":"",
    "visibility":"private"
  }]
}
```

The `id` should be stable across imports; do not silently merge records merely because they sound similar.

## Historical evidence and editorial policy

- The historical FAT source records reside in the owner's **restricted Google Drive and Gmail**, not in GitHub.
- An email is a *source*, not necessarily a distinct testimony. Messages can have forwards, quotations, several authors, and multiple events.
- Maintain `sourceMessageId`, sender, source URL, received timestamp, event date precision, and author attribution. Keep the original unmodified and distinguish assistant-written abstracts from quotations.
- No event date? Leave blank. No verified testimony author? Mark attribution as pending. No permission? Private.
- Never reword original text in place. Make edited summaries separate and flag uncertainty.
- Review attachments and quoted email chains before publishing or claiming an event-level catalog is complete.

## Roadmap to exceptional production quality

1. **Secure family access:** hosted app with sign-in, passkeys/MFA, invitation-only family membership, roles (admin, editor, reviewer, viewer), account recovery, and audit logs.
2. **Durable storage:** encrypted private object storage for original attachments, PostgreSQL for events and sources, granular authorization/row-level security, encrypted backups and restore testing.
3. **Research pipeline:** paginated Gmail/Drive connectors with consent, checkpointing, message-ID deduplication, MIME extraction, reply-chain separation, original-source hashes, reviewer queue, and event-level reconciliation.
4. **Better dates:** exact, month-only, year-only, inferred and unknown dates; preserve source wording and date evidence.
5. **Attachments:** private audio/photo/video uploads, device capture, transcription with human review, access-controlled streaming and deletion policies.
6. **Search:** ranked full text and scripture/person/location/category indexes, typo tolerance, family timeline, and relationship views.
7. **Publishing:** separate private vs family-shareable vs approved-public records, explicit consent, redactions, and per-record author/reviewer approval.
8. **Quality:** unit/integration/e2e tests, WCAG accessibility validation, security scans, CI, performance budgets, device/browser testing, deployment checklists.
9. **Portable archives:** signed exports, versioned schema migrations, restore/import conflict review, and a documented backup/recovery playbook.

## Development

This repository is deliberately dependency-free at this stage. Local server:

```sh
python3 -m http.server 8080
```

The current app is in `index.html`. See `SECURITY.md`, `schema/testimony.schema.json`, and `docs/RESEARCH-PROCESS.md`.

**License:** UNLICENSED, private family development. Do not publish private archival material.
