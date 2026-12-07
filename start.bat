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

REM --- 4. Cai dat dependency & build Frontend neu chua co ---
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

if not exist "%FRONTEND_DIR%\dist\index.html" (
    echo [INFO] Dang build giao dien Frontend...
    pushd "%FRONTEND_DIR%"
    call npm run build
    if errorlevel 1 (
        echo [LOI] Build Frontend that bai!
        popd
        pause
        exit /b 1
    )
    popd
)

REM --- 5. Khoi chay duy nhat 1 server Node.js (phuc vu ca Web UI + API + Socket.IO tai port 3000) ---
echo [INFO] Dang khoi dong Server (Web UI + API + MQTT) tai port 3000...
start "QuangBao LED 8x32 - Server (Port 3000)" cmd /k "chcp 65001 >nul && set TEMP=D:\tmp && set TMP=D:\tmp && set npm_config_cache=D:\npm-cache && cd /d ""%BACKEND_DIR%"" && npm start"

echo [INFO] Cho may chu san sang va tu dong mo trinh duyet...
timeout /t 3 /nobreak >nul
start "" "http://localhost:3000"

echo.
echo [OK] He thong da duoc khoi dong!
echo   - Giao dien Web : http://localhost:3000
echo   - API Health    : http://localhost:3000/api/health
echo   - Gia lap mach  : cd /d "%BACKEND_DIR%" ^&^& npm run simulate
echo.
pause
