# Personal Finance Intelligence

**A Hebrew-first, local-first platform for personal financial analytics and budget management.**

![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![Python](https://img.shields.io/badge/Python-3.10%2B-3776AB?logo=python&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-Local%20storage-003B57?logo=sqlite)
![Vite](https://img.shields.io/badge/Vite-7-646CFF?logo=vite&logoColor=white)
![Privacy](https://img.shields.io/badge/Privacy-Local%20processing-16876A)

Personal Finance Intelligence (תובנה) transforms raw financial PDF reports into interactive dashboards, meaningful spending insights, and practical budget tracking. It combines business-intelligence-style analytics with a responsive personal banking interface, without sending financial records to an external service.

The application is designed for Israeli households, with a fully Hebrew, right-to-left interface, Israeli shekel (₪) formatting, and local date conventions.

## Features

| Module | Capabilities |
| --- | --- |
| Executive dashboard | Income, expenses, reported balances, monthly trends, spending averages, and transaction-level drill-downs |
| Advanced analytics | Interactive charts, spending distribution, month-over-month comparisons, heatmaps, Pareto analysis, cash flow, and historical forecasts |
| Financial intelligence | Explainable, rule-based insights, spending anomalies, recurring payment patterns, and expense concentration |
| Transaction explorer | Search, filters, sorting, pagination, source traceability, and CSV export |
| Budget management | Monthly category budgets and spending utilization tracking |
| Intelligent PDF import | Multiple files, drag-and-drop, report detection, column-aware extraction, normalization, and validation |
| Data quality | Duplicate detection, overlapping report handling, reconciliation against printed totals, and explicit processing issues |

## Supported report formats

The import engine supports the supplied One ERP / Crystal Reports budget and purchase report layouts:

- Personal budget and private savings statements (תקציב אישי וחיסכון פרטי).
- General store purchase reports (כלבו).
- Grocery purchase reports (מרכולית).
- Dining-room purchase reports (חדר אוכל).
- Pub purchase reports (פאב).

The parser detects supported layouts from their contents rather than relying on filenames. It preserves report provenance, document references, dates, amounts, and item-level information where available. Text-based PDFs are supported; scanned PDFs, arbitrary bank statements, CSV and Excel imports require additional adapters.

## Financial data integrity

Accurate accounting is central to the application:

- Ledger entries and itemized purchase records are maintained as separate analytical layers to prevent double-counting aggregated charges and their underlying purchases.
- Monetary calculations use integer agorot to avoid floating-point rounding errors in stored amounts.
- Opening and closing balances are treated as account snapshots, not income or expenses.
- Internal transfers, refunds, savings movements, and cash withdrawals are distinguished from ordinary spending where the source data permits.
- Exact file duplicates are detected using SHA-256. Conflicting overlapping account periods or receipts are flagged for review.
- Legitimate repeated line items within a receipt are preserved.
- Extracted records are checked against the source report totals; discrepancies are reported rather than silently adjusted.
- Missing data is not fabricated. Forecasts and recurring-payment estimates are identified as analytical estimates, not confirmed future obligations.

## Technology stack

| Layer | Technology |
| --- | --- |
| Frontend | React 19, JavaScript, Vite 7, CSS, SVG charts |
| Backend | Python HTTP server and local JSON API |
| PDF extraction | PyMuPDF |
| Database | SQLite |
| Budget preferences | Browser localStorage |
| Startup | PowerShell |
| Testing | Node.js test runner and Python unittest |

## Architecture

```mermaid
flowchart TD
    A[Financial PDF reports] --> B[PDF import and validation]
    B --> C[Normalized report data]
    C --> D[(Local SQLite database)]
    D --> E[Local HTTP API]
    E --> F[Financial analytics engine]
    F --> G[React dashboard]
    G --> H[Transaction explorer and insights]
    G --> I[Budget management]
```

## Getting started

### Prerequisites

- Windows and PowerShell (for the startup script)
- Python 3.10 or later; Python 3.12 is a recommended baseline
- Node.js 22.12 or later, and npm
- Internet access for initial dependency installation

### Run locally on Windows

Clone the repository or download its source code, open PowerShell in the project directory, and run:

```powershell
.\Start.ps1
```

The script creates a Python virtual environment, installs dependencies, builds the React frontend, and starts the local application server.

Open **<http://127.0.0.1:8765>** if the browser does not open automatically. Press `Ctrl+C` in the terminal to stop the server.

### Manual setup

If PowerShell script execution is restricted, run the equivalent commands directly:

```powershell
py -3 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
npm.cmd install
npm.cmd run build
.\.venv\Scripts\python.exe server.py
```

### Development mode

After installing the dependencies, start the backend in one terminal:

```powershell
.\.venv\Scripts\python.exe server.py --no-browser
```

In a second terminal, start the Vite development server:

```powershell
npm.cmd run dev
```

Open the URL printed by Vite. API calls are proxied to the Python server on port 8765.

## Usage

1. Open the application and navigate to **דוחות ובקרת נתונים**.
2. Upload one or more supported PDF reports, or drag them into the import area.
3. Review the import results, duplicates, and reconciliation issues.
4. Use the dashboard and global filters to explore the imported records.
5. Click metrics or chart elements to inspect the underlying transactions.
6. Define monthly category targets in the budget management screen.

## Project structure

```text
personal-finance-intelligence/
├── data/                  # Private local data (excluded from Git)
├── public/                # Local preview assets
├── src/
│   ├── app.js             # React application and interactive screens
│   ├── engine.js          # Financial analytics and consolidation
│   ├── main.js            # React entry point
│   ├── offline.js         # Local preview entry point
│   └── styles.css         # RTL layout and responsive design
├── tests/
│   ├── engine.test.mjs    # Financial engine tests
│   └── test_parser.py     # PDF extraction and local API tests
├── parser.py              # PDF parsing, normalization and validation
├── server.py              # Local HTTP API and SQLite persistence
├── Start.ps1              # Windows startup script
├── requirements.txt       # Python dependencies
├── package.json           # JavaScript dependencies and scripts
├── vite.config.js         # Frontend development and build configuration
├── index.html
└── README.md
```

## Testing

Run the JavaScript financial engine tests:

```powershell
npm.cmd test
```

Run the PDF parser and API integration tests:

```powershell
$env:FINANCE_TEST_PDFS = 'C:\Path\To\Private\PDFs'
.\.venv\Scripts\python.exe -m unittest discover -s tests -p 'test_*.py'
```

The Python integration tests currently depend on the original private PDF fixtures, and the API test also expects the original private seed file. They are not a standalone public test suite. Keep these files outside version control.

## Privacy and security

Financial information is processed locally. The Python server binds to `127.0.0.1`, and imported reports are persisted in `data/finance.sqlite3`. Category budget preferences are stored in the browser. No external AI service or cloud account is required.

**Never commit personal financial data to Git.** The original distribution contains real financial information in `data/initial-reports.json`. Remove that file from any public distribution and verify that it has not been committed. The application supports an empty database on first launch, so public installations can import their own reports.

At minimum, keep the following paths excluded in `.gitignore`:

```gitignore
data/
*.pdf
.venv/
node_modules/
dist/
__pycache__/
*.pyc
```

If sensitive files were previously committed, ignoring them does not remove them from Git history. Do not publish the repository until its history has been checked. Avoid publishing screenshots containing real financial or household information.

This application is intended for single-user, local operation. The database is not encrypted by the application, and the server is not intended for public network exposure or multi-user hosting without additional security controls.

## Current limitations

- Credit-card settlement entries can be analyzed as aggregate charges, but merchant-level card transactions and installment schedules require source reports containing those details.
- Incomplete reporting periods restrict some comparisons and forecasts.
- Automated classifications and statistical insights are aids to financial review, not professional accounting or financial advice.
- The supplied distribution was tested with its local preview runtime and original report fixtures; the modern npm build must be verified after dependency installation. The bundled React 16 preview is not the recommended production frontend.

---

**Personal Finance Intelligence — Understand your spending. Make informed decisions.**
