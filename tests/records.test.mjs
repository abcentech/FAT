import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validDate, lagosToday, yearOf, dateLabel, sortKey, clean, mergeRecords, cleanPeople, peopleIn, buildIndex} from '../src/core.mjs';

const record = clean({id: 'FAT-TEST-1', title: 'A fictional record', author: 'Fictional contributor', originalText: 'The exact original wording\nshall remain unchanged.', eventDateText: 'January 2010', submittedDate: '2010-04-30', category: 'Family', recordType: 'compilation', sourceMessageIds: ['fictional-source-id'], media: [{type: 'document', name: 'fictional.doc'}], scriptures: 'Psalm 145:4', sourceUrl: 'https://example.com/original'});
const rec = (id, more = {}) => clean({...record, id, ...more});

test('the original words and every other detail are kept as written', () => {
  assert.equal(record.originalText, 'The exact original wording\nshall remain unchanged.');
  assert.equal(record.eventDate, '');
  assert.equal(record.recordType, 'compilation');
  assert.equal(record.reviewStatus, 'unreviewed');
  assert.deepEqual(record.sourceMessageIds, ['fictional-source-id']);
  assert.deepEqual(clean(record), record);
});
test('false dates and unsafe links are refused', () => {
  assert.ok(validDate('2024-02-29') && !validDate('2023-02-29'));
  for (const bad of [{eventDate: '2023-02-29'}, {eventDate: '2020-13'}, {submittedDate: ''}, {sourceUrl: 'javascript:alert(1)'}, {sourceUrl: 'http://example.com'}, {originalText: '  '}, {category: 'Unknown'}]) assert.throws(() => rec('x', bad), JSON.stringify(bad));
});
test('today is counted in Lagos time', () => assert.equal(lagosToday(new Date('2026-11-07T23:30:00Z')), '2026-11-08'));
test('a month or a year is never filled in, and a missing date stays missing', () => {
  assert.equal(dateLabel(record), 'January 2010'); assert.equal(yearOf(record), '2010'); assert.equal(sortKey(record), '2010-00-00');
  const month = rec('m', {eventDate: '2020-01', submittedDate: '2020'});
  assert.equal(month.eventDate, '2020-01'); assert.equal(dateLabel(month), 'January 2020');
  assert.equal(dateLabel(rec('n', {eventDateText: ''})), 'Date not stated');
});
test('adding the same file twice changes nothing', () => {
  const r = mergeRecords([record], [record]);
  assert.deepEqual([r.added, r.duplicates, r.all.length, r.changed.length], [0, 1, 1, 0]);
});
test('different wording under one ID stops the whole import', () => {
  assert.throws(() => mergeRecords([record], [rec('new'), clean({...record, originalText: 'Other words'})]), /conflict/i);
});
test('a follow-up from another device joins the record', () => {
  const theirs = rec(record.id, {followups: [{id: 'F1', date: '2016-05', author: 'Fictional relative', text: 'Still thankful'}]});
  const r = mergeRecords([record], [theirs]);
  assert.equal(r.all.length, 1); assert.equal(r.all[0].originalText, record.originalText); assert.equal(r.all[0].followups[0].text, 'Still thankful');
  assert.equal(mergeRecords(r.all, [record]).all[0].followups.length, 1);
});

const list = [{name: 'Ada Sample', also: 'Ada Example', group: 'Sisters', aka: ['Ada Example', 'A. Sample'], with: ['J1']}, {name: 'Ben Sample', group: 'Brothers', aka: [], with: ['J1', 'NOT-THERE']}, {name: 'Nobody Yet', group: 'Brothers'}];
const items = [rec('1', {author: 'Ada Sample'}), rec('2', {author: 'Ada Example', title: 'Rain on the róad', eventDate: '2021-05'}), rec('3', {author: 'Ben Sample', category: 'Travel'}), rec('4', {author: 'Cy Unlisted'}), rec('J1', {author: 'Several people'})];
test('spellings of one person are joined, and nobody is left out', () => {
  const people = peopleIn(items, cleanPeople(list));
  assert.deepEqual(people.map(p => p.name + ' ' + p.count), ['Ada Sample 3', 'Ben Sample 2', 'Cy Unlisted 1', 'Several people 1']);
  assert.ok(items.every(x => people.some(p => p.mine(x))));
  assert.equal(items[1].author, 'Ada Example');
  assert.deepEqual(peopleIn(items.slice(0, 3), []).map(p => p.name + p.group), ['Ada Example', 'Ada Sample', 'Ben Sample']);
});
test('a damaged people list is harmless', () => { for (const odd of [undefined, 'x', {}, [null, 4, {name: ''}, {name: 7}]]) assert.equal(cleanPeople(odd).length, 0); });
test('search finds words in any order, and filters by person, year and category', () => {
  const index = buildIndex(items, peopleIn(items, cleanPeople(list))), ids = q => index.find(q).map(x => x.id);
  assert.deepEqual(ids({query: 'ROAD rain'}), ['2']);
  assert.deepEqual(ids({person: 'Ada Sample'}).sort(), ['1', '2', 'J1']);
  assert.deepEqual(ids({person: 'Ada Sample', year: '2021'}), ['2']);
  assert.deepEqual(ids({category: 'Travel'}), ['3']);
  assert.equal(ids()[0], '2', 'newest first');
  assert.deepEqual(index.years('Ada Sample'), [['2021', 1], ['2010', 2]]);
  assert.deepEqual(index.categories('Ben Sample'), ['Family', 'Travel']);
  assert.deepEqual(ids({query: 'nothing like this'}), []);
});
