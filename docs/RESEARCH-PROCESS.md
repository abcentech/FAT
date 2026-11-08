# FAT historical research process

## Purpose and evidence integrity
The objective is an accurate, private, searchable **event-level** catalog, not a collection of loosely matched religious phrases. An email with a testimony keyword is a lead. A firsthand account is a source. A distinct event described in the account becomes a proposed testimony record only after identification and review.

## Source inventory
- Retain original Gmail message IDs, thread IDs, sender, recipients, sent/received dates, attachment names, and original Gmail links.
- Retain original Drive file IDs, MIME type, created/modified timestamps and checksums where possible.
- Record the source mailbox or archive (with authorization) and whether a record came from a reply quotation or firsthand text.
- Never commit the actual source inventory to GitHub; the archive is access-restricted on Drive.

## Message-by-message review
1. Search mailbox by known family aliases and time ranges with pagination until **no continuation token remains**. Track query coverage and mailbox source.
2. Fetch the original message body and attachment manifest. Store archival originals privately, with source hash and no rewriting.
3. Separate the current sender's new account from quoted earlier messages and forwarding chains; record the message relationship.
4. Distinguish a direct testimony from a theme announcement, invitation, prayer, exhortation, forwarded third-party story or commercial email.
5. Extract each separate event, keeping original words exactly as written and source location/offset where available.
6. Resolve author by explicit signature or primary-source context; leave attribution uncertain rather than assuming the sender wrote all included accounts.
7. Record date evidence with precision: exact day, month-only, year-only, retrospective/inferred, unknown. Never silently turn submission date into event date.
8. Match repeated events by contributor + date + context + source and use a reviewer decision to consolidate, retaining all provenance links. Identical message IDs are automatically deduplicated but different IDs may report one event.
9. Flag children's records, health/medical details, financial gifts and family secrets for heightened privacy review.
10. Reviewer approves the catalog entry before allowing any family-sharing/publication. Store editorial abstract separately from verbatim narrative.

## Review state
`unreviewed` → `source-segmented` → `event-extracted` → `attribution-checked` → `duplicate-reviewed` → `approved-private` → optionally `approved-family` or `approved-public-with-consent`.

## Audit and reporting
Report separately: Gmail messages searched, messages individually read, source attachments successfully read, firsthand-account emails, unique proposed events, reviewed events, and shareable events. Do **not** conflate these units.

## Known investigation milestones (8 Nov 2026)
- Earliest available Gmail message found: 15 Jan 2008 (not definitive account creation date).
- The original Family Altar of Testimonies compilation includes January–April 2010. 2010 is **confirmed as an active period**, not necessarily founding year.
- The previous private Gmail/Drive investigation screened 2,419 unique messages from two targeted Gmail query families: Daddy-address messages and testimony-subject messages. This was not a full mailbox audit.
- 458 potential hidden testimony references were flagged by heuristic screening of Daddy's correspondence. These are **unverified leads**.
- The private event-level sheet contained 32 proposed records at the last checked milestone; not every event had been fully verified.
- A retrospective 2014 account indicates an event in 2007; the original is a 2014 email, not a 2007 email.

Do not add individual family members’ historical statements or private source URLs in this repository.
