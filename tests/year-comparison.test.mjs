import test from 'node:test';
import assert from 'node:assert/strict';
import {consolidate,analytics} from '../src/engine.js';
import {createApp} from '../src/app.js';

const budget='תקציב אישי',saving='חיסכון פרטי';
const row=(id,amount,period,opts={})=>({id,layer:'detail',account:'',period,date:period+'-10',ref:id,description:'פריט',amount,kind:amount<0?'expense':'refund',category:'מזון',merchant:'כלבו',quantity:1,unitPrice:null,unit:'יח',buyer:'A',line:'1',receipt:id,page:1,sourceId:'fixture',source:'fixture.pdf',...opts});
const ledgerRow=(id,amount,period,opts={})=>row(id,amount,period,{layer:'ledger',account:budget,quantity:null,receipt:'',line:'',unit:'',...opts});
const report=(transactions,balances=[])=>({id:'fixture',filename:'fixture.pdf',type:transactions[0]?.layer==='ledger'?'ledger':'retail',label:'fixture',pages:1,transactions,balances,receipts:transactions.filter(t=>t.layer==='detail').map(t=>({id:t.receipt,ref:t.ref,date:t.date,buyer:t.buyer,merchant:t.merchant,page:1,source:t.source,expected:-t.amount,actual:-t.amount,items:1})),issues:[],checks:[],range:['2023-01-01','2026-12-31']});
const data=(rows,balances=[])=>consolidate([report(rows,balances)]);
const balance=(period,account=budget)=>({period,account,opening:100000,closing:100000,debit:0,credit:0,debitActual:0,creditActual:0,interest:0,page:1,source:'fixture.pdf'});
const view=(d,filter={})=>analytics(d,{mode:'detail',...filter}).yearComparisons;
const values=c=>[c.previous,c.name,c.prior,c.current,c.difference,c.change,c.differentCoverage];

