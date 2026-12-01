param([switch]$Preview)

$ErrorActionPreference = 'Continue'
Set-Location -LiteralPath $PSScriptRoot -ErrorAction Stop

$venv = Join-Path $PSScriptRoot '.venv\Scripts\python.exe'

if (-not (Test-Path -LiteralPath $venv)) {
    if (Get-Command py -ErrorAction SilentlyContinue) {
        & py -3 -m venv .venv
    } else {
        & python -m venv .venv
    }

    if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $venv)) {
        throw 'Python virtual environment creation failed.'
    }
}

Write-Host 'Installing Python dependencies...' -ForegroundColor Cyan
& $venv -m pip --disable-pip-version-check install -r requirements.txt
if ($LASTEXITCODE -ne 0) {
    throw "Python dependencies installation failed. Exit code: $LASTEXITCODE"
}

if (-not $Preview) {
    if (-not (Get-Command npm.cmd -ErrorAction SilentlyContinue)) {
        throw 'Node.js 22.12+ is required. Install Node.js or use -Preview for local UI evaluation only.'
    }

    Write-Host 'Installing npm dependencies...' -ForegroundColor Cyan
    & npm.cmd install
    if ($LASTEXITCODE -ne 0) {
        throw "npm install failed. Exit code: $LASTEXITCODE"
    }

    Write-Host 'Building React application...' -ForegroundColor Cyan
    & npm.cmd run build
    if ($LASTEXITCODE -ne 0) {
        throw "React build failed. Exit code: $LASTEXITCODE"
    }
} else {
    Write-Warning 'Preview only: if no modern bundle exists, the legacy local React runtime will be used.'
}

Write-Host 'Starting Personal Finance Intelligence...' -ForegroundColor Green
& $venv server.py
if ($LASTEXITCODE -ne 0) {
    throw "Server failed. Exit code: $LASTEXITCODE"
}
