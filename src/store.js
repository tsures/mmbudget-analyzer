import {prepareUnitUpgrade,guardUnitOverlap} from './report-unit-upgrade.js';
// One origin, one native IndexedDB database. All reports remain unmodified.
// Writes resolve only on transaction completion (not on request success).
export const DB_NAME = 'personal-finance-intelligence';
export const DB_VERSION = 1;
const STORES = ['reports', 'budgets'];
function result(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
function completed(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = tx.onerror = () => reject(tx.error || new Error('Storage transaction failed'));
  });
}
export function createStore(factory = globalThis.indexedDB, name = DB_NAME) {
  let opening;
  const open = () => {
    if (!factory) return Promise.reject(new Error('IndexedDB אינו זמין בדפדפן זה.'));
    if (!opening) opening = new Promise((resolve, reject) => {
      const req = factory.open(name, DB_VERSION);
      let blocked = false;
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains('reports')) req.result.createObjectStore('reports', {keyPath:'id'});
        if (!req.result.objectStoreNames.contains('budgets')) req.result.createObjectStore('budgets', {keyPath:'key'});
      };
      req.onblocked = () => {blocked = true; reject(new Error('יש לסגור לשוניות אחרות של האפליקציה כדי לפתוח את מסד הנתונים.'));};
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const db = req.result;
        if (blocked) {db.close(); return;}
        db.onversionchange = () => {db.close(); opening = undefined;};
        db.onclose = () => {opening = undefined;};
        resolve(db);
      };
    }).catch(e => {opening = undefined; throw e;});
    return opening;
  };
  async function transact(names, mode, work) {
    const db = await open();
    const tx = db.transaction(names, mode);
    const done = completed(tx);
    // Attach rejection handler immediately, including when a request fails first.
    done.catch(() => {});
    try {const value = await work(tx); await done; return value;}
    catch(e) {try {tx.abort();} catch {} await done.catch(() => {}); throw e;}
  }
  return {
    async snapshot() {
      return transact(STORES, 'readonly', async tx => {
        const [reports, entries] = await Promise.all(STORES.map(n => result(tx.objectStore(n).getAll())));
        return {reports, budgets:Object.fromEntries(entries.map(({key,value}) => [key,value]))};
      });
    },
    async addReport(report) {
      // Read then add in ONE readwrite transaction, serialized across tabs.
      return transact(['reports'], 'readwrite', async tx => {
        const store = tx.objectStore('reports');
        if (await result(store.getKey(report.id)) !== undefined) return false;
        if(report.type==='retail'&&report.unitExtractionVersion===2)guardUnitOverlap(await result(store.getAll()),report);
        await result(store.add(report)); return true;
      });
    },
    async upgradeReportUnits(replacements) {
      return transact(['reports'], 'readwrite', async tx => {
        const reports=tx.objectStore('reports');
        const current=await result(reports.getAll());
        const {updates,changedRows}=prepareUnitUpgrade(current,replacements);
        await Promise.all(updates.map(r=>result(reports.put(r))));
        return {updated:updates.length,changedRows};
      });
    },
    async removeReport(id) {return transact(['reports'], 'readwrite', tx => result(tx.objectStore('reports').delete(id)));},
    async setBudget(key, value) {
      if (typeof key !== 'string' || !/^(ledger|detail):.+/.test(key) || (value !== null && (!Number.isSafeInteger(value) || value < 0 || value > 1000000000))) throw new Error('יעד תקציבי לא תקין.');
      return transact(['budgets'], 'readwrite', tx => result(value === null ? tx.objectStore('budgets').delete(key) : tx.objectStore('budgets').put({key,value})));
    },
    async replaceSnapshot(snapshot) {
      // Caller validates the complete snapshot before the atomic replacement.
      return transact(STORES, 'readwrite', async tx => {
        const reports = tx.objectStore('reports'), budgets = tx.objectStore('budgets');
        const ops = [result(reports.clear()), result(budgets.clear())];
        for (const report of snapshot.reports) ops.push(result(reports.add(report)));
        for (const [key,value] of Object.entries(snapshot.budgets)) ops.push(result(budgets.add({key,value})));
        await Promise.all(ops);
      });
    },
    async close() {if (opening) {const db = await opening; db.close(); opening = undefined;}}
  };
}
