import test from 'node:test';
import assert from 'node:assert/strict';
import {consolidate,analytics} from '../src/engine.js';
import {parsePages,money} from '../src/parser.ts';
import {auditReports} from '../src/regression.js';

const row=(id,amount=-100,overrides={})=>({id,layer:'detail',account:'',period:'2025-01',date:'2025-01-10',ref:'receipt-a',receipt:'receipt-a',description:'Sample item',amount,kind:amount<0?'expense':'refund',category:'Food',merchant:'Store',quantity:1,unitPrice:100,unit:'',buyer:'',line:id,page:1,sourceId:'a',source:'a.pdf',...overrides});
const ledgerRow=(id,amount=-100,overrides={})=>row(id,amount,{layer:'ledger',account:'תקציב אישי',receipt:'',ref:id,merchant:'Shop',quantity:null,unitPrice:null,...overrides});
const receipt=(rows,overrides={})=>({id:rows[0].receipt,ref:rows[0].ref,date:rows[0].date,buyer:rows[0].buyer,merchant:rows[0].merchant,expected:-rows.reduce((n,t)=>n+t.amount,0),actual:-rows.reduce((n,t)=>n+t.amount,0),items:rows.length,page:1,source:'fixture.pdf',...overrides});
const report=(id,transactions,receipts=[],balances=[])=>({id,filename:id+'.pdf',type:transactions[0]?.layer==='detail'?'retail':'ledger',label:'Fixture',pages:1,transactions,receipts,balances,checks:[],issues:[],range:['2025-01-01','2025-01-31']});
const detailReport=(id,rows,overrides={})=>report(id,rows,[receipt(rows,overrides)]);
const balance=(opening=1000,closing=900)=>({account:'תקציב אישי',period:'2025-01',opening,debit:100,credit:0,debitActual:100,creditActual:0,closing,page:1,source:'fixture.pdf'});
const net=d=>d.transactions.reduce((n,t)=>n+t.amount,0);
const rowsOf=(d)=>d.quarantined.reduce((n,q)=>n+q.count,0);
const page=(rows,number=1)=>({number,width:612,height:792,items:rows.flatMap(([y,vs])=>vs.map(([x,text])=>({text,left:x-1,right:x+1,y})))});
const retailRows=(ref='12345678',start=40,amount='20.00',total='20.00')=>[[start,[[550,'תעודה:'],[500,ref],[390,'תאריך: 01/01/2025'],[275,'קונה לדוגמה']]],[start+20,[[495,'1'],[390,'פריט א'],[275,'מזון'],[190,'1.00'],[140,'יח'],[90,amount]]],...(total===null?[]:[[start+40,[[155,'סה"כ קנייה'],[90,total]]]])];
const retail=rows=>page([[10,[[275,'דוח קניות כלבו']]],...rows]);

