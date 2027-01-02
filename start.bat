@echo off
setlocal
set "ROOT=%~dp0"

where py >nul 2>nul
if errorlevel 1 (
    echo Python Launcher ^(py^) is not installed or not available in PATH.
    echo Install Python 3.13 and try again.
    pause
    exit /b 1
)

if not exist "%ROOT%backend\.venv\Scripts\python.exe" (
    echo Creating Python virtual environment...
    py -3.13 -m venv "%ROOT%backend\.venv"
    if errorlevel 1 goto :failed
)

if not exist "%ROOT%backend\.venv\Scripts\uvicorn.exe" (
    echo Installing backend dependencies...
    "%ROOT%backend\.venv\Scripts\python.exe" -m pip install -r "%ROOT%backend\requirements.txt"
    if errorlevel 1 goto :failed
)

where npm >nul 2>nul
if errorlevel 1 (
    echo npm is not installed or not available in PATH.
    echo Install Node.js LTS and try again.
    pause
    exit /b 1
)

if not exist "%ROOT%frontend\node_modules\vite\bin\vite.js" (
    echo Installing frontend dependencies...
    pushd "%ROOT%frontend"
    call npm install
    if errorlevel 1 (
        popd
        goto :failed
    )
    popd
)

powershell -NoProfile -Command "try { $r = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:8001/openapi.json' -TimeoutSec 2; if ($r.Content.Contains('Sablin Finance API')) { exit 0 } } catch {}; exit 1"
if errorlevel 1 (
    powershell -NoProfile -Command "$deadline = (Get-Date).AddSeconds(3); do { try { $r = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:8001/openapi.json' -TimeoutSec 2; if ($r.Content.Contains('Sablin Finance API')) { exit 0 } } catch {}; Start-Sleep -Milliseconds 500 } while ((Get-Date) -lt $deadline); exit 1"
)
if errorlevel 1 (
    start "Sablin's Finance - Backend" /D "%ROOT%backend" cmd /k ".venv\Scripts\python.exe -m uvicorn main:app --reload --host 127.0.0.1 --port 8001"
)

powershell -NoProfile -Command "$deadline = (Get-Date).AddSeconds(30); do { try { $r = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:8001/openapi.json' -TimeoutSec 2; if ($r.Content.Contains('Sablin Finance API')) { exit 0 } } catch {}; Start-Sleep -Milliseconds 500 } while ((Get-Date) -lt $deadline); exit 1"
if errorlevel 1 (
    echo Backend did not become ready on port 8001. Check the backend window.
    goto :failed
) else (
    echo Backend is ready on port 8001.
)

powershell -NoProfile -Command "try { $r = Invoke-WebRequest -UseBasicParsing -Uri 'http://localhost:5175/' -TimeoutSec 2; if ($r.Content.Contains('Sablin''s Finance')) { exit 0 } } catch {}; exit 1"
if errorlevel 1 (
    start "Sablin's Finance - Frontend" /D "%ROOT%frontend" cmd /k "npm run dev -- --open"
) else (
    echo Frontend already running on port 5175; opening the existing app.
    start "" "http://localhost:5175"
)
exit /b 0

:failed
echo Startup preparation failed. Check the error above.
pause
exit /b 1
