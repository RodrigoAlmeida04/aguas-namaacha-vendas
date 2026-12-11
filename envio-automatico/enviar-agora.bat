@echo off
rem Corre o envio agora (para testar) e mostra o resultado.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%LOCALAPPDATA%\VendasSAM\enviar-excel.ps1"
echo.
pause
