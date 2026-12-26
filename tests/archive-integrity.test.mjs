import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import { webcrypto } from "node:crypto";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const script = html.match(/<script type="module">([\s\S]*?)<\/script>/)?.[1];
assert.ok(script, "FAT embedded JavaScript is present");
assert.doesNotThrow(() => new Function(script), "FAT JavaScript must parse");

const start = script.indexOf("const CATEGORIES=");
const end = script.indexOf("function notice(s)");
assert.ok(start >= 0 && end > start);
const context = createContext({ crypto: webcrypto, TextEncoder, TextDecoder, URL, Date, Intl, btoa, atob });
runInContext(script.slice(start, end) + "\nglobalThis.fat = { clean, mergeIncoming, yearOf, dateLabel, sortKey, validDate };", context);
const { clean, mergeIncoming, yearOf, dateLabel, sortKey, validDate } = context.fat;

const record = clean({
  id: "FAT-TEST-2010-01",
  title: "A fictional record",
  author: "Fictional contributor",
  originalText: "The exact original wording\nshall remain unchanged.",
  eventDate: "",
  eventDateText: "January 2010",
  submittedDate: "2010-04-30",
  category: "Family",
  recordType: "compilation",
  reviewStatus: "unreviewed",
  sourceMessageIds: ["fictional-source-id"],
  media: [{ type: "document", name: "fictional.doc" }],
  scriptures: "Psalm 145:4"
});

test("historical date precision preserves inferred month separately from submission date", () => {
  assert.equal(yearOf(record), "2010");
  assert.equal(dateLabel(record), "January 2010");
  assert.equal(sortKey(record), "2010-00-00");
  assert.equal(record.submittedDate, "2010-04-30");
});

test("record type, review status and provenance survive normalization", () => {
  assert.equal(record.recordType, "compilation");
  assert.equal(record.reviewStatus, "unreviewed");
  assert.deepEqual(Array.from(record.sourceMessageIds), ["fictional-source-id"]);
  assert.equal(record.originalText, "The exact original wording\nshall remain unchanged.");
});

test("unchanged record IDs are idempotent on reimport", () => {
  const result = mergeIncoming([record], [record]);
  assert.equal(result.added, 0);
  assert.equal(result.duplicates, 1);
  assert.equal(result.next.length, 1);
});

test("conflicting records never silently replace original wording", () => {
  const other = clean({ ...record, originalText: "A different original account!" });
  assert.throws(() => mergeIncoming([record], [other]), /conflict/i);
  assert.equal(record.originalText, "The exact original wording\nshall remain unchanged.");
});

test("entire imported batch rolls back when one ID conflicts", () => {
  const another = clean({ ...record, id: "FAT-SAMPLE-NEW" });
  const conflict = clean({ ...record, originalText: "Modified text" });
  assert.throws(() => mergeIncoming([record], [another, conflict]), /conflict/i);
  assert.equal(record.id, "FAT-TEST-2010-01");
});

test("malformed dates cannot be silently accepted", () => {
  assert.equal(validDate("2026-02-29"), false);
  assert.equal(validDate("2024-02-29"), true);
  assert.throws(() => clean({ ...record, submittedDate: "2026-02-29" }), /Invalid calendar date/);
});

test("unknown event dates do not fabricate an event year", () => {
  const unknown = clean({ ...record, eventDate: "", eventDateText: "" });
  assert.equal(dateLabel(unknown), "Date not stated");
  // Fallback is for chronology only and must not rewrite the historical event date.
  assert.equal(yearOf(unknown), "2010");
  assert.equal(unknown.eventDate, "");
});

test("month-only and year-only dates are kept as written and never filled in", () => {
  const month = clean({ ...record, eventDate: "2020-01", eventDateText: "", submittedDate: "2020" });
  assert.equal(month.eventDate, "2020-01");
  assert.equal(month.submittedDate, "2020");
  assert.equal(dateLabel(month), "January 2020");
  assert.equal(yearOf(month), "2020");
  assert.throws(() => clean({ ...record, eventDate: "2020-13" }), /Invalid calendar date/);
  assert.throws(() => clean({ ...record, submittedDate: "" }), /Invalid calendar date/);
});

test("a follow-up from another device joins the record instead of blocking the import", () => {
  const theirs = clean({ ...record, followups: [{ id: "F1", date: "2016-05", author: "Fictional relative", text: "Still thankful" }] });
  const result = mergeIncoming([record], [theirs]);
  assert.equal(result.next.length, 1);
  assert.equal(result.next[0].originalText, record.originalText);
  assert.equal(result.next[0].followups[0].text, "Still thankful");
  assert.equal(mergeIncoming(result.next, [record]).next[0].followups.length, 1);
});
