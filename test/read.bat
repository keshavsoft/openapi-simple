@echo off
setlocal
cd /d "%~dp0\.."

REM --- Edit these values to test reading all or one patient ---
set "BASE_URL=http://localhost:3005"
set "RECORD_ID="
REM Leave RECORD_ID blank to read all patients, or set it / pass as first argument.
REM ------------------------------------------------------------

if not "%API_BASE_URL%"=="" set "BASE_URL=%API_BASE_URL%"
if not "%~1"=="" set "RECORD_ID=%~1"

set "ENDPOINT=%BASE_URL%/api/v1/patients/show"
if not "%RECORD_ID%"=="" set "ENDPOINT=%ENDPOINT%?id=%RECORD_ID%"
set "OUT_FILE=%TEMP%\patients-read-response.json"

echo GET %ENDPOINT%
echo.

set "HTTP_STATUS="
for /f "delims=" %%S in ('curl --silent --show-error "%ENDPOINT%" -o "%OUT_FILE%" -w "%%{http_code}"') do set "HTTP_STATUS=%%S"

echo HTTP status: %HTTP_STATUS%
echo Response:
if exist "%OUT_FILE%" type "%OUT_FILE%"
echo.

if not "%HTTP_STATUS%"=="200" (
  echo ERROR: Expected HTTP 200, got "%HTTP_STATUS%".
  if not "%NO_PAUSE%"=="1" pause
  exit /b 1
)

echo.
echo READ passed (200).
if not "%NO_PAUSE%"=="1" pause
