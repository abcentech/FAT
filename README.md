# FAT — Family Altar of Testimonies

> “One generation shall praise thy works to another.” — Psalm 145:4

FAT is a **private-first family testimony archive** designed to preserve the original words, dates, people and sources of the Nathaniel family's accounts across generations.

## Current release — v0.2 (local-first MVP)

**Try it:** open `index.html` in a modern browser (Web Crypto may require a secure context; for maximum compatibility run `python3 -m http.server 8080` and open http://localhost:8080). The application does not load user testimony data from GitHub.

Included features:
- Create and unlock a local AES-256-GCM encrypted vault using a passphrase-derived key (PBKDF2 SHA-256, 310,000 iterations, random salt and nonce).
- Save new testimonies automatically into an encrypted browser-local vault.
- Search original wording, title, testifier and notes; filter by event/submission year, person and category.
- Keep event date separate from **date documented**; unknown event date stays unknown.
- Preserve author wording as entered, with separate editorial notes and an optional HTTPS provenance link.
- Import `FAT-Archive-v1` JSON from private storage, skipping duplicate stable IDs.
- Export **encrypted** backups and **restore** an encrypted backup with its original passphrase, without uploading to any server.
- Responsive layout and accessible native inputs/dialogs.

## Limits you must understand

This is a **working personal-device prototype**, NOT a hosted family application. There is no server account system, authenticated sharing, password recovery, team collaboration, Google Drive/Gmail sync, media upload, or independent security audit. Data is encrypted in browser localStorage and is subject to browser storage limits (often only a few megabytes). Losing the passphrase or browser data may permanently lose entries. Export encrypted backups frequently and verify that you can restore one.

Do **not** deploy real testimonies publicly, commit Gmail messages, copy identifiable children’s medical stories to this repository, or assume an encrypted local prototype provides secure multi-user permissions. If running a website version, use HTTPS and trusted devices.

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
