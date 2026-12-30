@echo off
setlocal
cd /d "%~dp0\.."

REM --- Edit these values to test different patient inputs ---
set "BASE_URL=http://localhost:3005"
set "PATIENT_NAME=Ravi Kumar"
set "MOBILE_NUMBER=9876543210"
REM ----------------------------------------------------------

if not "%API_BASE_URL%"=="" set "BASE_URL=%API_BASE_URL%"
set "ENDPOINT=%BASE_URL%/api/v1/patients/create"
set "OUT_FILE=%TEMP%\patients-create-response.json"
set "LAST_ID_FILE=%TEMP%\patients-last-id.txt"

echo POST %ENDPOINT%
echo Payload: {"patientName":"%PATIENT_NAME%","mobileNumber":"%MOBILE_NUMBER%"}
echo.

set "HTTP_STATUS="
for /f "delims=" %%S in ('curl --silent --show-error -X POST "%ENDPOINT%" -H "Content-Type: application/json" -d "{\"patientName\":\"%PATIENT_NAME%\",\"mobileNumber\":\"%MOBILE_NUMBER%\"}" -o "%OUT_FILE%" -w "%%{http_code}"') do set "HTTP_STATUS=%%S"

echo HTTP status: %HTTP_STATUS%
echo Response:
if exist "%OUT_FILE%" type "%OUT_FILE%"
echo.

if not "%HTTP_STATUS%"=="201" (
  echo ERROR: Expected HTTP 201, got "%HTTP_STATUS%".
  if not "%NO_PAUSE%"=="1" pause
  exit /b 1
)

for /f "delims=" %%I in ('node -e "const fs=require('fs'); const d=JSON.parse(fs.readFileSync(process.argv[1],'utf8')); if(d.id!==undefined) console.log(d.id);" "%OUT_FILE%"') do (
  > "%LAST_ID_FILE%" echo %%I
  echo Saved created ID to %LAST_ID_FILE%: %%I
)

echo.
echo CREATE passed (201).
if not "%NO_PAUSE%"=="1" pause
