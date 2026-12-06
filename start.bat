@echo off
chcp 65001 >nul
setlocal enabledelayedexpansion

echo ========================================================================
echo   HE THONG HIEN THI MA TRAN DEN QUANG BAO 8x32 - KHOI DONG NHANH
echo ========================================================================

REM --- 1. Chuyen toan bo thu muc tam va cache npm sang o D ---
if not exist "D:\tmp" mkdir "D:\tmp"
if not exist "D:\npm-cache" mkdir "D:\npm-cache"
set "TEMP=D:\tmp"
set "TMP=D:\tmp"
set "npm_config_cache=D:\npm-cache"

set "ROOT_DIR=%~dp0"
if "%ROOT_DIR:~-1%"=="\" set "ROOT_DIR=%ROOT_DIR:~0,-1%"
set "BACKEND_DIR=%ROOT_DIR%\backend"
set "FRONTEND_DIR=%ROOT_DIR%\frontend"

echo [INFO] Thu muc du an : "%ROOT_DIR%"
echo [INFO] TEMP / TMP    : "%TEMP%"
echo [INFO] npm cache     : "%npm_config_cache%"

REM --- 2. Kiem tra Node.js ---
where node >nul 2>nul
if errorlevel 1 (
    echo [LOI] Khong tim thay Node.js! Vui long cai dat Node.js truoc khi chay.
    pause
    exit /b 1
)

REM --- 3. Tao file .env neu chua co ---
if not exist "%BACKEND_DIR%\.env" (
    if exist "%BACKEND_DIR%\.env.example" (
        copy "%BACKEND_DIR%\.env.example" "%BACKEND_DIR%\.env" >nul
        echo [INFO] Da tao file backend\.env tu .env.example
    )
)

REM --- 4. Cai dat dependency neu chua co node_modules ---
if not exist "%BACKEND_DIR%\node_modules" (
    echo [INFO] Dang cai dat thu vien cho Backend...
    pushd "%BACKEND_DIR%"
    call npm install --cache "D:\npm-cache"
    if errorlevel 1 (
        echo [LOI] Cai dat Backend that bai!
        popd
        pause
        exit /b 1
    )
    popd
)

if not exist "%FRONTEND_DIR%\node_modules" (
    echo [INFO] Dang cai dat thu vien cho Frontend...
    pushd "%FRONTEND_DIR%"
    call npm install --cache "D:\npm-cache"
    if errorlevel 1 (
        echo [LOI] Cai dat Frontend that bai!
        popd
        pause
        exit /b 1
    )
    popd
)

REM --- 5. Khoi chay Backend va Frontend o 2 cua so rieng ---
echo [INFO] Dang khoi dong Backend (port 3001)...
start "QuangBao LED - Backend (Port 3001)" cmd /k "chcp 65001 >nul && set TEMP=D:\tmp && set TMP=D:\tmp && set npm_config_cache=D:\npm-cache && cd /d ""%BACKEND_DIR%"" && npm start"

timeout /t 2 /nobreak >nul

echo [INFO] Dang khoi dong Frontend (port 5173)...
start "QuangBao LED - Frontend (Port 5173)" cmd /k "chcp 65001 >nul && set TEMP=D:\tmp && set TMP=D:\tmp && set npm_config_cache=D:\npm-cache && cd /d ""%FRONTEND_DIR%"" && npm run dev"

echo [INFO] Cho may chu san sang va tu dong mo trinh duyet...
timeout /t 4 /nobreak >nul
start "" "http://localhost:5173"

echo.
echo [OK] He thong da duoc khoi dong!
echo   - Giao dien Web : http://localhost:5173
echo   - API Backend   : http://localhost:3001/api/health
echo   - Gia lap mach  : cd /d "%BACKEND_DIR%" ^&^& npm run simulate
echo.
pause
