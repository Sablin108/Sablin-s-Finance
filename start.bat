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

start "Sablin's Finance - Backend" /D "%ROOT%backend" cmd /k ".venv\Scripts\python.exe -m uvicorn main:app --reload --host 127.0.0.1 --port 8000"
start "Sablin's Finance - Frontend" /D "%ROOT%frontend" cmd /k "npm run dev -- --open"
exit /b 0

:failed
echo Startup preparation failed. Check the error above.
pause
exit /b 1
