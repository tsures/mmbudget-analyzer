// Independent report parser. No access to any reference data.
export type Item = {text:string; left:number; right:number; y:number; dir?:string};
export type Page = {number:number; width:number; height:number; items:Item[]};
export type Transaction = {id:string; date:string; period:string; ref:string; description:string; amount:number; kind:string; category:string; merchant:string; account:string; quantity:number|null; unitPrice:number|null; unit:string; buyer:string; line:string; receipt:string; page:number; sourceId:string; source:string; layer:'ledger'|'detail'};
export type Balance = {account:string; period:string; opening:number; debitActual:number; creditActual:number; source:string; page:number; debit?:number|null; credit?:number|null; interest?:number|null; closing?:number|null};
export type Receipt = {id:string; ref:string; date:string; buyer:string; merchant:string; page:number; expected:number|null; actual:number; items:number; source:string; incomplete?:boolean};
export type Issue = {page:number; message:string; raw:string};
export type Check = {page:number; label:string; expected:number|null; actual:number; ok:boolean};
export type Report = {unitExtractionVersion?:number;id:string;filename:string;type:'ledger'|'retail'|'meal';label:string;pages:number;transactions:Transaction[];balances:Balance[];receipts:Receipt[];issues:Issue[];checks:Check[];range:[string,string]};
export const clean=(s:string)=>s.normalize('NFKC').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,'').replace(/\s+/g,' ').trim();
const MONEY=/[-+]?(?:\d+|\d{1,3}(?:,\d{3})+)\.\d{2}/;
const DATE=/\d{1,2}\/\d{1,2}\/(?:\d{4}|\d{2})(?!\d)/;
const full=(re:RegExp,s:string)=>new RegExp(`^(?:${re.source})$`).test(s);
export function money(s:string):number|null {s=clean(s);if(!full(MONEY,s))return null;const n=Number(s.replace(/[,.]/g,''));return Number.isSafeInteger(n)?n:null;}
// Extract the whole numeric candidate first: never salvage a valid suffix from a malformed amount.
const firstMoney=(s:string)=>money(clean(s).match(/[-+]?[\d,.]*\d[\d,.]*/)?.[0]??'');
export function iso(s:string){let [d,m,y]=s.split('/').map(Number);if(y<100)y+=2000;const dt=new Date(Date.UTC(y,m-1,d));if(dt.getUTCFullYear()!==y||dt.getUTCMonth()!==m-1||dt.getUTCDate()!==d)throw Error('תאריך לא תקין');return dt.toISOString().slice(0,10);}
const lastDay=(period:string)=>{const [y,m]=period.split('-').map(Number);return new Date(Date.UTC(y,m,0)).toISOString().slice(0,10)};
export async function sha256(bytes:Uint8Array){const digest=await crypto.subtle.digest('SHA-256',new Uint8Array(bytes));return Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('')}
const stable=async(...parts:unknown[]) => (await sha256(new TextEncoder().encode(JSON.stringify(parts)))).slice(0,32);
export type Row={y:number;items:Item[];text:string;cell:(lo:number,hi:number)=>string;hasExact:(s:string)=>boolean};
export function groupRows(items:Item[]):Row[]{
 const groups:{y:number;items:Item[]}[]=[];
 const sorted=items.map((item,index)=>({...item,index,text:clean(item.text)})).filter(i=>i.text).sort((a,b)=>a.y-b.y||a.index-b.index);
 for(const item of sorted){let g=groups.at(-1);if(!g||item.y-g.y>3){g={y:item.y,items:[]};groups.push(g)}g.items.push(item)}
 return groups.map(g=>{const ordered=(g.items as (Item&{index:number})[]).sort((a,b)=>a.index-b.index);const cell=(lo:number,hi:number)=>clean(ordered.filter(i=>{const x=(i.left+i.right)/2;return x>=lo&&x<hi}).map(i=>i.text).join(' '));return {y:g.y,items:ordered,text:clean(ordered.map(i=>i.text).join(' ')),cell,hasExact:(s:string)=>ordered.some(i=>i.text===s)}});
}
// Retail PDFs have separate quantity and unit columns; some renderers emit
// a single text item for both. Keep the original code, never guess a missing unit.
export const RETAIL_UNIT_VERSION=2;
export function retailUnit(r:Row,merchant:string):string {
 const store=merchant==='כלבו';
 const valid=(s:string)=>/^[\p{L}][\p{L}\p{M}\s\-.'"״׳]{0,15}$/u.test(s);
 const quantityText=r.cell(store?150:138,store?210:190);
 const upper=store?160:145;
 const direct=r.cell(112,upper);
 if(valid(direct))return direct;
 const separate=clean(r.items.filter(i=>(i.left+i.right)/2>=112&&(i.left+i.right)/2<upper&&valid(i.text)).map(i=>i.text).join(' '));
 if(valid(separate))return separate;
 // A combined span is valid only when it consists of one amount and one code.
 const combined=clean(quantityText),numeric=combined.match(MONEY);
 if(numeric){const remaining=clean(combined.slice(0,numeric.index)+combined.slice((numeric.index??0)+numeric[0].length));if(valid(remaining))return remaining;}
 return '';
}
export function kindOf(text:string):[Report['type'],string]{
 if(/דו["״]?ח\s+תקציבים/.test(text))return ['ledger','תקציב אישי וחיסכון'];
 if(/קניות\s+(?:כלבו|כולבו)/.test(text))return ['retail','כלבו'];
 if(text.includes('קניות מרכולית'))return ['retail','מרכולית'];if(text.includes('קניות חדר אוכל'))return ['meal','חדר אוכל'];if(text.includes('קניות פאב'))return ['meal','פאב'];throw Error('מבנה הדוח אינו נתמך.');
}
export function classify(desc:string,amount:number,account:string):[string,string,string]{
 const has=(...xs:string[])=>xs.some(x=>desc.includes(x));
 if(has('העברה מהתקציב האישי','מחסכון','מחיסכון','מהחסכון','מהחיסכון','לחסכון הפרטי','לחיסכון הפרטי','כסף לתקציב')||(account==='חיסכון פרטי'&&has('העברה','תקציב')))return ['transfer','העברות פנימיות','העברה פנימית'];
 if(has('משיכה','כספומט','משך '))return ['cash','משיכות מזומן','משיכת מזומן'];
 if(has('חסכון לכל ילד','חיסכון לכל ילד'))return ['saving','חיסכון','חיסכון לכל ילד'];
 const rules:[string[],string,string][]=[
 [['ישראכרט','מאסטרקארד','ויזה','כאל','MAX'],'אשראי ללא פירוט','אשראי'],[['מרכולית'],'מזון וקניות','מרכולית'],[['כלבו','כולבו'],'מזון וקניות','כלבו'],[['חדר אוכל'],'מזון וקניות','חדר אוכל'],[['פאב'],'בילוי ופנאי','פאב'],[['חשמל','זיכוי דוד'],'דיור ותשתיות','חשמל'],[['אינטרנט','כבלים','נייד','טלפון'],'תקשורת','תקשורת'],[['נסיעות ברכב','מוסך','רכב','נהגות','רישיון'],'תחבורה','תחבורה'],[['ביטוח','תרופות','רפואי','רפואה','פיזיותרפיה','מושלם','רפ.'],'בריאות וביטוח','בריאות וביטוח'],[['חוג','חונכות','הוראה מתקנת','נערים'],'ילדים וחינוך','ילדים וחינוך'],[['תרומ'],'תרומות','תרומות'],[['יוגה','מועדון','פורים','מעדניה'],'בילוי ופנאי','בילוי ופנאי'],[['הקצבה','בתמורה','בונוס','משהבט','ריבית'],'הכנסות','הכנסות']];
 for(const [words,cat,merchant] of rules){if(!has(...words))continue;if(amount>0){if(['מרכולית','כלבו','חדר אוכל','פאב','אשראי'].includes(merchant)||(has('זיכוי','החזר')&&merchant!=='הכנסות'))return ['refund',cat,merchant];if(merchant==='הכנסות'&&has('הקצבה','בתמורה','בונוס','ריבית')&&!has('צוואה'))return ['income',cat,merchant];return ['credit',cat,merchant]}return ['expense',cat,merchant]}
 return [amount>0?'credit':'expense',amount>0?'זיכויים לא מסווגים':'לא מסווג','לא מסווג'];
}
type AddOptions={account?:string;period?:string;quantity?:number|null;price?:number|null;category?:string;buyer?:string;line?:string;receipt?:string;unit?:string};
type Current={id:string;ref:string;date:string;buyer:string;merchant:string;page:number};
export async function parsePages(pages:Page[],filename:string,id:string):Promise<Report>{
 if(!pages.length||pages.length>500)throw Error('מספר עמודים לא תקין (עד 500).');
 const rowsByPage=pages.map(p=>({...p,rows:groupRows(p.items)}));
 const [typ,merchant]=kindOf(rowsByPage[0].rows.map(r=>r.text).join(' '));
 const result:Report={...(typ==='retail'?{unitExtractionVersion:RETAIL_UNIT_VERSION}:{}),id,filename,type:typ,label:merchant,pages:pages.length,transactions:[],balances:[],receipts:[],issues:[],checks:[],range:['','']};
 const tx=result.transactions;const counts=new Map<string,number>();
 const issue=(page:number,message:string,raw='')=>result.issues.push({page,message,raw:raw.slice(0,350)});
 const check=(page:number,label:string,expected:number|null,actual:number)=>{result.checks.push({page,label,expected,actual,ok:expected===actual});if(expected!==actual)issue(page,'אי התאמה לסכום המודפס: '+label,`${actual} / ${expected}`)};
 const add=async(page:number,date:string,ref:string,description:string,amount:number,o:AddOptions={})=>{
  const {account='',period=date.slice(0,7),quantity=null,price=null,category,buyer='',line='',receipt='',unit=''}=o;
  const [kind,cat,m]=typ==='ledger'?classify(description,amount,account):[amount<0?'expense':'refund',category||'ללא קבוצת פריט',merchant];
  const key=[typ,m,account,period,date,ref,description,amount,quantity,category??null,buyer,line];const serialized=JSON.stringify(key);const n=(counts.get(serialized)??0)+1;counts.set(serialized,n);
  const rec:Transaction={id:await stable(...key,n),date,period,ref,description,amount,kind,category:cat,merchant:m,account,quantity,unitPrice:price,unit,buyer,line,receipt,page,sourceId:id,source:filename,layer:typ==='ledger'?'ledger':'detail'};tx.push(rec);return rec;
 };
 if(typ==='ledger'){
  let account='',period='',section:Balance|null=null;
  for(const pg of rowsByPage)for(const r of pg.rows){const p=pg.number,{text,cell}=r;
   if((text==='תקציב אישי'||r.hasExact('תקציב אישי')&&r.items.length<=3)&&!DATE.test(text)){account='תקציב אישי';continue}
   if((['חסכון פרטי','חיסכון פרטי'].includes(text)||(r.hasExact('חסכון פרטי')||r.hasExact('חיסכון פרטי'))&&r.items.length<=3)&&!DATE.test(text)){account='חיסכון פרטי';continue}
   if(text.includes('יתרת פתיחה')){const mo=text.match(/(\d{1,2})\/(\d{4})/),opening=money(cell(0,150));if(mo&&account&&opening!==null&&+mo[1]>=1&&+mo[1]<=12){period=`${mo[2]}-${mo[1].padStart(2,'0')}`;if(!section||section.account!==account||section.period!==period){if(section&&section.closing===undefined)issue(p,'מקטע תקציב ללא יתרת סגירה',JSON.stringify(section));section={account,period,opening,debitActual:0,creditActual:0,source:filename,page:p}}else if(section.opening!==opening)issue(p,'יתרת פתיחה שונה בעמוד המשך',text)}else issue(p,'יתרת פתיחה לא מזוהה',text);continue}
   if(text.includes('סה"כ שוטף')&&section){section.debit=firstMoney(cell(150,225));section.credit=money(cell(0,150));if(section.debit===null||section.credit===null)issue(p,'סיכום חובה/זכות לא מזוהה',text);else{check(p,period+' '+account+' — חובה',section.debit,section.debitActual);check(p,period+' '+account+' — זכות',section.credit,section.creditActual)}continue}
   if(r.hasExact('ריבית')&&section){const amt=money(cell(0,150));section.interest=amt;if(amt!==null&&amt!==0)await add(p,lastDay(period),'ריבית-'+period,'ריבית',amt,{account,period});continue}
   if(text.includes('יתרת סגירה')&&section){section.closing=money(cell(0,150));if(section.closing!==null)check(p,period+' '+account+' — יתרת סגירה',section.closing,section.opening+section.creditActual-section.debitActual+(section.interest||0));else issue(p,'יתרת סגירה לא מזוהה',text);result.balances.push(section);section=null;continue}
   const ref=cell(515,580),dt=cell(465,514);
   if(/^\d{7,12}$/.test(ref)&&full(DATE,dt)){const desc=cell(270,465),debit=money(cell(150,225)),credit=money(cell(0,150)),qty=money(cell(225,270));if(!section||!desc||(debit===null&&credit===null)){issue(p,'רשומת תקציב חסרה',text);continue}try{const date=iso(dt);for(const amt of [...(debit!==null?[-debit]:[]),...(credit!==null?[credit]:[])])await add(p,date,ref,desc,amt,{account,period,quantity:qty!==null?qty/100:null});section.debitActual+=debit??0;section.creditActual+=credit??0}catch{issue(p,'תאריך לא תקין',text)}}else if(DATE.test(text)&&/\b\d{9}\b/.test(text)&&!text.includes('דו"ח'))issue(p,'שורת מסמך לא מזוהה',text);
  }
  if(section)issue(pages.length,'מקטע תקציב שלא נסגר',JSON.stringify(section));
 }else{
  let current:Current|null=null,totalPrinted:number|null=null,pending:Transaction[]=[],incomplete=false;
  const close=(p:number,total:number|null)=>{if(!current||!pending.length){issue(p,'סיכום קנייה ללא פריטים',String(total));current=null;pending=[];incomplete=false;return}const actual=-pending.reduce((n,t)=>n+t.amount,0);check(p,'תעודה '+current.ref,total,actual);result.receipts.push({...current,expected:total,actual,items:pending.length,source:filename,...(incomplete?{incomplete:true}:{})});current=null;pending=[];incomplete=false};
  const abandon=(p:number,message:string)=>{if(current&&pending.length){issue(p,message,current.ref);incomplete=true;close(p,null);}else{current=null;pending=[];incomplete=false;}};
  const newReceipt=async(p:number,dt:string,ref:string,buyer:string):Promise<Current>=>({id:await stable(merchant,dt,ref),ref,date:dt,buyer,merchant,page:p});
  for(const pg of rowsByPage)for(const r of pg.rows){const p=pg.number,{text,cell}=r;
   if(typ==='retail'){
    const dateMatch=text.match(DATE);
    if(text.includes('תעודה')&&text.includes('תאריך')&&dateMatch){if(current)abandon(p,'קנייה קודמת ללא סיכום');const ref=cell(470,536),buyer=cell(210,316);if(!/^\d{5,12}$/.test(ref)){issue(p,'מספר תעודה לא מזוהה',text);continue}try{current=await newReceipt(p,iso(dateMatch[0]),ref,buyer)}catch{issue(p,'תאריך לא תקין',text)}continue}
    if(text.includes('סה"כ קנייה')){close(p,firstMoney(cell(0,112)));continue}
    if(text.includes('סה"כ לחבר')||(text.includes('סה"כ')&&!text.includes('קנייה'))){const val=firstMoney(cell(0,112));if(val!==null)totalPrinted=val;continue}
    const amount=money(cell(0,112)),line=cell(465,515);
    if(amount!==null&&/^\d+$/.test(line)){const qty=firstMoney(cell(merchant==='כלבו'?150:138,merchant==='כלבו'?210:190)),desc=cell(320,463),cat=cell(merchant==='כלבו'?210:190,320);const unit=retailUnit(r,merchant);if(!current||qty===null||!desc){if(current)incomplete=true;issue(p,'פריט קנייה חסר',text);continue}pending.push(await add(p,current.date,current.ref,desc,-amount,{quantity:qty/100,category:cat,buyer:current.buyer,line,receipt:current.id,unit}));continue}
    if(current&&(amount!==null||/^\d+$/.test(line))){incomplete=true;issue(p,'שורת פריט לא מזוהה',text);}
   }else{
    const dt=cell(438,482),ref=cell(482,535),amount=money(cell(0,106));
    if(full(DATE,dt)&&/^\d{6,12}$/.test(ref)){let date:string;try{date=iso(dt)}catch{issue(p,'תאריך לא תקין',text);continue}const buyer=cell(535,595),qty=money(cell(106,156)),price=money(cell(156,211)),desc=cell(211,350);if(current&&(current.ref!==ref||current.date!==date)){abandon(p,'קנייה ללא סיכום')}if(!current)current=await newReceipt(p,date,ref,buyer);if(amount===null||qty===null||price===null||!desc){incomplete=true;issue(p,'פריט קנייה חסר',text);continue}pending.push(await add(p,date,ref,desc,-amount,{quantity:qty/100,price,category:merchant==='חדר אוכל'?'ארוחות':'פאב',buyer,receipt:current.id}));continue}
    if(text.includes('סה"כ')){const val=firstMoney(cell(0,106));if(val!==null)totalPrinted=val;continue}
    if(amount!==null&&!cell(106,535)){close(p,amount);continue}if(amount!==null&&DATE.test(text)){if(current)incomplete=true;issue(p,'שורת קנייה לא מזוהה',text);}
   }
  }
  if(current)abandon(pages.length,'קנייה אחרונה ללא סיכום');
  if(totalPrinted!==null)check(pages.length,'סך הדוח',totalPrinted,-tx.reduce((n,t)=>n+t.amount,0));else issue(pages.length,'לא נמצאה שורת סך הדוח');
 }
 if(!tx.length&&!result.balances.length)throw Error('לא חולצו רשומות תקינות מהדוח.');
 const dates=tx.map(t=>t.date).sort();result.range=[dates[0]??'',dates.at(-1)??''];return result;
}
