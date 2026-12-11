# Envia para o site de vendas os Excel «Vendas por Artigo» novos ou alterados de uma pasta.
# Corre sozinho pelo Agendador de Tarefas do Windows (criado pelo instalar.bat).
# Funciona com o Windows PowerShell 5.1 (já vem com o Windows 10/11) e com o PowerShell 7.
param(
  [string]$Config = (Join-Path $PSScriptRoot 'config.txt'),
  [switch]$Testar   # só mostra o que enviaria, sem enviar
)
$ErrorActionPreference = 'Stop'
$base = $PSScriptRoot
$registo = Join-Path $base 'registo.txt'
$enviados = Join-Path $base 'enviados.txt'

function Escrever([string]$msg) {
  $linha = '{0}  {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $msg
  Write-Host $linha
  Add-Content -Path $registo -Value $linha -Encoding UTF8
}

# Registo pequeno: guarda só as últimas 2000 linhas.
if ((Test-Path $registo) -and ((Get-Item $registo).Length -gt 500KB)) {
  Get-Content $registo -Tail 2000 | Set-Content $registo -Encoding UTF8
}

# config.txt: linhas "nome=valor"
$cfg = @{}
foreach ($l in Get-Content $Config -Encoding UTF8) {
  if ($l -match '^\s*([A-Z_]+)\s*=\s*(.*?)\s*$') { $cfg[$matches[1]] = $matches[2] }
}
foreach ($k in 'PASTA', 'SITE', 'CHAVE') {
  if (-not $cfg[$k]) { Escrever "ERRO: falta $k no config.txt"; exit 2 }
}
$pasta = $cfg['PASTA']
if (-not (Test-Path -LiteralPath $pasta)) { Escrever "ERRO: não consigo abrir a pasta $pasta"; exit 3 }

# Ficheiros já enviados: "hash SHA-256 <tab> nome". Se o Excel mudar, o hash muda e volta a ser enviado.
$jaEnviados = @{}
if (Test-Path $enviados) { foreach ($l in Get-Content $enviados -Encoding UTF8) { $p = $l.Split("`t"); if ($p[0]) { $jaEnviados[$p[0]] = $true } } }

# Excel novos ou alterados (ignora ficheiros temporários do Excel "~$..." e ficheiros alterados há menos de 2 minutos).
$limite = (Get-Date).AddMinutes(-2)
$porEnviar = @()
foreach ($f in Get-ChildItem -LiteralPath $pasta -File | Where-Object { $_.Extension -match '^\.xlsx?$' -and $_.Name -notlike '~$*' -and $_.Length -lt 5MB } | Sort-Object LastWriteTime) {
  if ($f.LastWriteTime -gt $limite) { continue }
  $h = (Get-FileHash -LiteralPath $f.FullName -Algorithm SHA256).Hash
  if (-not $jaEnviados.ContainsKey($h)) { $porEnviar += [pscustomobject]@{ Ficheiro = $f; Hash = $h } }
}
if ($porEnviar.Count -eq 0) { Escrever 'Sem Excel novos.'; exit 0 }
Escrever ("{0} Excel novo(s): {1}" -f $porEnviar.Count, (($porEnviar | ForEach-Object { $_.Ficheiro.Name }) -join ', '))
if ($Testar) { exit 0 }

Add-Type -AssemblyName System.Net.Http
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
$cliente = [System.Net.Http.HttpClient]::new()
$cliente.Timeout = [TimeSpan]::FromMinutes(3)
$cliente.DefaultRequestHeaders.Authorization = [System.Net.Http.Headers.AuthenticationHeaderValue]::new('Bearer', $cfg['CHAVE'])
[void]$cliente.DefaultRequestHeaders.TryAddWithoutValidation('X-Computador', [Environment]::MachineName)
$url = $cfg['SITE'].TrimEnd('/') + '/api/importar'

$falhas = 0
foreach ($item in $porEnviar) {
  $f = $item.Ficheiro
  try {
    # Corpo multipart feito à mão nos cabeçalhos (nomes entre aspas, fronteira sem aspas) para ser lido por qualquer servidor.
    $fronteira = '----vendas' + [Guid]::NewGuid().ToString('N')
    $conteudo = [System.Net.Http.MultipartFormDataContent]::new($fronteira)
    $conteudo.Headers.Remove('Content-Type') | Out-Null
    [void]$conteudo.Headers.TryAddWithoutValidation('Content-Type', 'multipart/form-data; boundary=' + $fronteira)
    $bytes = [IO.File]::ReadAllBytes($f.FullName)
    $parte = [System.Net.Http.ByteArrayContent]::new($bytes)
    $parte.Headers.ContentType = [System.Net.Http.Headers.MediaTypeHeaderValue]::Parse('application/vnd.ms-excel')
    $nomeSeguro = ($f.Name -replace '[^\w\.\- ]', '_')
    [void]$parte.Headers.TryAddWithoutValidation('Content-Disposition', ('form-data; name="ficheiros"; filename="{0}"' -f $nomeSeguro))
    $conteudo.Add($parte)
    $resp = $cliente.PostAsync($url, $conteudo).GetAwaiter().GetResult()
    $texto = $resp.Content.ReadAsStringAsync().GetAwaiter().GetResult()
    if (-not $resp.IsSuccessStatusCode) {
      Escrever ("ERRO {0} ao enviar {1}: {2}" -f [int]$resp.StatusCode, $f.Name, $texto)
      $falhas++
      if ([int]$resp.StatusCode -eq 401) { Escrever 'A chave no config.txt não é aceite pelo site.'; break }
      continue
    }
    $r = @(ConvertFrom-Json $texto)[0]
    if ($r.ok) { Escrever ("OK  {0}: {1}" -f $f.Name, $r.mensagem) }
    else { Escrever ("NÃO IMPORTADO  {0}: {1}" -f $f.Name, $r.mensagem); $falhas++ }
    # Marca como tratado (também se o site o recusou por não ser o relatório certo, para não repetir todos os dias).
    Add-Content -Path $enviados -Value ("{0}`t{1}`t{2}" -f $item.Hash, $f.Name, (Get-Date -Format s)) -Encoding UTF8
  } catch {
    Escrever ("ERRO ao enviar {0}: {1}" -f $f.Name, $_.Exception.Message)
    $falhas++
  }
}
$cliente.Dispose()
if ($falhas -gt 0) { exit 1 } else { exit 0 }
