import {consolidate,analytics} from './engine.js';
import {parsePages,money,iso,classify} from './parser.ts';
import {equal,snapshot} from './regression.js';

const budget='תקציב אישי', savings='חיסכון פרטי';
const tx=(id,amount,opts={})=>({id,date:'2025-01-10',period:'2025-01',ref:id,description:'פריט בדיקה',amount,kind:amount<0?'expense':'income',category:'בדיקה',merchant:'בדיקה',account:budget,quantity:null,unitPrice:null,unit:'',buyer:'',line:'',receipt:'',page:1,sourceId:'synthetic',source:'synthetic.pdf',layer:'ledger',...opts});
const detail=(id,amount,receipt,opts={})=>tx(id,amount,{layer:'detail',account:'',kind:amount<0?'expense':'refund',merchant:'כלבו',category:'מזון',receipt,ref:receipt,quantity:1,...opts});
const report=(id,transactions,balances=[])=>{
 const grouped=new Map();for(const t of transactions.filter(t=>t.layer==='detail')){if(!grouped.has(t.receipt))grouped.set(t.receipt,[]);grouped.get(t.receipt).push(t)}
 const receipts=[...grouped].map(([id,rows])=>({id,ref:rows[0].ref,date:rows[0].date,buyer:rows[0].buyer,merchant:rows[0].merchant,page:1,expected:-rows.reduce((n,t)=>n+t.amount,0),actual:-rows.reduce((n,t)=>n+t.amount,0),items:rows.length,source:'synthetic.pdf'}));
 return {id,filename:`${id}.pdf`,type:transactions[0]?.layer==='detail'?'retail':'ledger',label:'דוח סינתטי',pages:1,transactions:transactions.map(t=>({...t,sourceId:id,source:`${id}.pdf`})),balances,receipts,checks:[],issues:[],range:['2025-01-01','2025-12-31']};
};
const balance=(period,opening,debit,credit,closing,interest=0,account=budget)=>({account,period,opening,debitActual:debit,creditActual:credit,debit,credit,closing,interest,page:1,source:'synthetic.pdf'});
const ledger=(rows,balances=[])=>report('ledger',rows,balances);
const values=(rs,mode='ledger',filters={})=>{const d=consolidate(rs),a=analytics(d,{mode,...filters});return {expense:a.out,income:a.inc,credit:a.cr,count:a.count}};
const totals=(rs)=>{const d=consolidate(rs);return {count:d.transactions.length,duplicates:d.duplicates,conflicts:d.conflicts.length,net:d.transactions.reduce((n,t)=>n+t.amount,0)}};
const select=(rs,filter={})=>analytics(consolidate(rs),{mode:'ledger',...filter});
const cases=[];
function add(id,group,title,expected,run,critical=true){cases.push({id,group,title,expected,run,critical});}
const row=(y,values)=>values.map(([x,text])=>({text,left:x-1,right:x+1,y}));
const page=(rows,number=1)=>({number,width:612,height:792,items:rows.flatMap(([y,v])=>row(y,v))});
const retailPage=(lines=[['1','20.00','2.00'],['2','-5.00','1.00']],total='15.00',ref='12345678',closed=true)=>page([[10,[[275,'דוח קניות כלבו']]],[40,[[550,'תעודה:'],[500,ref],[390,'תאריך: 01/01/2025'],[275,'קונה לדוגמה']]],...lines.map(([id,amount,qty],i)=>[60+i*20,[[495,id],[390,'פריט א'],[275,'מזון'],[190,qty],[140,'יח'],[90,amount]]]),...(closed?[[200,[[155,'סה"כ קנייה'],[90,total]]],[220,[[155,'סה"כ לחבר'],[90,total]]]]:[])]);
const throws=async(fn)=>{try{await fn();return false}catch{return true}};

