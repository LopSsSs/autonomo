@echo off
cd /d "%~dp0"
if not exist .next (echo Compilando por primera vez... & call npm run build)
start "" http://localhost:3000
call npm run start
