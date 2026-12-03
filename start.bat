@echo off
rem ---- Surf Ventura ordering app: start script ----
cd /d "%~dp0"

rem Bartender PIN (change this!)
set BAR_PIN=1234

rem HTTPS certificate files (PEM). Remove these 3 lines to run plain http.
set TLS_CERT=C:\certs\fullchain.pem
set TLS_KEY=C:\certs\privkey.pem
set PUBLIC_HOST=bar.yourdomain.com

rem Luma sync (optional): remove "rem " and paste your NEW key. Never share it in chat.
rem set LUMA_API_KEY=paste_key_here

rem Optional: set CURRENCY=EUR   set PORT=3000
C:\node\node.exe server.js

echo.
echo The server stopped. Read any message above.
pause
