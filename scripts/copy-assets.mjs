import { cpSync, existsSync, mkdirSync } from 'node:fs';
for (const folder of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
  const source = `node_modules/pdfjs-dist/${folder}`;
  if (existsSync(source)) {
    mkdirSync('public/pdfjs', {recursive: true});
    cpSync(source, `public/pdfjs/${folder}`, {recursive: true});
  }
}