add('F01','כספים','הכנסה, הוצאה וזיכוי נפרדים',{expense:8000,income:20000,credit:500,count:4},()=>values([ledger([tx('e',-10000),tx('r',2000,{kind:'refund'}),tx('i',20000),tx('c',500,{kind:'credit'})])]));
add('F02','כספים','מזומן וחיסכון אינם הוצאות צריכה',{expense:1000,income:0,credit:0,count:3},()=>values([ledger([tx('e',-1000),tx('c',-3000,{kind:'cash'}),tx('s',-2000,{kind:'saving'})])]));
add('F03','כספים','זיכוי העולה על רכישה נשאר הוצאה שלילית',{expense:-200,income:0,credit:0,count:1},()=>values([report('refund',[detail('r',200,'R')])],'detail'));
add('F04','כספים','דיוק אגורות בחיבור ובהחזר',30,()=>values([report('r',[detail('a',-10,'R'),detail('b',-20,'R'),detail('c',-30,'R'),detail('d',30,'R')])],'detail').expense);
add('F05','כספים','הכנסה מזוהה וזיכוי לא מסווג אינם מתערבבים',['income','credit','refund','cash','saving','transfer'],()=>[['הקצבה',500],['תקבול לא מזוהה',500],['החזר כלבו',500],['משך 800 דולר',-500],['חיסכון לכל ילד',-500],['העברה מהתקציב האישי',-500]].map(([s,n])=>classify(s,n,budget)[0]));
add('F06','כספים','אשראי מרוכז אינו מזוהה כהעברה פנימית',['expense','אשראי'],()=>{const [kind,,merchant]=classify('ישראכרט 9999',-500,budget);return [kind,merchant]});
add('F07','כספים','החזר מחדר אוכל מפחית הוצאה',['refund','חדר אוכל'],()=>{const [k,,m]=classify('זיכוי חדר אוכל',500,budget);return [k,m]});
add('T01','העברות','העברה בין חשבונות מאושרת פעם אחת',{paired:2,expense:0,income:0,net:0},()=>{const rs=[ledger([tx('a',-10000,{kind:'transfer',ref:'X'}),tx('b',10000,{kind:'transfer',ref:'X',account:savings})])],d=consolidate(rs),a=analytics(d,{mode:'ledger'});return {paired:d.ledger.filter(t=>t.transferConfirmed).length,expense:a.out,income:a.inc,net:d.ledger.reduce((s,t)=>s+t.amount,0)}});
add('T02','העברות','תנועת העברה בודדת אינה מקבלת אישור',0,()=>consolidate([ledger([tx('a',-100,{kind:'transfer'})])]).ledger.filter(t=>t.transferConfirmed).length);
for(const [id,title,overrides] of [['T03','מסמך שונה',{ref:'Y'}],['T04','יום שונה',{date:'2025-01-11'}],['T05','חודש חשבונאי שונה',{period:'2025-02'}],['T06','אותו חשבון',{account:budget}],['T07','סכום שונה',{amount:101}]])add(id,'העברות',`אין זיווג שגוי — ${title}`,0,()=>consolidate([ledger([tx('a',-100,{kind:'transfer',ref:'X'}),tx('b',100,{kind:'transfer',ref:'X',account:savings,...overrides})])]).ledger.filter(t=>t.transferConfirmed).length);
add('T08','העברות','התאמה חד-חד-ערכית, ללא שימוש כפול בתנועה',2,()=>consolidate([ledger([tx('a',-100,{kind:'transfer',ref:'X'}),tx('b',-100,{kind:'transfer',ref:'X'}),tx('c',100,{kind:'transfer',ref:'X',account:savings})])]).ledger.filter(t=>t.transferConfirmed).length);
add('D01','כפילויות','ייבוא זהה פעמיים אינו מכפיל רשומות',{count:2,duplicates:2,conflicts:0,net:-300},()=>{const r=report('r',[detail('a',-100,'R'),detail('b',-200,'R')]);return totals([r,r])});
add('D02','כפילויות','קובץ עם מזהה שונה ואותה קבלה מזוהה ככפילות',{count:2,duplicates:2,conflicts:0,net:-300},()=>{const rows=[detail('a',-100,'R'),detail('b',-200,'R')];return totals([report('r1',rows),report('r2',rows)])});
add('D03','כפילויות','חפיפת קבלה מלאה, לצד קבלה חדשה',{count:3,duplicates:1,conflicts:0,net:-600},()=>totals([report('r1',[detail('a',-100,'R1'),detail('b',-200,'R2')]),report('r2',[detail('b',-200,'R2'),detail('c',-300,'R3')])]));
add('D04','כפילויות','שתי רכישות זהות עם מזהי קבלה שונים נשמרות',{count:2,duplicates:0,conflicts:0,net:-200},()=>totals([report('r',[detail('a',-100,'R1'),detail('b',-100,'R2')])]));
add('D05','כפילויות','שתי שורות זהות לגיטימיות בתוך קבלה נשמרות',{count:2,duplicates:0,conflicts:0,net:-200},()=>totals([report('r',[detail('a',-100,'R'),detail('b',-100,'R')])]));
add('D06','כפילויות','קבלה חופפת עם תוכן שונה מסומנת כקונפליקט',1,()=>consolidate([report('a',[detail('x',-100,'R')]),report('b',[detail('y',-150,'R')])]).conflicts.length);
add('D07','כפילויות','חודש תקציב חופף עם תוכן שונה מסומן כקונפליקט',1,()=>consolidate([report('a',[tx('x',-100)]),report('b',[tx('y',-150)])]).conflicts.length);
add('D08','כפילויות','שינוי ערך תחת מזהה רשומה זהה חייב להיות קונפליקט',1,()=>consolidate([report('a',[detail('x',-100,'R')]),report('b',[detail('x',-150,'R')])]).conflicts.length);
add('D09','כפילויות','סדר טעינה אינו משפיע על דוחות ללא קונפליקט',true,()=>{const rs=[report('a',[detail('x',-100,'R1')]),report('b',[detail('x',-100,'R1'),detail('y',-200,'R2')])];return equal(totals(rs),totals([...rs].reverse()))});
add('D10','כפילויות','קונפליקט לא מוכרע לפי סדר בחירת הקבצים',true,()=>{const rs=[report('a',[tx('a',-100)]),report('b',[tx('b',-200)])];const x=consolidate(rs),y=consolidate([...rs].reverse());return x.transactions.reduce((n,t)=>n+t.amount,0)===y.transactions.reduce((n,t)=>n+t.amount,0)});
add('D11','כפילויות','חפיפה בין תקופות נפרדות אינה מונעת קליטת חודש חדש',2,()=>consolidate([report('a',[tx('a',-100)]),report('b',[tx('b',-200,{period:'2025-02',date:'2025-02-10'})])]).transactions.length);
add('D12','כפילויות','מחיר יחידה שונה תחת מזהה זהה דורש קונפליקט',1,()=>consolidate([report('a',[detail('x',-100,'R',{unitPrice:100})]),report('b',[detail('x',-100,'R',{unitPrice:150})])]).conflicts.length);
add('R01','הצלבות','תקציב וקניות מוצגים בשכבות נפרדות',{ledger:3000,detail:3000,linked:'תואם'},()=>{const rs=[ledger([tx('e',-3000,{merchant:'כלבו'})],[balance('2025-01',10000,3000,0,7000)]),report('shop',[detail('a',-1000,'R1'),detail('b',-2000,'R2')])];const d=consolidate(rs);return {ledger:analytics(d,{mode:'ledger'}).out,detail:analytics(d,{mode:'detail'}).out,linked:d.links[0].status}});
add('R02','הצלבות','פער בין קניות לחיוב המרכזי מוצג ולא מתווסף לתקציב',{difference:100,ledger:1000,status:'פער — לא אוחד'},()=>{const d=consolidate([ledger([tx('e',-1000,{merchant:'כלבו'})],[balance('2025-01',10000,1000,0,9000)]),report('shop',[detail('a',-1100,'R')])]);return {difference:d.links[0].difference,ledger:analytics(d,{mode:'ledger'}).out,status:d.links[0].status}});
add('R03','הצלבות','פירוט בלבד אינו הופך להוצאה בדוח תקציב',{ledger:0,detail:1000,status:'אין דוח תקציב'},()=>{const d=consolidate([report('shop',[detail('a',-1000,'R')])]);return {ledger:analytics(d,{mode:'ledger'}).out,detail:analytics(d,{mode:'detail'}).out,status:d.links[0].status}});
add('R04','הצלבות','יתרה לא מאוזנת אינה מסמנת חודש כמכוסה',false,()=>consolidate([ledger([tx('a',-100)],[balance('2025-01',1000,100,0,901)])]).ledgerMonths.has('2025-01'));
add('R05','הצלבות','יתרה עם ריבית מתאזנת נכון',true,()=>consolidate([ledger([tx('a',-100)],[balance('2025-01',1000,100,0,905,5)])]).ledgerMonths.has('2025-01'));
add('R06','הצלבות','חודש ללא נתונים אינו מוגדר מכוסה',false,()=>select([]).covered);
add('R07','הצלבות','הפרשי יתרות באותו חשבון וחודש דורשים קונפליקט',1,()=>{const rows=[tx('a',-100)];return consolidate([report('a',rows,[balance('2025-01',1000,100,0,900)]),report('b',rows,[balance('2025-01',2000,100,0,1900)])]).conflicts.length});
add('A01','אנליטיקה','סינון חודש וקטגוריה',100,()=>select([ledger([tx('a',-100,{category:'מזון'}),tx('b',-200,{category:'חשמל'}),tx('c',-300,{category:'מזון',period:'2025-02',date:'2025-02-10'})])],{month:'2025-01',category:'מזון'}).out);
add('A02','אנליטיקה','סינון תאריכים כולל קצוות',300,()=>select([ledger([tx('a',-100,{date:'2025-01-10'}),tx('b',-200,{date:'2025-01-20'}),tx('c',-300,{date:'2025-01-21'})])],{from:'2025-01-10',to:'2025-01-20'}).out);
add('A03','אנליטיקה','סכום קטגוריות לאחר זיכוי תואם לסך ההוצאות',700,()=>select([ledger([tx('a',-500,{category:'א'}),tx('b',-300,{category:'ב'}),tx('c',100,{kind:'refund',category:'א'})])]).categories.reduce((n,x)=>n+x.value,0));
add('A04','אנליטיקה','ספירת קבלות ולא מספר פריטים',2,()=>values([report('r',[detail('a',-100,'R1'),detail('b',-200,'R1'),detail('c',-300,'R2')])],'detail').count);
const series=(amounts,months=amounts.map((_,i)=>`2025-${String(i+1).padStart(2,'0')}`))=>ledger(amounts.map((n,i)=>tx(`m${i}`,-n,{period:months[i],date:`${months[i]}-10`,description:`שירות ${i+1}/25`,merchant:'שירות'})),amounts.map((n,i)=>balance(months[i],100000,n,0,100000-n)));
add('A05','אנליטיקה','זיהוי תשלום קבוע בשלושה חודשים רצופים',{count:1,avg:1000,fixed:3000},()=>{const a=select([series([1000,1000,1000])]);return {count:a.rec.length,avg:a.rec[0]?.avg,fixed:a.fixed}});
add('A06','אנליטיקה','אין זיהוי סדרה רצופה בחודשים לא עוקבים',0,()=>select([series([1000,1000,1000],['2025-01','2025-03','2025-05'])]).rec.length);
add('A07','אנליטיקה','תחזית ממוצע שלושת החודשים האחרונים',5000,()=>select([series([1000,2000,3000,4000,5000,6000])]).forecast);
add('A08','אנליטיקה','אין תחזית כשיש חודש חסר',null,()=>select([series([1000,2000,3000,4000,5000,6000],['2025-01','2025-02','2025-03','2025-05','2025-06','2025-07'])]).forecast);
add('A09','אנליטיקה','שינוי חודשי בין חודשים מאוזנים',0.5,()=>select([series([2000,3000])]).change);
add('A10','אנליטיקה','אין שינוי חודשי על טווח תאריכים חלקי',null,()=>select([series([2000,3000])],{from:'2025-01-10',to:'2025-02-10'}).change);
add('A11','אנליטיקה','אין תחזית ללא שישה חודשים',null,()=>select([series([1000,2000,3000,4000,5000])]).forecast);
add('P01','פענוח','פענוח זיכוי וחשבונאות מקבלה סינתטית',{amounts:[-2000,500],total:1500,passed:2},async()=>{const r=await parsePages([retailPage()],'fixture.pdf','f');return {amounts:r.transactions.map(t=>t.amount),total:r.receipts[0].actual,passed:r.checks.filter(c=>c.ok).length}});
add('P02','פענוח','קובץ ללא תבנית מוכרת נדחה',true,()=>throws(()=>parsePages([page([[10,[[100,'Unknown report']]]])],'x.pdf','x')));
add('P03','פענוח','דוח ריק נדחה',true,()=>throws(()=>parsePages([page([[10,[[275,'דוח קניות כלבו']]]])],'x.pdf','x')));
add('P04','פענוח','תאריך שאינו חוקי נדחה',true,()=>throws(()=>iso('31/02/2025')));
add('P05','פענוח','סכום שלילי עם הפרדת אלפים נשמר באגורות',-123456,()=>money('-1,234.56'));
add('P06','פענוח','פורמט אלפים פגום נדחה',null,()=>money('1,,23.45'));
add('P07','פענוח','קבלה ללא סיכום אינה מתקבלת ללא אזהרה',true,async()=>{const r=await parsePages([retailPage([['1','20.00','1.00']],'20.00','12345678',false)],'x.pdf','x');return r.issues.length>0});
add('P08','פענוח','קבלה ללא סיכום אינה נכנסת לסכומי הוצאות לפני אימות',0,async()=>{try{const r=await parsePages([retailPage([['1','20.00','1.00']],'20.00','12345678',false)],'x.pdf','x');return values([r],'detail').expense}catch{return 0}});
add('P09','פענוח','אי התאמה של אגורה נשארת גלויה',1,async()=>{const r=await parsePages([retailPage([['1','1.01','1.00']],'1.00')],'x.pdf','x');return r.checks.filter(c=>!c.ok).length>0?Math.abs(r.checks[0].actual-r.checks[0].expected):0});
add('P10','פענוח','פענוח חוזר מייצר מזהים יציבים גם בשם קובץ אחר',true,async()=>{const a=await parsePages([retailPage()],'a.pdf','a'),b=await parsePages([retailPage()],'b.pdf','b');return equal(a.transactions.map(t=>t.id),b.transactions.map(t=>t.id))});
add('P11','פענוח','חפיפה אמיתית ברמת קבלות מפוענחות מזהה כפילויות',{count:3,duplicates:2,conflicts:0,net:-2000},async()=>{const a=await parsePages([retailPage()],'a.pdf','a'),b=await parsePages([retailPage()],'b.pdf','b'),c=await parsePages([retailPage([['1','5.00','1.00']],'5.00','12345679')],'c.pdf','c');return totals([a,b,c])});
add('P12','פענוח','אותו שם מוצר וכמות עם מספר שורה אחר נשמרים',2,async()=>{const r=await parsePages([retailPage([['1','2.00','1.00'],['2','2.00','1.00']],'4.00')],'x.pdf','x');return new Set(r.transactions.map(t=>t.id)).size});
add('S01','עומסים','10,000 רשומות, 1,000 קבלות, טעינה כפולה',{count:10000,receipts:1000,expense:1000000,duplicates:10000,conflicts:0},()=>{const rs=[report('stress',Array.from({length:10000},(_,i)=>detail(`stress-${i}`,-100,`R${Math.floor(i/10)}`)))];const d=consolidate([...rs,...rs]),a=analytics(d,{mode:'detail'});return {count:d.transactions.length,receipts:a.count,expense:a.out,duplicates:d.duplicates,conflicts:d.conflicts.length}});

export async function runSyntheticSuite(onResult=()=>{}){
  const results=[];
  for(const c of cases){const start=performance.now();let actual,error;try{actual=await c.run()}catch(e){error=e instanceof Error?e.message:String(e)}
    const result={id:c.id,group:c.group,title:c.title,critical:c.critical,status:!error&&equal(c.expected,actual)?'PASS':'FAIL',expected:c.expected,actual:actual??null,ms:Math.round((performance.now()-start)*100)/100,...(error?{error}:{})};
    results.push(result);onResult(result);if(typeof requestAnimationFrame==='function')await new Promise(r=>setTimeout(r,0));
  }
  return {total:results.length,passed:results.filter(r=>r.status==='PASS').length,failed:results.filter(r=>r.status==='FAIL').length,criticalFailures:results.filter(r=>r.status==='FAIL'&&r.critical).length,results};
}
