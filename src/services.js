import {createStore} from './store.js';
import {createUnitReprocessor} from './report-unit-upgrade.js';
import {createImporter} from './import-service.js';
import {parsePages} from './parser.ts';
import {readPdf} from './pdf.ts';
import {makeBackup,readBackup} from './backup.js';
const store = createStore();
export const services = {store,importFile:createImporter({readPdf,parsePages,store}),reprocessFiles:createUnitReprocessor({readPdf,parsePages,store}),makeBackup,readBackup};