test('H01: conflicting receipt variants both quarantined, unrelated receipt accepted, input fully accounted for',()=>{
 const a=detailReport('a',[row('x',-100)]),b=detailReport('b',[row('x',-200)]),c=detailReport('c',[row('y',-300,{receipt:'receipt-c',ref:'receipt-c'})]);
 const d=consolidate([a,b,c]),r=consolidate([c,b,a]);
 assert.equal(d.conflicts.length,1);assert.equal(rowsOf(d),2);assert.deepEqual(d.transactions.map(t=>t.id),['y']);assert.equal(net(d),-300);assert.deepEqual(d.transactions,r.transactions);assert.deepEqual(d.conflicts,r.conflicts);assert.deepEqual(d.quarantined,r.quarantined);assert.equal(d.transactions.length+d.duplicates+rowsOf(d),3);
});
test('H02: same ID with different unit price quarantines both versions even when receipt total matches',()=>{
 const a=detailReport('a',[row('x')]),b=detailReport('b',[row('x',-100,{unitPrice:200})]);const d=consolidate([a,b]);assert.equal(d.conflicts.length,1);assert.equal(d.transactions.length,0);assert.equal(rowsOf(d),2);
});
test('H03: conflict in balances excludes corresponding ledger group and coverage',()=>{
 const a=report('a',[ledgerRow('x')],[],[balance()]),b=report('b',[ledgerRow('x')],[],[balance(2000,1900)]);const d=consolidate([a,b]);assert.equal(d.conflicts.length,1);assert.equal(d.transactions.length,0);assert.equal(d.summaries.length,0);assert.equal(d.ledgerMonths.has('2025-01'),false);assert.equal(analytics(d,{mode:'ledger'}).covered,false);
});
test('H04: transaction identity collision across different receipt groups is not a duplicate',()=>{
 const a=detailReport('a',[row('x')]),b=detailReport('b',[row('x',-100,{receipt:'receipt-b',ref:'receipt-b'})]);const d=consolidate([a,b]);assert.equal(d.conflicts.length,2);assert.equal(d.duplicates,0);assert.equal(d.transactions.length,0);assert.equal(rowsOf(d),2);
});
test('H05: missing receipt evidence, inconsistent expected total and incomplete flag each exclude expenses',()=>{
 const t=row('x');for(const r of [report('missing',[t]),detailReport('wrong',[t],{expected:99}),detailReport('incomplete',[t],{incomplete:true})]){const d=consolidate([r]);assert.equal(d.transactions.length,0);assert.equal(rowsOf(d),1);assert.equal(analytics(d,{mode:'detail'}).out,0);assert.equal(d.quarantined[0].reason,'unverified-receipt');}
});
test('H06: identical receipt copies count once, even when file/page provenance differs',()=>{
 const t=row('x');const a=detailReport('a',[t]),b=detailReport('b',[{...t,page:9,source:'b.pdf',sourceId:'b'}],{page:9,source:'b.pdf'});const d=consolidate([b,a]);assert.equal(d.transactions.length,1);assert.equal(d.duplicates,1);assert.equal(d.conflicts.length,0);assert.equal(rowsOf(d),0);
});
test('H07: closing an incomplete receipt at next header retains raw evidence and keeps the next receipt valid',async()=>{
 const r=await parsePages([retail([...retailRows('12345678',40,'20.00',null),...retailRows('12345679',120,'15.00','15.00'),[210,[[155,'סה"כ לחבר'],[90,'35.00']]]])],'a.pdf','a');
 assert.equal(r.transactions.length,2);assert.equal(r.receipts.length,2);assert.equal(r.receipts[0].expected,null);assert.ok(r.issues.length);const d=consolidate([r]);assert.equal(rowsOf(d),1);assert.equal(d.transactions.length,1);assert.equal(analytics(d,{mode:'detail'}).out,1500);assert.equal(r.transactions.reduce((n,t)=>n+t.amount,0),-3500);
});
test('H08: final unclosed receipt is retained as evidence, not silently deleted',async()=>{
 const r=await parsePages([retail(retailRows('12345678',40,'20.00',null))],'a.pdf','a');assert.equal(r.transactions.length,1);assert.equal(r.receipts[0].expected,null);assert.equal(r.checks[0].ok,false);assert.equal(consolidate([r]).transactions.length,0);
});
test('H09: one-agora printed discrepancy remains visible and the whole affected receipt is quarantined',async()=>{
 const r=await parsePages([retail([...retailRows('12345678',40,'20.01','20.00'),[120,[[155,'סה"כ לחבר'],[90,'20.00']]]])],'a.pdf','a');assert.equal(r.transactions.length,1);assert.equal(r.receipts[0].actual,2001);assert.equal(r.receipts[0].expected,2000);assert.equal(r.checks.filter(c=>!c.ok).length,2);assert.equal(consolidate([r]).transactions.length,0);
});
test('H10: malformed thousands and decimals cannot be salvaged from printed total tokens',async()=>{
 for(const s of ['1,,23.45','1,23.45',',123.45','12,34,567.89','12.345','1.2.34','12.34,','1.00x'])assert.equal(money(s),null,s);
 for(const s of ['1,234.56','1234.56','+1,234.56','-1,234.56'])assert.equal(money(s),s.startsWith('-')?-123456:123456,s);
 const r=await parsePages([retail([...retailRows('12345678',40,'123.45','1,,23.45'),[120,[[155,'סה"כ לחבר'],[90,'123.45']]]])],'a.pdf','a');assert.equal(r.receipts[0].expected,null);assert.equal(consolidate([r]).transactions.length,0);
});
test('H11: no data or missing month cannot be claimed as complete coverage',()=>{
 assert.equal(analytics(consolidate([]),{mode:'ledger'}).covered,false);
 const r=report('a',[ledgerRow('x'),ledgerRow('y',-100,{period:'2025-03',date:'2025-03-10'})],[],[balance(),{...balance(),period:'2025-03'}]);
 assert.equal(analytics(consolidate([r]),{mode:'ledger'}).covered,false);assert.equal(analytics(consolidate([r]),{mode:'ledger',month:'2025-02'}).covered,false);
});
test('H12: category label-only attribution does not replace strict regression result',()=>{
 const x=row('x',-100,{category:'Food+Drink'}),y={...x,category:'Drink+Food'};const a=detailReport('a',[x]),b=detailReport('a',[y]);const v=auditReports([a],[b]);assert.equal(v.strictFinancialParity,false);assert.equal(v.textReview,true);assert.ok(v.analytics.attribution.categoryLabelExplained>0);assert.equal(v.analytics.attribution.unexplained,0);assert.equal(v.analytics.attribution.adjustedPassed,v.analytics.total);
});
test('H13: genuinely changed category and non-bijective mapping remain unexplained',()=>{
 const x=row('x',-100,{category:'Food+Drink'}),y={...x,category:'Transport'};const a=detailReport('a',[x]),b=detailReport('a',[y]);const v=auditReports([a],[b]);assert.ok(v.analytics.attribution.unexplained>0);assert.equal(v.analytics.attribution.categoryLabelExplained,0);
 const z=row('z',-100,{category:x.category,line:'z'});const c=detailReport('a',[x,z]),d=detailReport('a',[x,{...z,category:'Drink+Food'}]);assert.ok(auditReports([c],[d]).analytics.attribution.unexplained>0);
});
test('H14: genuine raw amount change cannot be attributed to classification or text',()=>{
 const x=row('x'),a=detailReport('a',[x]),b=detailReport('a',[{...x,amount:-101}]);const v=auditReports([a],[b]);assert.equal(v.rawParity,false);assert.ok(v.analytics.attribution.unexplained>0);assert.equal(v.analytics.attribution.explained,0);
});
test('H15: valid zero-movement month with printed balance is not confused with absent data',()=>{
 const r=report('a',[],[],[{...balance(1000,1000),debit:0,debitActual:0}]);const d=consolidate([r]);assert.equal(d.ledgerMonths.has('2025-01'),true);assert.equal(analytics(d,{mode:'ledger'}).covered,true);assert.equal(analytics(d,{mode:'ledger'}).out,0);
});
test('H16: ledger conflict does not hide an unaffected month or silently produce a complete forecast',()=>{
 const a=report('a',[ledgerRow('x')],[],[balance()]),b=report('b',[ledgerRow('x',-200),ledgerRow('z',-300,{period:'2025-02',date:'2025-02-10'})],[],[{...balance(),debit:200,debitActual:200,closing:800},{...balance(),period:'2025-02',debit:300,debitActual:300,closing:700}]);
 const d=consolidate([a,b]);assert.equal(d.conflicts.length,1);assert.deepEqual(d.transactions.map(t=>t.id),['z']);assert.deepEqual([...d.ledgerMonths],['2025-02']);assert.equal(analytics(d,{mode:'ledger',month:'2025-01'}).covered,false);assert.equal(analytics(d,{mode:'ledger'}).covered,false);assert.deepEqual(analytics(d,{mode:'ledger'}).blockedPeriods,['2025-01']);
});
