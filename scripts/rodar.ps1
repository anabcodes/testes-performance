# Executa um cenário de performance com JMeter em Docker (Windows PowerShell).
# Uso: .\scripts\rodar.ps1 smoke-producao | carga | estresse | pico | todos
param(
  [Parameter(Mandatory = $true)]
  [ValidateSet('smoke-producao', 'carga', 'estresse', 'pico', 'todos')]
  [string]$Cenario
)
$ErrorActionPreference = 'Stop'
$Raiz = Split-Path $PSScriptRoot -Parent
Set-Location $Raiz

# Lê os parâmetros de scripts/cenarios.conf (a mesma fonte do rodar.sh)
$arquivoEnv = if ($env:CENARIOS_CONF) { $env:CENARIOS_CONF } else { 'scripts/cenarios.conf' }
$P = @{}
Get-Content $arquivoEnv | Where-Object { $_ -match '^[A-Z_]+=' } | ForEach-Object {
  $k, $v = $_ -split '=', 2
  $P[$k] = $v.Trim('"')
}
$Pausas = @("-Jpausa=$($P.PAUSA)", "-Jpausa_var=$($P.PAUSA_VAR)")

# $env:EXPERIMENTO = 'gzip-static': alvo com arquivos pré-comprimidos (docker-compose.experimento.yml).
$Prefixo = ''
if ($env:EXPERIMENTO -eq 'gzip-static') {
  $env:COMPOSE_PATH_SEPARATOR = ';'
  $env:COMPOSE_FILE = 'docker-compose.yml;docker-compose.experimento.yml'
  $Prefixo = 'experimento-gzip-static/'
}

function Invoke-Plano([string]$Nome, [string[]]$Props, [switch]$SemAlvo) {
  if (-not $SemAlvo) { $Nome = "$Prefixo$Nome" }
  $pasta = "resultados/$Nome"
  if (Test-Path $pasta) { Remove-Item -Recurse -Force $pasta }
  New-Item -ItemType Directory -Force $pasta | Out-Null
  Write-Host ">> $Nome"

  # Amostra CPU e memória do alvo durante a execução
  $monitor = $null
  if (-not $SemAlvo) {
    $csv = Join-Path $Raiz "$pasta/recursos.csv"
    $monitor = Start-Job -ArgumentList $csv -ScriptBlock {
      param($csv)
      'epoch_s,cpu_pct,mem' | Out-File -Encoding ascii $csv
      while ($true) {
        $linha = docker stats --no-stream --format '{{.CPUPerc}},{{.MemUsage}}' perf-alvo
        $epoch = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
        if ($linha) { "$epoch,$($linha -replace '%','')" | Out-File -Append -Encoding ascii $csv }
      }
    }
  }

  $extra = @()
  if ($SemAlvo) { $extra = @('--no-deps') }
  $saida = docker compose --profile teste run --rm @extra jmeter `
    -n -t /plano/plano.jmx `
    -l "/resultados/$Nome/resultados.jtl" `
    -j "/resultados/$Nome/jmeter.log" `
    -e -o "/resultados/$Nome/relatorio" `
    @Props
  $saida | Select-String '^summary =' | Select-Object -Last 1 | ForEach-Object { Write-Host $_.Line }

  if ($monitor) { Stop-Job $monitor; Remove-Job $monitor }
}

function Start-Alvo { docker compose up -d --build --wait alvo | Out-Null }

function Invoke-SmokeProducao {
  # Produção (GitHub Pages) recebe SÓ isto: 1 usuário, 1 visita, 7 requisições.
  docker compose --profile teste build jmeter | Out-Null
  Invoke-Plano 'smoke-producao' -SemAlvo @(
    '-Jprotocolo=https', '-Jhost=anabcodes.github.io', '-Jporta=443',
    '-Jusuarios=1', '-Jiteracoes=1', '-Jrampup=1', '-Jduracao=120', '-Jpausa=1000', '-Jpausa_var=1000')
}

function Invoke-Carga {
  Start-Alvo
  Invoke-Plano 'carga' ($Pausas + @(
    "-Jusuarios=$($P.CARGA_USUARIOS)", "-Jrampup=$($P.CARGA_RAMPUP)", "-Jduracao=$($P.CARGA_DURACAO)"))
}

function Invoke-Estresse {
  Start-Alvo
  if (Test-Path "resultados/${Prefixo}estresse") { Remove-Item -Recurse -Force "resultados/${Prefixo}estresse" }
  foreach ($u in ($P.ESTRESSE_DEGRAUS -split ' ')) {
    $nome = 'estresse/degrau-{0:D4}' -f [int]$u
    Invoke-Plano $nome ($Pausas + @(
      "-Jusuarios=$u", "-Jrampup=$($P.ESTRESSE_RAMPUP)", "-Jduracao=$($P.ESTRESSE_DURACAO)"))
    # Para no primeiro degrau com ruptura clara: erros > 5% ou p95 > 3x o limite (2400 ms)
    node scripts/resumo.js --ruptura "resultados/$Prefixo$nome"
    if ($LASTEXITCODE -eq 0) { Write-Host "   ruptura em $u usuários: parando o estresse"; break }
    Start-Sleep -Seconds 15
  }
}

function Invoke-Pico {
  Start-Alvo
  Invoke-Plano 'pico' ($Pausas + @(
    "-Jusuarios=$($P.PICO_BASE)", "-Jrampup=$($P.PICO_BASE_RAMPUP)", "-Jduracao=$($P.PICO_DURACAO)",
    "-Jpico_usuarios=$($P.PICO_USUARIOS)", "-Jpico_inicio=$($P.PICO_INICIO)",
    "-Jpico_rampup=$($P.PICO_RAMPUP)", "-Jpico_duracao=$($P.PICO_JANELA)"))
}

switch ($Cenario) {
  'smoke-producao' { Invoke-SmokeProducao }
  'carga'          { Invoke-Carga }
  'estresse'       { Invoke-Estresse }
  'pico'           { Invoke-Pico }
  'todos'          { Invoke-SmokeProducao; Invoke-Carga; Invoke-Estresse; Invoke-Pico }
}

node scripts/resumo.js
