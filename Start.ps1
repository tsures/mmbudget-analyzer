$ErrorActionPreference = 'Stop'
Push-Location -LiteralPath $PSScriptRoot
try {
    if (-not (Get-Command node.exe -ErrorAction SilentlyContinue)) {
        throw 'Node.js 22.13+ is required.'
    }
    if (-not (Get-Command npm.cmd -ErrorAction SilentlyContinue)) {
        throw 'npm.cmd was not found.'
    }
    $env:NO_COLOR = '1'
    $env:FORCE_COLOR = '0'
    # cmd.exe merges native stderr into stdout before PowerShell receives it.
    # Keep actual exit codes and error text visible (including in PowerShell ISE).
    $ErrorActionPreference = 'Continue'
    if (-not (Test-Path -LiteralPath 'node_modules/vite/bin/vite.js')) {
        Write-Host 'Installing frontend dependencies...' -ForegroundColor Cyan
        & $env:ComSpec /d /c 'npm.cmd --loglevel=error --color=false install 2>&1'
        if ($LASTEXITCODE -ne 0) { throw "npm install failed: $LASTEXITCODE" }
    }
    Write-Host 'Starting http://127.0.0.1:5173' -ForegroundColor Green
    Write-Host 'Press Ctrl+C to stop the development server.'
    & $env:ComSpec /d /c 'node.exe "node_modules\vite\bin\vite.js" --host 127.0.0.1 --port 5173 --strictPort --open 2>&1'
    if ($LASTEXITCODE -ne 0) { throw "Vite exited with code $LASTEXITCODE" }
}
finally {
    Pop-Location
}
