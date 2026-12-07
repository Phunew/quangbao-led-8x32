@echo off
chcp 65001 >nul
setlocal

echo ========================================================================
echo   HE THONG HIEN THI MA TRAN DEN QUANG BAO 8x32 (BAN TOI GIAN)
echo ========================================================================

if not exist "D:\tmp" mkdir "D:\tmp"
if not exist "D:\npm-cache" mkdir "D:\npm-cache"
set "TEMP=D:\tmp"
set "TMP=D:\tmp"
set "npm_config_cache=D:\npm-cache"

set "ROOT_DIR=%~dp0"
if "%ROOT_DIR:~-1%"=="\" set "ROOT_DIR=%ROOT_DIR:~0,-1%"

where node >nul 2>nul
if errorlevel 1 (
    echo [LOI] Khong tim thay Node.js!
    pause
    exit /b 1
)

if not exist "%ROOT_DIR%\node_modules" (
    echo [INFO] Dang cai dat thu vien (cache tren o D)...
    pushd "%ROOT_DIR%"
    call npm install --cache "D:\npm-cache"
    if errorlevel 1 (
        echo [LOI] Cai dat that bai!
        popd
        pause
        exit /b 1
    )
    popd
)

echo [INFO] Khoi dong server tai http://localhost:3000 ...
start "QuangBao LED 8x32 (Port 3000)" cmd /k "chcp 65001 >nul && set TEMP=D:\tmp && set TMP=D:\tmp && set npm_config_cache=D:\npm-cache && cd /d ""%ROOT_DIR%"" && npm start"

timeout /t 2 /nobreak >nul
start "" "http://localhost:3000"
echo [OK] Da mo trinh duyet tai http://localhost:3000
pause
