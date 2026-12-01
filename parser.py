"""Local PDF adapters for One ERP/Crystal Reports. All money is integer agorot."""
import re, hashlib, collections, calendar
from datetime import date, datetime
from decimal import Decimal
import fitz

MONEY = re.compile(r'[-+]?\d[\d,]*\.\d{2}(?!\d)')
DATE = re.compile(r'\d{1,2}/\d{1,2}/(?:\d{4}|\d{2})(?!\d)')
MONTH = re.compile(r'(\d{1,2})/(\d{4})')


def clean(s):
    return ' '.join(re.sub('[\u200e\u200f\u202a-\u202e\u2066-\u2069]', '', s).split())


def money(s):
    m = MONEY.fullmatch(clean(s))
    return int(Decimal(m[0].replace(',', '')) * 100) if m else None


def first_money(s):
    m = MONEY.search(s)
    return money(m[0]) if m else None


def iso(s):
    d,m,y = map(int,s.split('/')); y += 2000 if y<100 else 0
    return date(y,m,d).isoformat()


def stable(*parts):
    return hashlib.sha256('\x1f'.join(map(str, parts)).encode()).hexdigest()[:32]


def rows(page):
    spans=[]
    for b in page.get_text('rawdict')['blocks']:
        for l in b.get('lines',[]):
            for s in l['spans']:
                text=clean(''.join(c['c'] for c in s['chars']))
                if text: spans.append((s['bbox'][1],s['bbox'][0],s['bbox'][2],text,s['chars']))
    groups=[]
    for s in sorted(spans,key=lambda s:s[0]):
        if not groups or s[0]-groups[-1][0]>2.5: groups.append((s[0],[s]))
        else: groups[-1][1].append(s)
    for y,sp in groups:
        yield y, sp, ' '.join(s[3] for s in sp)


def cell(sp,lo,hi):
    # Keep character stream order inside each Crystal Reports column; no RTL reversal.
    out=[]
    for s in sp:
        if s[2]<lo or s[1]>hi: continue
        out.append(''.join(c['c'] for c in s[4] if lo <= (c['bbox'][0]+c['bbox'][2])/2 < hi))
    return clean(' '.join(out))


def kind_of(text):
    if 'דו"ח תקציבים' in text: return 'ledger','תקציב אישי וחיסכון'
    if 'קניות כלבו' in text or 'קניות כולבו' in text: return 'retail','כלבו'
    if 'קניות מרכולית' in text: return 'retail','מרכולית'
    if 'קניות חדר אוכל' in text: return 'meal','חדר אוכל'
    if 'קניות פאב' in text: return 'meal','פאב'
    raise ValueError('מבנה הדוח אינו נתמך. נדרשת תבנית מוכרת של דוחות התקציב או הקניות.')


def classify(desc, amount, account):
    def has(*xs): return any(x in desc for x in xs)
    if has('העברה מהתקציב האישי','מחסכון','מחיסכון','מהחסכון','מהחיסכון','לחסכון הפרטי','לחיסכון הפרטי','כסף לתקציב') or (account=='חיסכון פרטי' and has('העברה','תקציב')):
        return 'transfer','העברות פנימיות','העברה פנימית'
    if has('משיכה','כספומט','משך '): return 'cash','משיכות מזומן','משיכת מזומן'
    if has('חסכון לכל ילד','חיסכון לכל ילד'): return 'saving','חיסכון','חיסכון לכל ילד'
    for words,cat,merchant in [
      (('ישראכרט','מאסטרקארד','ויזה','כאל','MAX'),'אשראי ללא פירוט','אשראי'),
      (('מרכולית',),'מזון וקניות','מרכולית'),(('כלבו','כולבו'),'מזון וקניות','כלבו'),
      (('חדר אוכל',),'מזון וקניות','חדר אוכל'),(('פאב',),'בילוי ופנאי','פאב'),
      (('חשמל','זיכוי דוד'),'דיור ותשתיות','חשמל'),(('אינטרנט','כבלים','נייד','טלפון'),'תקשורת','תקשורת'),
      (('נסיעות ברכב','מוסך','רכב','נהגות','רישיון'),'תחבורה','תחבורה'),
      (('ביטוח','תרופות','רפואי','רפואה','פיזיותרפיה','מושלם','רפ.'),'בריאות וביטוח','בריאות וביטוח'),
      (('חוג','חונכות','הוראה מתקנת','נערים'),'ילדים וחינוך','ילדים וחינוך'),
      (('תרומ',),'תרומות','תרומות'),(('יוגה','מועדון','פורים','מעדניה'),'בילוי ופנאי','בילוי ופנאי'),
      (('הקצבה','בתמורה','בונוס','משהבט','ריבית'),'הכנסות','הכנסות')]:
        if has(*words):
            if amount>0:
                if merchant in ('מרכולית','כלבו','חדר אוכל','פאב','אשראי') or (has('זיכוי','החזר') and merchant!='הכנסות'): return 'refund',cat,merchant
                if merchant=='הכנסות' and has('הקצבה','בתמורה','בונוס','ריבית') and not has('צוואה'): return 'income',cat,merchant
                return 'credit',cat,merchant
            return 'expense',cat,merchant
    return ('credit' if amount>0 else 'expense'),('זיכויים לא מסווגים' if amount>0 else 'לא מסווג'), 'לא מסווג'


