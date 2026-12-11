@echo off
rem Remove o envio automatico deste computador.
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "Unregister-ScheduledTask -TaskName 'Vendas SAM - enviar Excel' -Confirm:$false -ErrorAction SilentlyContinue; Remove-Item -Recurse -Force '%LOCALAPPDATA%\VendasSAM' -ErrorAction SilentlyContinue; Write-Host 'Envio automatico removido.'"
pause
