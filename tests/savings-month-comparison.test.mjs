import test from 'node:test';
import assert from 'node:assert/strict';
import {consolidate,analytics,expense} from '../src/engine.js';
const budget='תקציב אישי',saving='חיסכון פרטי';
const row=(id,amount,opts={})=>({id,layer:'ledger',account:budget,period:'2025-01',date:'2025-01-10',ref:id,description:'תנועה רגילה',amount,kind:amount<0?'expense':'credit',category:'לא מסווג',merchant:'לא מסווג',quantity:null,unitPrice:null,unit:'',buyer:'',line:'',receipt:'',page:1,sourceId:'fixture',source:'fixture.pdf',...opts});
const month=(p)=>({period:p,date:p+'-10'});
const report=(transactions,balances=[],receipts=[])=>({id:'fixture',filename:'fixture.pdf',type:transactions[0]?.layer==='detail'?'retail':'ledger',label:'fixture',pages:1,transactions,balances,receipts,issues:[],checks:[],range:['2024-12-01','2025-12-31']});
const validBalance=(p,account=budget)=>({period:p,account,opening:100000,closing:100000,debit:0,credit:0,debitActual:0,creditActual:0,interest:0,page:1,source:'fixture.pdf'});
const detail=(id,amount,p,merchant='כלבו',extra={})=>row(id,amount,{...month(p),layer:'detail',account:'',kind:amount<0?'expense':'refund',merchant,category:'מזון',receipt:id,quantity:1,...extra});
const detailReport=rows=>report(rows,[],rows.map(t=>({id:t.receipt,ref:t.ref,date:t.date,buyer:t.buyer,merchant:t.merchant,page:1,source:t.source,expected:-t.amount,actual:-t.amount,items:1})));
const ledger=rows=>analytics(consolidate([report(rows)]),{mode:'ledger'});
const totals=a=>({deposits:a.personalSavings.deposits,withdrawals:a.personalSavings.withdrawals,interest:a.personalSavings.interest,net:a.personalSavings.net});

