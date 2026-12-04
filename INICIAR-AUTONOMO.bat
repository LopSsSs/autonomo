@echo off
cd /d "%~dp0"
rem Recompila solo si el codigo ha cambiado desde la ultima compilacion (commit distinto).
set "HEAD="
set "HECHO="
for /f %%i in ('git rev-parse HEAD 2^>nul') do set "HEAD=%%i"
if exist .next\.commit-compilado set /p HECHO=<.next\.commit-compilado
if not exist .next goto compilar
if not "%HEAD%"=="%HECHO%" goto compilar
goto arrancar
:compilar
echo Compilando la version nueva...
call npm run build || (echo Fallo la compilacion & pause & exit /b 1)
>.next\.commit-compilado echo %HEAD%
:arrancar
start "" http://localhost:3000
call npm run start