def parse_pdf(data,filename):
    doc=fitz.open(stream=data,filetype='pdf')
    if doc.needs_pass: raise ValueError('הקובץ מוגן בסיסמה.')
    if len(doc)>500: raise ValueError('הקובץ חורג ממגבלת 500 עמודים.')
    typ, merchant=kind_of(doc[0].get_text())
    result={'id':hashlib.sha256(data).hexdigest(),'filename':filename,'type':typ,'label':merchant,'pages':len(doc),'transactions':[],'balances':[],'receipts':[],'issues':[],'checks':[]}
    tx=result['transactions']; issues=result['issues']; checks=result['checks']
    def issue(p,msg,raw=''):
        issues.append({'page':p,'message':msg,'raw':raw[:350]})
    def check(p,label,expected,actual):
        checks.append({'page':p,'label':label,'expected':expected,'actual':actual,'ok':expected==actual})
        if expected!=actual: issue(p,'אי התאמה לסכום המודפס: '+label, f'{actual} / {expected}')
    counts=collections.Counter()
    def add(p,dt,ref,desc,amount,account='',period=None,quantity=None,price=None,category=None,buyer='',line='',receipt='',unit=''):
        if typ=='ledger': k,cat,m=classify(desc,amount,account)
        else: k,cat,m=('expense' if amount<0 else 'refund'),category or 'ללא קבוצת פריט',merchant
        period=period or dt[:7]
        # Occurrence distinguishes legitimate repeated rows even with equal document and amount.
        key=(typ,m,account,period,dt,ref,desc,amount,quantity,category,buyer,line)
        counts[key]+=1
        rec={'id':stable(*key,counts[key]),'date':dt,'period':period,'ref':ref,'description':desc,'amount':amount,'kind':k,'category':cat,'merchant':m,'account':account,'quantity':quantity,'unitPrice':price,'unit':unit,'buyer':buyer,'line':line,'receipt':receipt,'page':p,'sourceId':result['id'],'source':filename,'layer':'ledger' if typ=='ledger' else 'detail'}
        tx.append(rec); return rec
    if typ=='ledger':
        account=period=None; section=None
        for p,page in enumerate(doc,1):
            for y,sp,text in rows(page):
                if 'תקציב אישי' in text and ('תקציב אישי' in [s[3] for s in sp]): account='תקציב אישי'; continue
                if any(s[3] in ('חסכון פרטי','חיסכון פרטי') for s in sp): account='חיסכון פרטי'; continue
                if 'יתרת פתיחה' in text:
                    mo=MONTH.search(text); opening=money(cell(sp,0,150))
                    if mo and account and opening is not None:
                        period=f'{mo[2]}-{int(mo[1]):02d}'
                        if not section or (section['account'],section['period'])!=(account,period):
                            if section and 'closing' not in section: issue(p,'מקטע תקציב ללא יתרת סגירה',str(section))
                            section={'account':account,'period':period,'opening':opening,'debitActual':0,'creditActual':0,'source':filename,'page':p}
                        elif section['opening']!=opening: issue(p,'יתרת פתיחה שונה בעמוד המשך',text)
                    else: issue(p,'יתרת פתיחה לא מזוהה',text)
                    continue
                if 'סה"כ שוטף' in text and section:
                    section['debit']=first_money(cell(sp,150,225)); section['credit']=money(cell(sp,0,150))
                    if section['debit'] is None or section['credit'] is None: issue(p,'סיכום חובה/זכות לא מזוהה',text)
                    else:
                        check(p,period+' '+account+' — חובה',section['debit'],section['debitActual'])
                        check(p,period+' '+account+' — זכות',section['credit'],section['creditActual'])
                    continue
                if any(s[3]=='ריבית' for s in sp) and section:
                    amt=money(cell(sp,0,150)); section['interest']=amt
                    if amt is not None and amt!=0:
                        yy,mm=map(int,period.split('-')); dt=date(yy,mm,calendar.monthrange(yy,mm)[1]).isoformat()
                        add(p,dt,'ריבית-'+period,'ריבית',amt,account,period)
                    continue
                if 'יתרת סגירה' in text and section:
                    closing=money(cell(sp,0,150)); section['closing']=closing
                    if closing is not None:
                        check(p,period+' '+account+' — יתרת סגירה',closing,section['opening']+section['creditActual']-section['debitActual']+(section.get('interest') or 0))
                    result['balances'].append(section); section=None; continue
                ref=cell(sp,515,580); dt=cell(sp,465,514)
                if re.fullmatch(r'\d{7,12}',ref) and DATE.fullmatch(dt):
                    desc=cell(sp,270,465); debit=money(cell(sp,150,225)); credit=money(cell(sp,0,150)); qty=money(cell(sp,225,270))
                    if not section or not desc or (debit is None and credit is None): issue(p,'רשומת תקציב חסרה',text); continue
                    try:
                        for amt in ([ -debit ] if debit is not None else [])+([credit] if credit is not None else []):
                            add(p,iso(dt),ref,desc,amt,account,period,quantity=qty/100 if qty is not None else None)
                        section['debitActual']+=debit or 0; section['creditActual']+=credit or 0
                    except ValueError: issue(p,'תאריך לא תקין',text)
                elif DATE.search(text) and re.search(r'\b\d{9}\b',text) and 'דו"ח' not in text: issue(p,'שורת מסמך לא מזוהה',text)
        if section: issue(len(doc),'מקטע תקציב שלא נסגר',str(section))
    else:
        current=None; total_printed=None; pending=[]
        def close_receipt(p,total):
            nonlocal current,pending
            if not current or not pending: issue(p,'סיכום קנייה ללא פריטים',str(total)); current=None; pending=[]; return
            actual=-sum(t['amount'] for t in pending)
            check(p, 'תעודה '+current['ref'],total,actual)
            result['receipts'].append(dict(current,expected=total,actual=actual,items=len(pending),source=filename))
            current=None;pending=[]
        for p,page in enumerate(doc,1):
            for y,sp,text in rows(page):
                if typ=='retail':
                    if 'תעודה' in text and 'תאריך' in text and DATE.search(text):
                        if current and pending: issue(p,'קנייה קודמת ללא סיכום',current['ref'])
                        dt=DATE.search(text)[0]; ref=cell(sp,470,536); buyer=cell(sp,210,316)
                        if not re.fullmatch(r'\d{5,12}',ref): issue(p,'מספר תעודה לא מזוהה',text);current=None;pending=[];continue
                        current={'ref':ref,'date':iso(dt),'buyer':buyer,'merchant':merchant,'page':p,'id':stable(merchant,iso(dt),ref)};pending=[];continue
                    if 'סה"כ קנייה' in text:
                        close_receipt(p,first_money(cell(sp,0,112))); continue
                    if 'סה"כ לחבר' in text or ('סה"כ' in text and 'קנייה' not in text):
                        val=first_money(cell(sp,0,112))
                        if val is not None: total_printed=val
                        continue
                    amount=money(cell(sp,0,112)); line=cell(sp,465,515)
                    if amount is not None and re.fullmatch(r'\d+',line):
                        qty=first_money(cell(sp,150 if merchant=='כלבו' else 138,210 if merchant=='כלבו' else 190)); desc=cell(sp,320,463);cat=cell(sp,210 if merchant=='כלבו' else 190,320); unit='יח' if any('יח' in z[3] and z[1]<180 and z[2]<220 for z in sp) else ''
                        if not current or qty is None or not desc: issue(p,'פריט קנייה חסר',text);continue
                        pending.append(add(p,current['date'],current['ref'],desc,-amount,quantity=qty/100,category=cat,buyer=current['buyer'],line=line,receipt=current['id'],unit=unit));continue
                    if current and (amount is not None or re.fullmatch(r'\d+',line)): issue(p,'שורת פריט לא מזוהה',text)
                else:
                    dt=cell(sp,438,482); ref=cell(sp,482,535); amount=money(cell(sp,0,106))
                    if DATE.fullmatch(dt) and re.fullmatch(r'\d{6,12}',ref):
                        dt=iso(dt); buyer=cell(sp,535,595); qty=money(cell(sp,106,156)); price=money(cell(sp,156,211)); desc=cell(sp,211,350)
                        if current and (current['ref']!=ref or current['date']!=dt): issue(p,'קנייה ללא סיכום',current['ref']);current=None;pending=[]
                        if not current: current={'ref':ref,'date':dt,'buyer':buyer,'merchant':merchant,'page':p,'id':stable(merchant,dt,ref)}
                        if amount is None or qty is None or price is None or not desc: issue(p,'פריט קנייה חסר',text);continue
                        pending.append(add(p,dt,ref,desc,-amount,quantity=qty/100,price=price,category='ארוחות' if merchant=='חדר אוכל' else 'פאב',buyer=buyer,receipt=current['id']));continue
                    if 'סה"כ' in text:
                        val=first_money(cell(sp,0,106))
                        if val is not None: total_printed=val
                        continue
                    if amount is not None and not cell(sp,106,535): close_receipt(p,amount);continue
                    if amount is not None and DATE.search(text): issue(p,'שורת קנייה לא מזוהה',text)
        if current and pending: issue(len(doc),'קנייה אחרונה ללא סיכום',current['ref'])
        if total_printed is not None: check(len(doc),'סך הדוח',total_printed,-sum(t['amount'] for t in tx))
        else: issue(len(doc),'לא נמצאה שורת סך הדוח')
    doc.close()
    if not tx and not result['balances']: raise ValueError('לא חולצו רשומות תקינות מהדוח.')
    result['range']=[min((t['date'] for t in tx),default=''),max((t['date'] for t in tx),default='')]
    return result