test('M01: personal saving descriptions (both spellings) are not expenses or income, and raw source IDs/rows remain intact',()=>{
 const rows=[row('a',-2000,{description:'הפקדה לחסכון אישי'}),row('b',-3000,{description:'חיסכון אישי'}),row('c',1200,{description:'משיכה מחיסכון אישי',kind:'income'}),row('d',-1000)];const before=structuredClone(rows);const a=ledger(rows);
 assert.equal(a.out,1000);assert.equal(a.inc,0);assert.equal(a.cr,0);assert.deepEqual(totals(a),{deposits:5000,withdrawals:1200,interest:0,net:3800});assert.deepEqual(rows,before);assert.equal(a.rows.find(t=>t.id==='a').kind,'saving');assert.equal(a.categories.some(t=>t.name==='חיסכון אישי'),false);assert.equal(a.expRows.length,1);
});
test('M02: savings-account deposits, withdrawals and interest are separate from consumption and credits',()=>{
 const rows=[row('a',8000,{account:'חסכון פרטי'}),row('b',-3000,{account:'חיסכון אישי'}),row('i',900,{account:saving,description:'ריבית',kind:'income'}),row('e',-600)];const a=ledger(rows);
 assert.deepEqual(totals(a),{deposits:8000,withdrawals:3000,interest:900,net:5000});assert.equal(a.out,600);assert.equal(a.inc,900);assert.equal(a.cr,0);assert.equal(a.rows.find(t=>t.id==='i').kind,'income');
});
test('M03: paired deposits/withdrawals count once, also when filtered to either account',()=>{
 const rows=[row('a',-12000,{ref:'P',kind:'transfer',description:'העברה לחסכון הפרטי'}),row('b',12000,{ref:'P',kind:'transfer',account:saving}),row('c',4500,{ref:'W',kind:'transfer',description:'כסף לתקציב'}),row('d',-4500,{ref:'W',kind:'transfer',account:saving}),row('i',500,{account:saving,description:'ריבית',kind:'income'})];const d=consolidate([report(rows)]);
 for(const account of ['',budget,saving]){const a=analytics(d,{mode:'ledger',account});assert.deepEqual(totals(a),{deposits:12000,withdrawals:4500,interest:account===budget?0:500,net:7500});assert.equal(a.out,0);}
 assert.equal(d.ledger.filter(t=>t.transferConfirmed).length,4);assert.equal(d.ledger.filter(t=>t.savingsRole==='movement').length,4);assert.equal(d.ledger.reduce((n,t)=>n+t.amount,0),500);
});
test('M04: children savings and purchases described as savings remain separate',()=>{
 const a=ledger([row('s',-500,{description:'חסכון לכל ילד',kind:'saving',category:'חיסכון',merchant:'חיסכון לכל ילד'}),row('e',-300,{description:'מוצר לחיסכון בחשמל'})]);assert.equal(a.out,300);assert.equal(a.personalSavings.deposits,0);assert.equal(a.rows.find(t=>t.id==='s').kind,'saving');
 const b=analytics(consolidate([detailReport([detail('d',-1200,'2025-01','כלבו',{description:'מוצר חיסכון אישי'})])]),{mode:'detail'});assert.equal(b.out,1200);assert.equal(b.personalSavings.deposits,0);
});
test('M05: newly recognized mirrored saving rows reconcile without double counting; duplicates still count once',()=>{
 const r=report([row('a',-1000,{ref:'S',description:'הפקדה לחיסכון אישי'}),row('b',1000,{ref:'S',account:saving})]);const d=consolidate([r,r]);assert.equal(d.duplicates,2);assert.equal(d.conflicts.length,0);assert.equal(d.ledger.filter(t=>t.transferConfirmed).length,2);assert.equal(analytics(d,{mode:'ledger'}).personalSavings.deposits,1000);
});
test('M06: adjacent shopping months show signed amounts, percentage and drill-down',()=>{
 const a=analytics(consolidate([detailReport([detail('a',-1000,'2025-01'),detail('b',-1500,'2025-02'),detail('c',200,'2025-02')])]),{mode:'detail'});assert.equal(a.monthComparisons.length,1);const [c]=a.monthComparisons;assert.deepEqual([c.previous,c.name,c.prior,c.current,c.difference,c.change,c.differentCoverage],['2025-01','2025-02',1000,1300,300,.3,false]);assert.equal(c.rows.length,3);
});
test('M07: one selected month compares with actual previous month across year boundary',()=>{
 const d=consolidate([detailReport([detail('a',-1000,'2024-12'),detail('b',-1200,'2025-01')])]);const a=analytics(d,{mode:'detail',year:'2025',month:'2025-01'});assert.equal(a.monthComparisons.length,1);assert.equal(a.monthComparisons[0].previous,'2024-12');assert.equal(a.monthComparisons[0].change,.2);
});
test('M08: missing periods and merchant coverage are not silently converted to zero',()=>{
 const d=consolidate([detailReport([detail('a',-1000,'2025-01'),detail('b',-1500,'2025-03'),detail('c',-400,'2025-04','פאב')])]);const a=analytics(d,{mode:'detail'});assert.equal(a.monthComparisons.length,1);assert.equal(a.monthComparisons[0].differentCoverage,true);assert.equal(analytics(d,{mode:'detail',merchant:'כלבו'}).monthComparisons.length,0);
});
test('M09: comparison uses same category and buyer filters in both months; no division by zero',()=>{
 const d=consolidate([detailReport([detail('a',-1000,'2025-01'),detail('b',-400,'2025-01','כלבו',{category:'כלי בית'}),detail('c',-200,'2025-02','כלבו',{category:'כלי בית',buyer:'A'}),detail('d',-500,'2025-02','כלבו',{category:'כלי בית',buyer:'B'})])]);const [c]=analytics(d,{mode:'detail',category:'כלי בית',buyer:'A'}).monthComparisons;assert.equal(c.prior,0);assert.equal(c.current,200);assert.equal(c.change,null);assert.deepEqual(c.rows.map(t=>t.id),['c']);
});
test('M10: ledger comparison excludes incomplete/unverified months and date-filtered partial periods',()=>{
 const r=report([row('a',-1000,month('2025-01')),row('b',-1200,month('2025-02')),row('c',-1400,month('2025-03'))],[validBalance('2025-01'),validBalance('2025-02'),{...validBalance('2025-03'),closing:1}]);const d=consolidate([r]);const a=analytics(d,{mode:'ledger'});assert.deepEqual(a.monthComparisons.map(x=>x.name),['2025-02']);assert.equal(a.monthComparisons[0].difference,200);assert.equal(analytics(d,{mode:'ledger',from:'2025-01-15'}).monthComparisons.length,0);
});
test('M11: account-specific comparison requires evidence for the selected account',()=>{
 const r=report([row('a',-100,month('2025-01')),row('b',-100,month('2025-02')),row('s',200,{...month('2025-02'),account:saving})],[validBalance('2025-01'),validBalance('2025-02'),validBalance('2025-02',saving)]);const d=consolidate([r]);assert.equal(analytics(d,{mode:'ledger',account:saving}).monthComparisons.length,0);assert.equal(analytics(d,{mode:'ledger',account:budget}).monthComparisons.length,1);
});