test('Y01: shopping comparisons span every available consecutive year, with refunds netted',()=>{
 const d=data([row('a',-1000,'2023-01'),row('b',-2000,'2024-01'),row('c',-3000,'2025-01'),row('r',500,'2025-01'),row('d',-3000,'2026-01')]);
 assert.deepEqual(view(d).map(values),[['2023-01','2024-01',1000,2000,1000,1,false],['2024-01','2025-01',2000,2500,500,.25,false],['2025-01','2026-01',2500,3000,500,.2,false]]);
});
test('Y02: selected year and month retain prior-year data outside the current filter',()=>{
 const d=data([row('a',-1000,'2024-03'),row('b',-1300,'2025-03'),row('c',-1800,'2025-04'),row('d',-900,'2024-04')]);
 assert.equal(view(d,{year:'2025'}).length,2);
 const [c]=view(d,{year:'2025',month:'2025-03'});assert.deepEqual(values(c),['2024-03','2025-03',1000,1300,300,.3,false]);assert.deepEqual(c.rows.map(t=>t.id),['b','a']);
});
test('Y03: missing previous year or different calendar month is not a zero expense',()=>{
 const d=data([row('a',-1000,'2023-02'),row('b',-1200,'2025-02'),row('c',-1200,'2024-03')]);assert.deepEqual(view(d),[]);
});
test('Y04: selected merchant needs evidence in both months',()=>{
 const d=data([row('a',-1000,'2024-04',{merchant:'פאב'}),row('b',-1200,'2025-04')]);assert.deepEqual(view(d,{merchant:'כלבו'}),[]);assert.deepEqual(view(d,{merchant:'פאב'}),[]);
});
test('Y05: merchant coverage differences are visible and percentage is withheld',()=>{
 const d=data([row('a',-1000,'2024-05'),row('b',-2000,'2025-05'),row('c',-500,'2025-05',{merchant:'פאב'})]);const [c]=view(d);assert.deepEqual(values(c),['2024-05','2025-05',1000,2500,1500,null,true]);assert.equal(view(d,{merchant:'כלבו'})[0].change,1);
});
test('Y06: the same buyer and category filters apply to both sides; drilldown contains exactly selected expense rows',()=>{
 const d=data([row('a',-1000,'2024-05'),row('b',-3000,'2024-05',{buyer:'B'}),row('c',-1500,'2025-05'),row('d',-800,'2025-05',{category:'אחר'})]);const [c]=view(d,{buyer:'A',category:'מזון'});assert.equal(c.change,.5);assert.deepEqual(c.rows.map(t=>t.id),['c','a']);
});
test('Y07: zero or negative previous net expenditure has no percentage',()=>{
 for(const amount of [0,100]){const [c]=view(data([row('a',amount,'2024-05'),row('b',-500,'2025-05')]));assert.equal(c.prior,-amount||0);assert.equal(c.change,null);}
});
test('Y08: ledger requires verified months on both sides and uses selected account coverage',()=>{
 const rows=[ledgerRow('a',-1000,'2024-01'),ledgerRow('b',-1500,'2025-01'),ledgerRow('c',-800,'2024-02'),ledgerRow('d',-1000,'2025-02'),ledgerRow('s',1000,'2025-01',{account:saving,kind:'saving'})];
 const d=data(rows,[balance('2024-01'),balance('2025-01'),{...balance('2024-02'),closing:1},balance('2025-02'),balance('2025-01',saving)]);
 assert.deepEqual(view(d,{mode:'ledger',year:'2025'}).map(c=>c.name),['2025-01']);assert.deepEqual(view(d,{mode:'ledger',account:saving}),[]);
});
test('Y09: a quarantined receipt cannot create a comparison month',()=>{
 const r=report([row('a',-1000,'2024-01'),row('b',-1500,'2025-01')]);r.receipts[0].expected++;const d=consolidate([r]);assert.equal(d.quarantined.length,1);assert.deepEqual(view(d),[]);
});
test('Y10: date document filters do not silently compare full months',()=>{
 const d=data([row('a',-1000,'2024-01'),row('b',-1500,'2025-01')]);assert.deepEqual(view(d,{from:'2025-01-05'}),[]);assert.deepEqual(view(d,{to:'2025-01-20'}),[]);
});
test('Y11: repeated/overlapping identical reports do not increase annual totals',()=>{
 const a=row('a',-1000,'2024-01'),b=row('b',-1500,'2025-01');const r=report([a,b]),overlap={...report([b]),id:'overlap',filename:'overlap.pdf'};const d=consolidate([r,overlap]);assert.equal(d.duplicates,1);assert.equal(view(d)[0].change,.5);
});

// Verify the actual component connection, labels, values and drill-down without
// requiring React or a DOM in the Node regression environment.
const React={Component:class{constructor(props){this.props=props;}},createElement:(type,props,...children)=>({type,props:props||{},children})};
const App=createApp(React,{});
function find(node,predicate){if(!node||typeof node!=='object')return undefined;if(predicate(node))return node;for(const child of Array.isArray(node)?node:node.children||[]){const match=find(child,predicate);if(match)return match;}}
function text(node){if(node==null)return '';if(typeof node!=='object')return String(node);return (Array.isArray(node)?node:node.children||[]).map(text).join(' ');}
test('Y12: advanced analysis in detail mode renders a populated year-over-year table and opens the two months',()=>{
 const d=data([row('a',-1000,'2024-05'),row('b',-1500,'2025-05')]);const app=new App({});app.state.filter={mode:'detail',year:'2025'};let drilled;app.drill=(title,rows)=>{drilled={title,rows};};
 const a=analytics(d,app.state.filter),tree=app.renderAnalytics(a,d);const panel=find(tree,n=>n.props?.title==='השוואה לשנה הקודמת');assert.ok(panel);const comparison=panel.children[0];assert.equal(comparison.props.yearOverYear,true);assert.equal(comparison.props.items.length,1);
 const table=comparison.type(comparison.props);assert.equal(table.props['aria-label'],'השוואה לשנה הקודמת');assert.match(text(table),/05\/2024 – 05\/2025/);assert.match(text(table),/\+50\.0%/);const button=find(table,n=>n.props?.className==='table-link');assert.ok(button);button.props.onClick();assert.deepEqual(drilled.rows.map(t=>t.id),['b','a']);
});
