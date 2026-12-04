#!/usr/bin/env bash
# Atualiza alvo/site com um build novo do portfólio (mesmo caminho base do GitHub Pages).
# Uso: scripts/preparar-alvo.sh [caminho-do-repo-do-portfolio]
# Sem argumento, clona https://github.com/anabcodes/portfolio-qa-anabraghim numa pasta temporária.
set -euo pipefail
export MSYS_NO_PATHCONV=1

RAIZ="$(cd "$(dirname "$0")/.." && pwd)"
ORIGEM="${1:-}"
if [ -z "$ORIGEM" ]; then
  ORIGEM="$(mktemp -d)/portfolio"
  git clone --depth 1 https://github.com/anabcodes/portfolio-qa-anabraghim "$ORIGEM"
fi

(cd "$ORIGEM" && npm ci && BASE_PATH=/portfolio-qa-anabraghim/ npx vite build)

DESTINO="$RAIZ/alvo/site/portfolio-qa-anabraghim"
rm -rf "$DESTINO" && mkdir -p "$DESTINO"
cp -r "$ORIGEM/dist/." "$DESTINO/"
echo "Alvo atualizado com o commit $(git -C "$ORIGEM" rev-parse --short HEAD)."
