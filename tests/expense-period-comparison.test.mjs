import test from 'node:test';
import assert from 'node:assert/strict';
import {consolidate,analytics,expenseComparisonContext,compareExpenseRanges} from '../src/engine.js';
import {createApp} from '../src/app.js';
const budget='תקציב אישי';
const row=(id,amount,period,extra={})=>({id,amount,period,date:period+'-15',layer:'detail',account:'',ref:id,description:'פריט',kind:amount>0?'refund':'expense',category:'מזון',merchant:'כלבו',quantity:1,unitPrice:null,unit:'יח',buyer:'A',line:'1',receipt:id,page:1,sourceId:'test',source:'test.pdf',...extra});
const ledgerRow=(id,amount,period,extra={})=>row(id,amount,period,{layer:'ledger',account:budget,quantity:null,line:'',receipt:'',...extra});
const balance=period=>({period,account:budget,opening:100000,closing:100000,debit:0,credit:0,debitActual:0,creditActual:0,interest:0});
const report=(transactions,balances=[])=>({id:'fixture',filename:'fixture.pdf',transactions,balances,receipts:transactions.filter(t=>t.layer==='detail').map(t=>({id:t.receipt,ref:t.ref,date:t.date,buyer:t.buyer,merchant:t.merchant,expected:-t.amount,actual:-t.amount,items:1})),issues:[],checks:[]});
const data=(rows,balances=[])=>consolidate([report(rows,balances)]);
const range=(start,end=start)=>({start,end});
const ctx=(d,filter={})=>expenseComparisonContext(d,{mode:'detail',...filter});
const compare=(d,a,b,filter={})=>compareExpenseRanges(ctx(d,filter),a,b);
const example=()=>data([row('a',-10000,'2024-11'),row('b',-20000,'2024-12'),row('c',-14000,'2025-01'),row('d',-25000,'2025-02'),row('r',3000,'2025-02')]);
test('C01: compare inclusive multi-month periods across a year boundary, net of refunds',()=>{
 const c=compare(example(),range('2024-11','2024-12'),range('2025-01','2025-02'));
 assert.deepEqual([c.base.total,c.current.total,c.difference,c.change,c.missing,c.unequalDuration],[30000,36000,6000,.2,0,false]);
 assert.deepEqual(c.current.rows.map(t=>t.id).sort(),['c','d','r']);
});
test('C02: own periods override all global time filters, but keep category, buyer and merchant',()=>{
 const d=data([row('a',-1000,'2023-01'),row('b',-2000,'2024-01'),row('x',-9000,'2023-01',{buyer:'B'}),row('y',-3000,'2024-01',{category:'other'}),row('z',-6000,'2024-01',{merchant:'פאב'})]);
 const filter={year:'2026',month:'2026-12',from:'2026-12-15',to:'2026-12-16',category:'מזון',buyer:'A',merchant:'כלבו'};
 const c=compare(d,range('2023-01'),range('2024-01'),filter);
 assert.deepEqual(ctx(d,filter).months,['2023-01','2024-01']);assert.equal(c.change,1);assert.deepEqual([c.base.total,c.current.total],[1000,2000]);
});
test('C03: absent calendar month cannot silently become a zero expense',()=>{
 const d=data([row('a',-1000,'2023-01'),row('b',-2000,'2023-03'),row('c',-3000,'2024-01')]);
 const c=compare(d,range('2023-01','2023-03'),range('2024-01'));
 assert.equal(c.base.total,3000);assert.equal(c.base.count,3);assert.equal(c.base.observedMonths,2);assert.equal(c.missing,1);assert.equal(c.change,null);assert.equal(c.comparable,false);
});
test('C04: different merchant coverage does not produce a misleading percentage',()=>{
 const d=data([row('a',-1000,'2024-01'),row('b',-2000,'2025-01'),row('c',-500,'2025-01',{merchant:'פאב'})]);
 assert.equal(compare(d,range('2024-01'),range('2025-01')).change,null);
 assert.equal(compare(d,range('2024-01'),range('2025-01'),{merchant:'כלבו'}).change,1);
});
test('C05: missing category on an observed month is a legitimate zero, not missing coverage',()=>{
 const d=data([row('a',-1000,'2024-01'),row('b',-2000,'2025-01',{category:'other'})]);
 const c=compare(d,range('2024-01'),range('2025-01'),{category:'מזון'});assert.equal(c.current.total,0);assert.equal(c.change,-1);
 assert.equal(compare(d,range('2025-01'),range('2024-01'),{category:'מזון'}).change,null);
});
test('C06: zero or negative net base never divides by zero or reverses meaning',()=>{
 for(const n of [0,200]){const d=data([row('a',n,'2024-01'),row('b',-1000,'2025-01')]);assert.equal(compare(d,range('2024-01'),range('2025-01')).change,null);}
});
test('C07: ledger compares verified months, excludes personal savings, income and transfers',()=>{
 const rows=[ledgerRow('a',-1000,'2025-01'),ledgerRow('b',-1500,'2025-02'),ledgerRow('s',-9000,'2025-02',{description:'חיסכון אישי'}),ledgerRow('i',4000,'2025-02',{kind:'income'}),ledgerRow('t',-1000,'2025-02',{kind:'transfer'}),ledgerRow('c',-10000,'2025-03')];
 const d=data(rows,[balance('2025-01'),balance('2025-02'),{...balance('2025-03'),closing:1}]);const context=ctx(d,{mode:'ledger'});
 assert.deepEqual(context.months,['2025-01','2025-02']);const c=compareExpenseRanges(context,range('2025-01'),range('2025-02'));assert.equal(c.change,.5);assert.deepEqual(c.current.rows.map(t=>t.id),['b']);
});
test('C08: duplicate imports and quarantined receipts never enter the comparison totals',()=>{
 const r=report([row('a',-1000,'2024-01'),row('b',-2000,'2025-01'),row('bad',-10000,'2025-01')]);r.receipts[2].expected++;
 const d=consolidate([r,r]);assert.equal(d.quarantined.length,2);assert.equal(d.duplicates,2);assert.equal(compare(d,range('2024-01'),range('2025-01')).change,1);
});
test('C09: unequal durations are explicitly marked and totals are not monthly averages',()=>{
 const c=compare(example(),range('2024-11'),range('2025-01','2025-02'));assert.equal(c.unequalDuration,true);assert.equal(c.change,2.6);
});
test('C10: unavailable endpoints, reversed ranges and empty data are rejected',()=>{
 for(const r of [range('2024-10'),range('2024-12','2024-11'),null])assert.equal(compare(example(),r,range('2025-01')),null);
 assert.deepEqual(ctx(data([])).months,[]);
});
test('C11: variation of merchant coverage within a period is flagged even when unions match',()=>{
 const d=data([row('a',-1000,'2024-01'),row('b',-2000,'2024-02',{merchant:'פאב'}),row('c',-1000,'2025-01'),row('d',-2000,'2025-02',{merchant:'פאב'})]);
 const c=compare(d,range('2024-01','2024-02'),range('2025-01','2025-02'));assert.equal(c.varyingCoverage,true);assert.equal(c.differentCoverage,false);assert.equal(c.change,0);
});
// Test the actual component state transitions, rendering and drill-down, not just engine math.
const React={Component:class{constructor(props){this.props=props;}setState(update){this.state={...this.state,...(typeof update==='function'?update(this.state,this.props):update)};}},createElement:(type,props,...children)=>({type,props:props||{},children})};
const App=createApp(React,{});
function findAll(node,pred){if(!node||typeof node!=='object')return [];return [...(pred(node)?[node]:[]),...(Array.isArray(node)?node:node.children||[]).flatMap(n=>findAll(n,pred))];}
function text(node){if(node==null)return '';if(typeof node!=='object')return String(node);return (Array.isArray(node)?node:node.children||[]).map(text).join(' ');}
const component=(d,filter={mode:'detail'})=>{const app=new App({});app.state.filter=filter;let drilled;app.drill=(title,rows)=>{drilled={title,rows};};const tree=app.renderAnalytics(analytics(d,filter),d);assert.equal(findAll(tree,n=>n.props?.title==='תחזית הוצאות').length,0);const panel=findAll(tree,n=>n.props?.title==='השוואת הוצאות בין תקופות')[0];assert.ok(panel);const {type,props}=panel.children[0];return {card:new type(props),drill:()=>drilled};};
test('C12: card defaults to most recent two available months and re-renders after selection',()=>{
 const {card,drill}=component(example(),{mode:'detail',year:'2025'});let ui=card.render();let selects=findAll(ui,n=>n.type==='select');assert.deepEqual(selects.map(s=>s.props.value),['2025-01','2025-01','2025-02','2025-02']);assert.match(text(ui),/\+57\.1%/);
 selects[0].props.onChange({target:{value:'2024-11'}});ui=card.render();selects=findAll(ui,n=>n.type==='select');selects[1].props.onChange({target:{value:'2024-12'}});ui=card.render();selects=findAll(ui,n=>n.type==='select');selects[2].props.onChange({target:{value:'2025-01'}});ui=card.render();assert.match(text(ui),/\+20\.0%/);assert.deepEqual(findAll(ui,n=>n.type==='select').map(s=>s.props.value),['2024-11','2024-12','2025-01','2025-02']);
 findAll(ui,n=>n.type==='button'&&text(n)==='פירוט תנועות')[1].props.onClick();assert.deepEqual(drill().rows.map(t=>t.id).sort(),['c','d','r']);
});
test('C13: changing endpoint clamps the other endpoint and a shrinking dataset gets valid defaults',()=>{
 const {card}=component(example());let ui=card.render();findAll(ui,n=>n.type==='select')[0].props.onChange({target:{value:'2025-02'}});ui=card.render();assert.deepEqual(findAll(ui,n=>n.type==='select').map(s=>s.props.value),['2025-02','2025-02','2025-02','2025-02']);assert.match(text(ui),/0\.0%/);
 card.props={...card.props,data:data([row('a',-100,'2023-01'),row('b',-200,'2023-02')])};ui=card.render();assert.deepEqual(findAll(ui,n=>n.type==='select').map(s=>s.props.value),['2023-01','2023-01','2023-02','2023-02']);assert.match(text(ui),/\+100\.0%/);
});
test('C14: no/one month shows an explicit empty state, not an invalid result',()=>{
 for(const d of [data([]),data([row('a',-1000,'2024-01')])]){const {card}=component(d);const ui=card.render();assert.equal(findAll(ui,n=>n.type==='select').length,0);assert.match(ui.props.text,/חודשי דיווח/);}
});
