#!/usr/bin/env bash
# Executa um cenário de performance com JMeter em Docker.
# Uso: scripts/rodar.sh smoke-producao | carga | estresse | pico | todos
set -euo pipefail
export MSYS_NO_PATHCONV=1   # Git Bash no Windows: não converter /plano, /resultados

RAIZ="$(cd "$(dirname "$0")/.." && pwd)"
cd "$RAIZ"
source "${CENARIOS_CONF:-scripts/cenarios.conf}"

PAUSAS=(-Jpausa="$PAUSA" -Jpausa_var="$PAUSA_VAR")

# EXPERIMENTO=gzip-static: alvo com arquivos pré-comprimidos (docker-compose.experimento.yml).
# Os resultados vão para resultados/experimento-gzip-static/ para não misturar com a linha de base.
PREFIXO=""
if [ "${EXPERIMENTO:-}" = "gzip-static" ]; then
  export COMPOSE_PATH_SEPARATOR=":"
  export COMPOSE_FILE="docker-compose.yml:docker-compose.experimento.yml"
  PREFIXO="experimento-gzip-static/"
fi

# Roda o plano e grava em resultados/<nome>/: resultados.jtl, jmeter.log,
# relatorio/ (dashboard HTML do JMeter) e recursos.csv (CPU/memória do alvo).
executar() {
  local nome="$PREFIXO$1"; shift
  local pasta="resultados/$nome"
  rm -rf "$pasta" && mkdir -p "$pasta"
  echo ">> $nome"

  monitorar "$pasta/recursos.csv" &
  local monitor=$!

  docker compose --profile teste run --rm jmeter \
    -n -t /plano/plano.jmx \
    -l "/resultados/$nome/resultados.jtl" \
    -j "/resultados/$nome/jmeter.log" \
    -e -o "/resultados/$nome/relatorio" \
    "$@" | { grep -E '^summary =' || true; } | tail -1

  kill "$monitor" 2>/dev/null || true
}

# Amostra CPU e memória do container alvo a cada ~2 s.
monitorar() {
  echo "epoch_s,cpu_pct,mem" > "$1"
  while true; do
    docker stats --no-stream --format '{{.CPUPerc}},{{.MemUsage}}' perf-alvo 2>/dev/null \
      | sed "s/^/$(date +%s),/; s/%//" >> "$1" || true
  done
}

subir_alvo() {
  docker compose up -d --build --wait alvo >/dev/null
}

smoke_producao() {
  # Produção (GitHub Pages) recebe SÓ isto: 1 usuário, 1 visita, 7 requisições.
  docker compose --profile teste build jmeter >/dev/null
  rm -rf resultados/smoke-producao && mkdir -p resultados/smoke-producao
  echo ">> smoke-producao"
  docker compose --profile teste run --rm --no-deps jmeter \
    -n -t /plano/plano.jmx \
    -l /resultados/smoke-producao/resultados.jtl \
    -j /resultados/smoke-producao/jmeter.log \
    -e -o /resultados/smoke-producao/relatorio \
    -Jprotocolo=https -Jhost=anabcodes.github.io -Jporta=443 \
    -Jusuarios=1 -Jiteracoes=1 -Jrampup=1 -Jduracao=120 -Jpausa=1000 -Jpausa_var=1000 \
    | { grep -E '^summary =' || true; } | tail -1
}

carga() {
  subir_alvo
  executar carga "${PAUSAS[@]}" \
    -Jusuarios="$CARGA_USUARIOS" -Jrampup="$CARGA_RAMPUP" -Jduracao="$CARGA_DURACAO"
}

estresse() {
  subir_alvo
  rm -rf "resultados/${PREFIXO}estresse"
  for u in $ESTRESSE_DEGRAUS; do
    local nome; nome="estresse/degrau-$(printf '%04d' "$u")"
    executar "$nome" "${PAUSAS[@]}" \
      -Jusuarios="$u" -Jrampup="$ESTRESSE_RAMPUP" -Jduracao="$ESTRESSE_DURACAO"
    # Para no primeiro degrau com ruptura clara: erros > 5% ou p95 > 3x o limite (2400 ms)
    if node scripts/resumo.js --ruptura "resultados/$PREFIXO$nome"; then
      echo "   ruptura em $u usuários: parando o estresse"
      break
    fi
    # Dá tempo para conexões TIME_WAIT esvaziarem antes do próximo degrau
    sleep 15
  done
}

pico() {
  subir_alvo
  executar pico "${PAUSAS[@]}" \
    -Jusuarios="$PICO_BASE" -Jrampup="$PICO_BASE_RAMPUP" -Jduracao="$PICO_DURACAO" \
    -Jpico_usuarios="$PICO_USUARIOS" -Jpico_inicio="$PICO_INICIO" \
    -Jpico_rampup="$PICO_RAMPUP" -Jpico_duracao="$PICO_JANELA"
}

case "${1:-}" in
  smoke-producao) smoke_producao ;;
  carga)          carga ;;
  estresse)       estresse ;;
  pico)           pico ;;
  todos)          smoke_producao; carga; estresse; pico ;;
  *) echo "Uso: $0 smoke-producao | carga | estresse | pico | todos"; exit 1 ;;
esac

node scripts/resumo.js
