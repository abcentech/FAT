import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createContext,runInContext} from 'node:vm';
import {webcrypto} from 'node:crypto';

const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const match=html.match(/<script type="module">([\s\S]*?)<\/script>/);
assert.ok(match,'Embedded application script must exist');
const app=match[1];
assert.doesNotThrow(()=>new Function(app));
const a=app.indexOf('const CATEGORIES='), b=app.indexOf('async function save(');
assert.ok(a>=0&&b>a,'Expected app core boundaries');
const context=createContext({crypto:webcrypto,TextEncoder,TextDecoder,URL,Date,Intl,btoa,atob});
runInContext(app.slice(a,b)+'\n globalThis.fatTest={validDate,lagosToday,clean,derive,seal,openEnvelope};',context);
const {validDate,lagosToday,clean,derive,seal,openEnvelope}=context.fatTest;
const sample={id:'FAT-SAMPLE-01',title:'Sample',author:'Sample Member',originalText:'Exact text.\nSecond line.',eventDate:'',submittedDate:'2026-11-08',category:'Thanksgiving',sourceUrl:'https://example.com/original'};
test('preserves exact original wording and unknown event date',()=>{
 const got=clean(sample);
 assert.equal(got.originalText,sample.originalText);
 assert.equal(got.eventDate,'');
 assert.equal(got.submittedDate,'2026-11-08');
});
test('refuses invalid date and unsafe URLs',()=>{
 assert.equal(validDate('2024-02-29'),true);
 assert.equal(validDate('2023-02-29'),false);
 assert.throws(()=>clean({...sample,eventDate:'2023-02-29'}));
 assert.throws(()=>clean({...sample,sourceUrl:'javascript:alert(1)'}));
 assert.throws(()=>clean({...sample,sourceUrl:'http://example.com'}));
});
test('date uses Lagos time rather than UTC',()=>{
 const originalDate=Date;
 context.Date=class extends originalDate {constructor(...args){super(...(args.length?args:['2026-11-07T23:30:00Z']))}};
 assert.equal(lagosToday(),'2026-11-08');
 context.Date=originalDate;
});
test('encrypted vault roundtrips and wrong passphrase fails',async()=>{
 const salt=webcrypto.getRandomValues(new Uint8Array(16));
 const key=await derive('secure-long-demo-passphrase',salt);
 const exported=await seal({testimonies:[clean(sample)]},key,salt);
 assert.ok(!exported.includes('Exact text.'));
 const reopened=await openEnvelope(exported,'secure-long-demo-passphrase');
 assert.equal(reopened.items.length,1);
 assert.equal(reopened.items[0].originalText,sample.originalText);
 await assert.rejects(openEnvelope(exported,'incorrect-passphrase'));
});
