// Dependency injection makes file acceptance and persistence testable without
// the browser-specific PDF.js runtime. Parser and financial engine are v4.
export function createImporter({readPdf, parsePages, store}) {
  return async function importFile(file, progress = () => {}) {
    if (!file.name.toLowerCase().endsWith('.pdf')) return {status:'unsupported', message:'סוג קובץ לא נתמך — נדרש PDF.'};
    let report;
    try {
      const {id,pages} = await readPdf(file,progress);
      report = await parsePages(pages,file.name,id);
    } catch(error) {
      const message = error?.message || String(error);
      // Only an explicit unrecognized template is an expected rejection.
      // Empty, corrupt, too large or encrypted documents stay visible for review.
      if (message === 'מבנה הדוח אינו נתמך.') return {status:'unsupported',message:'הקובץ אינו דוח פיננסי נתמך.'};
      return {status:'rejected',message};
    }
    try {
      const inserted = await store.addReport(report);
      return inserted ? {status:'imported',report} : {status:'duplicate'};
    } catch(error) {return {status:'storage-error',message:error?.message || String(error)};}
  };
}
