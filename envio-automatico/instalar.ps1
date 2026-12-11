# Instala o envio automático dos Excel de vendas neste computador.
# Corre com: instalar.bat (duplo clique). Não precisa de ser administrador.
$ErrorActionPreference = 'Stop'
$origem = $PSScriptRoot
$destino = Join-Path $env:LOCALAPPDATA 'VendasSAM'
$tarefa = 'Vendas SAM - enviar Excel'

Write-Host ''
Write-Host '=== Envio automático dos Excel de vendas para o site ===' -ForegroundColor Cyan
Write-Host ''

# Lê o config.txt que veio no pacote (tem o endereço do site e a chave).
$cfgOrigem = Join-Path $origem 'config.txt'
if (-not (Test-Path $cfgOrigem)) { throw 'Falta o ficheiro config.txt ao lado do instalar.bat.' }
$cfg = [ordered]@{}
foreach ($l in Get-Content $cfgOrigem -Encoding UTF8) { if ($l -match '^\s*([A-Z_]+)\s*=\s*(.*?)\s*$') { $cfg[$matches[1]] = $matches[2] } }
if (-not $cfg['CHAVE'] -or $cfg['CHAVE'] -like '*COLOCAR*') { throw 'O config.txt não tem a chave do site.' }

# Pasta onde o Primavera guarda os Excel.
$sugestao = $cfg['PASTA']
do {
  $resp = Read-Host ("Caminho da pasta dos Excel (ex.: \\SERVIDOR\Partilha\Vendas){0}" -f $(if ($sugestao) { " [Enter = $sugestao]" } else { '' }))
  if (-not $resp) { $resp = $sugestao }
  $resp = ($resp -replace '^"|"$', '').Trim()
  $ok = $resp -and (Test-Path -LiteralPath $resp -PathType Container)
  if (-not $ok) { Write-Host "Não consigo abrir '$resp'. Confirma o caminho e se este computador tem acesso à pasta." -ForegroundColor Yellow }
} until ($ok)
$cfg['PASTA'] = $resp
$n = @(Get-ChildItem -LiteralPath $resp -File | Where-Object { $_.Extension -match '^\.xlsx?$' }).Count
Write-Host "Pasta encontrada, com $n ficheiro(s) Excel." -ForegroundColor Green

# Copia os ficheiros para %LOCALAPPDATA%\VendasSAM e grava a configuração.
New-Item -ItemType Directory -Force -Path $destino | Out-Null
foreach ($f in 'enviar-excel.ps1', 'enviar-oculto.vbs') { Copy-Item -Force (Join-Path $origem $f) $destino }
Get-ChildItem $destino -File | Unblock-File -ErrorAction SilentlyContinue
$linhas = foreach ($k in $cfg.Keys) { "$k=$($cfg[$k])" }
Set-Content -Path (Join-Path $destino 'config.txt') -Value $linhas -Encoding UTF8

# Tarefa agendada: todos os dias, de hora a hora entre as 07:00 e as 22:00, e ao iniciar sessão.
$vbs = Join-Path $destino 'enviar-oculto.vbs'
$acao = New-ScheduledTaskAction -Execute 'wscript.exe' -Argument ('"{0}"' -f $vbs) -WorkingDirectory $destino
$diario = New-ScheduledTaskTrigger -Daily -At '07:00'
$diario.Repetition = (New-ScheduledTaskTrigger -Once -At '07:00' -RepetitionInterval (New-TimeSpan -Hours 1) -RepetitionDuration (New-TimeSpan -Hours 15)).Repetition
$sessao = New-ScheduledTaskTrigger -AtLogOn -User ([Security.Principal.WindowsIdentity]::GetCurrent().Name)
$definicoes = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 15) -MultipleInstances IgnoreNew
$quem = New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $tarefa -Action $acao -Trigger @($diario, $sessao) -Settings $definicoes -Principal $quem -Description 'Envia os Excel «Vendas por Artigo» novos da pasta para o site de vendas.' -Force | Out-Null
Write-Host "Tarefa agendada criada: '$tarefa' (de hora a hora, das 07:00 às 22:00)." -ForegroundColor Green

# Primeiro envio agora, para confirmar que está tudo a funcionar.
Write-Host ''
Write-Host 'A fazer o primeiro envio...' -ForegroundColor Cyan
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $destino 'enviar-excel.ps1')
if ($LASTEXITCODE -eq 0) { Write-Host ''; Write-Host 'Tudo pronto. A partir de agora os Excel novos da pasta vão sozinhos para o site.' -ForegroundColor Green }
else { Write-Host ''; Write-Host "Houve um problema no primeiro envio. O registo está em $destino\registo.txt" -ForegroundColor Yellow }
