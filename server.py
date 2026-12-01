"""Loopback-only personal finance server. PDFs are parsed locally, never uploaded externally."""
import argparse, json, sqlite3, sys, mimetypes, hashlib, webbrowser, threading
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, unquote
from contextlib import contextmanager
from parser import parse_pdf

ROOT=Path(__file__).resolve().parent
DB=ROOT/'data'/'finance.sqlite3'
MAX_SIZE=25*1024*1024


@contextmanager
def connect():
    c=sqlite3.connect(DB,timeout=30)
    try:
        c.execute('PRAGMA journal_mode=WAL')
        with c: yield c
    finally: c.close()


def init():
    DB.parent.mkdir(parents=True,exist_ok=True)
    with connect() as c:
        c.execute('CREATE TABLE IF NOT EXISTS reports (id TEXT PRIMARY KEY, payload TEXT NOT NULL, created INTEGER NOT NULL)')
        c.execute('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)')
        if not c.execute("SELECT 1 FROM settings WHERE key='initialized'").fetchone():
            seed=ROOT/'data'/'initial-reports.json'
            if seed.exists():
                for i,r in enumerate(json.loads(seed.read_text(encoding='utf-8'))):
                    c.execute('INSERT OR IGNORE INTO reports VALUES (?,?,?)',(r['id'],json.dumps(r,ensure_ascii=False),i))
            c.execute("INSERT INTO settings VALUES ('initialized','true')")


class Handler(BaseHTTPRequestHandler):
    def send_json(self,code,obj):
        data=json.dumps(obj,ensure_ascii=False,separators=(',',':')).encode('utf-8')
        self.send_response(code);self.send_header('Content-Type','application/json; charset=utf-8');self.send_header('Content-Length',str(len(data)));self.send_header('Cache-Control','no-store');self.send_header('X-Content-Type-Options','nosniff');self.end_headers();self.wfile.write(data)
    def valid_host(self):
        return self.headers.get('Host','').split(':')[0] in ('localhost','127.0.0.1')
    def mutation(self):
        origin=self.headers.get('Origin'); host=self.headers.get('Host','')
        return self.valid_host() and self.headers.get('X-Finance-Local')=='1' and (not origin or origin=='http://'+host)
    def do_GET(self):
        if not self.valid_host(): return self.send_json(403,{'error':'גישה מקומית בלבד'})
        path=urlparse(self.path).path
        if path=='/api/reports':
            with connect() as c: reports=[json.loads(v[0]) for v in c.execute('SELECT payload FROM reports ORDER BY created,id')]
            return self.send_json(200,{'reports':reports})
        # Use modern Vite bundle when available. Offline fallback is for local preview only.
        base=ROOT/'dist' if (ROOT/'dist'/'index.html').exists() else ROOT/'public'
        if path.startswith('/src/') and base.name=='public': base=ROOT; rel=path.lstrip('/')
        else: rel=unquote(path).lstrip('/') or ('index.html' if base.name=='dist' else 'offline.html')
        f=(base/rel).resolve()
        if not f.is_relative_to(base.resolve()) or not f.is_file(): return self.send_json(404,{'error':'הקובץ לא נמצא'})
        if base==ROOT and (not f.is_relative_to(ROOT/'src') or f.suffix not in ('.js','.css')): return self.send_json(403,{'error':'גישה נדחתה'})
        data=f.read_bytes(); mime={'.js':'application/javascript','.css':'text/css','.html':'text/html'}.get(f.suffix,mimetypes.guess_type(f.name)[0] or 'application/octet-stream')
        self.send_response(200);self.send_header('Content-Type',mime+('; charset=utf-8' if mime.startswith('text/') or mime=='application/javascript' else ''));self.send_header('Content-Length',str(len(data)));self.send_header('Cache-Control','no-store');self.send_header('X-Content-Type-Options','nosniff');self.send_header('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");self.end_headers();self.wfile.write(data)
    def do_POST(self):
        if not self.mutation(): return self.send_json(403,{'error':'גישה נדחתה'})
        if self.path!='/api/import': return self.send_json(404,{'error':'נתיב לא קיים'})
        try:
            n=int(self.headers.get('Content-Length','0'))
            if n<5 or n>MAX_SIZE: return self.send_json(400,{'error':'גודל הקובץ אינו תקין (עד 25 מגה־בייט).'})
            data=self.rfile.read(n); name=Path(unquote(self.headers.get('X-Filename','report.pdf'))).name[:255]
            if b'%PDF-' not in data[:1024]: raise ValueError('נדרשת העלאה של קובץ PDF.')
            key=hashlib.sha256(data).hexdigest()
            with connect() as c:
                if c.execute('SELECT 1 FROM reports WHERE id=?',(key,)).fetchone(): return self.send_json(200,{'duplicate':True,'filename':name})
            r=parse_pdf(data,name)
            with connect() as c:
                c.execute('INSERT OR IGNORE INTO reports VALUES (?,?,COALESCE((SELECT MAX(created)+1 FROM reports),0))',(key,json.dumps(r,ensure_ascii=False)))
                inserted=c.total_changes
            return self.send_json(200,{'duplicate':not bool(inserted),'report':r})
        except (ValueError,RuntimeError) as e: return self.send_json(400,{'error':str(e)})
        except Exception:
            return self.send_json(400,{'error':'קריאת הדוח נכשלה. בדקו שהקובץ תקין וניתן לחילוץ טקסט.'})
    def do_DELETE(self):
        if not self.mutation(): return self.send_json(403,{'error':'גישה נדחתה'})
        key=self.path.removeprefix('/api/reports/')
        if self.path.startswith('/api/reports/') and len(key)==64 and all(c in '0123456789abcdef' for c in key):
            with connect() as c: c.execute('DELETE FROM reports WHERE id=?',(key,))
            return self.send_json(200,{'ok':True})
        return self.send_json(404,{'error':'דוח לא נמצא'})
    def log_message(self,fmt,*args):
        # Do not print PDF contents or filenames.
        super().log_message(fmt,*args)

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--port',type=int,default=8765);p.add_argument('--no-browser',action='store_true'); args=p.parse_args()
    init(); server=ThreadingHTTPServer(('127.0.0.1',args.port),Handler); url=f'http://127.0.0.1:{args.port}'
    print('Personal Finance Intelligence:',url,flush=True)
    if not args.no_browser: threading.Timer(.4,lambda:webbrowser.open(url)).start()
    try: server.serve_forever()
    except KeyboardInterrupt: pass
    finally: server.server_close()
