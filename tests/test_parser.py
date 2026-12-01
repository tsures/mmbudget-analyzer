import os, unittest, pathlib, sys, json, tempfile, threading, urllib.request, urllib.error
from http.server import ThreadingHTTPServer
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]))
from parser import parse_pdf
import server

class ReportTests(unittest.TestCase):
    def setUp(self):
        self.folder=pathlib.Path(os.environ.get('FINANCE_TEST_PDFS','../'))
        if not (self.folder/'1_BudgetReport.pdf').exists(): self.skipTest('Set FINANCE_TEST_PDFS to the folder with the original five supplied PDFs.')
    def test_sources(self):
        cases={'1_BudgetReport.pdf':(463,24,0,72,0),'27_BudgetReport.pdf':(29,0,18,19,0),'4_BudgetReport.pdf':(362,0,121,122,2),'5_BudgetReport.pdf':(1745,0,193,194,0),'6_BudgetReport (1).pdf':(240,0,27,28,0)}
        for name,expected in cases.items():
            with self.subTest(name=name):
                r=parse_pdf((self.folder/name).read_bytes(),name)
                self.assertEqual((len(r['transactions']),len(r['balances']),len(r['receipts']),len(r['checks']),len(r['issues'])),expected)
                if r['type']!='ledger':
                    grand=r['checks'][-1];self.assertEqual(grand['actual'],-sum(t['amount'] for t in r['transactions']))
    def test_local_api(self):
        old=server.DB
        with tempfile.TemporaryDirectory() as tmp:
            server.DB=pathlib.Path(tmp)/'test.sqlite3';server.init()
            http=ThreadingHTTPServer(('127.0.0.1',0),server.Handler);threading.Thread(target=http.serve_forever,daemon=True).start()
            base='http://127.0.0.1:'+str(http.server_port)
            def get(path,method='GET',data=None,headers=None):
                r=urllib.request.Request(base+path,method=method,data=data,headers=headers or {})
                with urllib.request.urlopen(r,timeout=20) as res:return json.load(res)
            try:
                report=get('/api/reports')['reports'][0];self.assertEqual(len(get('/api/reports')['reports']),5)
                headers={'X-Finance-Local':'1','X-Filename':'test.pdf','Content-Type':'application/pdf'}
                content=(self.folder/'1_BudgetReport.pdf').read_bytes();self.assertTrue(get('/api/import','POST',content,headers)['duplicate'])
                self.assertTrue(get('/api/reports/'+report['id'],'DELETE',headers=headers)['ok'])
                self.assertFalse(get('/api/import','POST',content,headers)['duplicate']);self.assertEqual(len(get('/api/reports')['reports']),5)
                with self.assertRaises(urllib.error.HTTPError) as e:get('/api/import','POST',b'not a pdf',headers)
                self.assertEqual(e.exception.code,400)
                with self.assertRaises(urllib.error.HTTPError) as e:get('/api/import','POST',content,{'X-Filename':'test.pdf'})
                self.assertEqual(e.exception.code,403)
            finally:
                http.shutdown();http.server_close();server.DB=old

if __name__=='__main__':unittest.main()
