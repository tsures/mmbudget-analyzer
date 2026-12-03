# Personal Finance Intelligence — Browser Edition (2.0 integration)

A Hebrew-first, RTL personal finance dashboard. This integration replaces the Python HTTP API and SQLite database with the verified v4 parser/financial engine and native IndexedDB. The original six-screen React interface and existing business rules are retained. No financial data, PDF fixtures, database files or reference datasets are distributed with this repository.

**Status: integration candidate, not production-approved.**

## Start locally (Windows)

Requirements: Node.js 22.13+ (Node 24 is supported by the development toolchain requirements), npm, and a modern browser. Internet access is needed for the first dependency installation. Extract this project into a separate folder. Stop the previous POC Vite process with Ctrl+C before using port 5173.

```powershell
.\Start.ps1
```

Or run the equivalent commands:

```powershell
npm.cmd install
npm.cmd test
npm.cmd run dev
```

Open <http://127.0.0.1:5173/>. The application starts empty: import the original PDF reports. Neither Python nor SQLite is needed. The development server serves static application assets and provides Vite hot reload; it does not process financial documents. The port is fixed deliberately because browser data is origin-specific.

## Architecture

```mermaid
flowchart TD
  A[User chooses PDF files] --> B[PDF.js local extraction + worker]
  B --> C[TypeScript v4 parser]
  C --> D[IndexedDB: parsed reports and budgets]
  D --> E[v4 consolidation and financial analytics]
  E --> F[Existing React dashboard]
  E --> G[Quarantine and reconciliation view]
  D <--> H[Versioned local JSON backup]
```

- `src/parser.ts` and `src/engine.js`: byte-identical copies of the v4 hardened engine.
- `src/pdf.ts`: v4 PDF.js adapter; version pinned to 5.7.284. Worker, CMaps, fonts, WASM and ICC assets, where provided by the dependency, are served locally. Limits: 25 MiB per file and 500 pages; OCR and rotated source templates are not supported.
- `src/import-service.js`: distinguishes expected rejection of an unsupported format/template, a duplicate file, a parsing failure and a storage failure. Each selected file is processed independently. A nonfinancial PDF with an unrecognized template is skipped; malformed, oversized and empty financial files remain explicit rejections.
- `src/store.js`: database `personal-finance-intelligence`, schema version 1, object stores `reports` (SHA-256 report ID) and `budgets` (category key). Transaction completion is awaited. Concurrent duplicate imports serialize through IndexedDB. Other tabs are notified through BroadcastChannel where available; focusing a tab refreshes its data.
- `src/backup.js`: versioned, schema-validated local backup and atomic replacement of the two object stores. A restore requires explicit confirmation. Backups contain parsed data, not the PDF file binaries. They are not encrypted or authenticated; accept only trusted local backups.
- `src/app.js`: original React class components with the API calls replaced by the local service and a quarantine/storage view added. All charts, KPIs, insights and budget comparisons consume v4 consolidated data, not quarantined rows. The underlying source data remains in storage and can be inspected in the reports view. No conflict is automatically resolved.

## Validation

```powershell
npm.cmd test
```

94 Node tests passed in the development environment: 85 unchanged v4 checks plus 9 import/backup integration tests. The TypeScript parser and reference comparator passed standalone strict type checking. The real-report replay also passed raw reference parity, with 4,277 original rows, 4,269 included rows, 8 quarantined rows and zero unexplained analytical differences. The strict comparison remains 817/864; all 47 differences have verified attribution. These numbers are a regression baseline, not a declaration of production readiness.

### Native browser storage tests

While Vite is running, open <http://127.0.0.1:5173/tests/storage.html> and click the run button. This suite uses synthetic data and a randomly named, temporary IndexedDB database, separate from all user data. It tests first open, unsupported import, duplicate import, persistence after reconnect, competing writes, backup, transaction rollback, restore and preservation of quarantine evidence. Save `finance-storage-tests.json` to share the synthetic results.

### Manual acceptance

1. Import the original financial PDFs and verify the report counts and reconciliation warnings. If importing the same six successful reports as v4, expect 4,277 extracted rows and 4,269 active rows, with eight quarantined rows.
2. Import the same file again, and then an unrelated PDF. Confirm that reports and totals do not change. An expected unsupported template is labeled as skipped, while a parsing failure remains an explicit rejection.
3. Navigate through all six screens, change filters and inspect an isolated receipt. Confirm that source evidence can be viewed but its rows do not enter the dashboard totals.
4. Set a budget, reload the page, and confirm both the data and the budget are retained. Open a second tab and repeat a same-file import.
5. Export a backup, remove a report, restore the backup and check totals. Importing an invalid backup must leave the current database intact.
6. Run `npm.cmd run build` and `npm.cmd run preview`. Production preview uses port 4173, a separate origin with its own data; reimport PDFs or use a trusted backup if needed.

Optional developer replay, using **private** files located outside the repository:

```powershell
npm.cmd run regression -- "C:\Private\pdf-parser-debug-PRIVATE.json" "C:\Private\initial-reports.json"
```

The unchanged v4 regression CLI retains strict reference/source approval checks and may exit 1 for known source discrepancies, extra reports, expected rejections or pending text/classification review. The application import service separately distinguishes unsupported inputs from failures. This does not weaken the strict financial audit.

## Static hosting and limitations

`npm.cmd run build` generates the static `dist/` folder using Vite's relative base path. No API proxy is configured. The actual Vite build and React 19/PDF.js integration runtime could not be executed in the development environment because npm DNS resolution failed and Chromium blocked navigation to local HTTP URLs. The native IndexedDB browser suite is supplied for validation on the target machine. No PWA/service worker, production deployment, browser security audit, independent-household validation or cross-browser certification has been completed.

The previous Python/SQLite application and any earlier POC are unchanged. Old databases and budgets are not automatically migrated. Reimport source PDFs to use the new parser. The older `initial-reports.json` is a regression reference, not an application backup. IndexedDB data is bound to the protocol, host, port and browser profile; changing origin or clearing site data can make it unavailable. GitHub Pages hosting and offline PWA support are separate validation steps before publishing. Only trusted site scripts should have access to the origin containing this data.

Do not commit real PDFs, backups, regression debug logs, reference data or databases. This repository does not assign a new project license.
