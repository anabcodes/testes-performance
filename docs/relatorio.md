# Relatório de teste de performance: portfólio QA

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../dashboard/dashboard-escuro.svg">
  <img alt="Resumo: carga com 50 usuários, p95 de 8 ms e 38,6 req/s, sem erros; capacidade de 800 usuários, com degradação a partir de 1.000; pico de 50 para 550 usuários com p95 de 7 ms; com arquivos pré-comprimidos, p95 de 2 ms até 1.500 usuários." src="../dashboard/dashboard-claro.svg">
</picture>

> Testes executados em 04/12/2026 por Ana Júlia de Lima Braghim. O plano, os critérios e o ambiente estão em [plano-de-teste.md](plano-de-teste.md). Os números saem de [resultados/resumo.json](../resultados/resumo.json), gerado por [scripts/resumo.js](../scripts/resumo.js).

## 1. Resumo executivo

- ✅ **Carga (uso esperado): atendeu com folga.** Com 50 usuários simultâneos, p95 de **8 ms** (o limite é 800 ms), **38,6 req/s** e **0% de erros**. O servidor usou só 7% de 1 CPU.
- ⚠️ **Estresse: capacidade de 800 usuários.** O critério é atendido até **800 usuários** (p95 278 ms). A partir de **1.000 usuários** a CPU satura (99%), a vazão para de crescer em cerca de **550 req/s** e o p95 passa do limite (1.699 ms). A ruptura acontece com **1.500 usuários**: p95 de 5,8 s e 1,3% de timeouts.
- ✅ **Pico: atendeu e se recuperou.** O salto de 50 para **550 usuários em 10 s** manteve o p95 em **7 ms**, com 0% de erros. Ao fim do pico, o site voltou na hora ao patamar de antes.
- 🔎 **O gargalo é a compressão gzip feita a cada requisição.** Com os arquivos **pré-comprimidos** (`gzip_static`), o mesmo servidor atendeu **1.500 usuários com p95 de 2 ms**, 0% de erros e 27% de CPU, contra 97% antes da mudança.
- 🔎 **Achado em produção (OBS-01):** as páginas de projeto respondem **HTTP 404** no GitHub Pages, mesmo exibindo o conteúdo certo.

## 2. Resultados por cenário

<!-- Tabela copiada de resultados/resumo.md -->

| Cenário | Usuários | Média | p95 | Vazão | Erros | Critério |
|---|---:|---:|---:|---:|---:|---|
| **Carga** | 50 | 2 ms | 8 ms | 38,6 req/s | 0% | ✅ Atendeu |
| Estresse · degrau | 100 | 2 ms | 8 ms | 77,6 req/s | 0% | ✅ Atendeu |
| Estresse · degrau | 200 | 2 ms | 8 ms | 155,5 req/s | 0% | ✅ Atendeu |
| Estresse · degrau | 400 | 2 ms | 8 ms | 309,7 req/s | 0% | ✅ Atendeu |
| Estresse · degrau | 600 | 2 ms | 7 ms | 465,3 req/s | 0% | ✅ Atendeu |
| Estresse · degrau | **800** | 40 ms | 278 ms | **602,6 req/s** | 0% | ✅ Atendeu |
| Estresse · degrau | **1.000** | 526 ms | **1.699 ms** | 550,3 req/s | 0% | ❌ Não atendeu |
| Estresse · degrau | 1.200 | 901 ms | 2.301 ms | 546,2 req/s | 0% | ❌ Não atendeu |
| Estresse · degrau | 1.500 | 1.560 ms | 5.799 ms | 524,2 req/s | 1,3% | ❌ Não atendeu (ruptura) |
| **Pico** · durante | 550 | 2 ms | 7 ms | 358,4 req/s | 0% | ✅ Atendeu |
| Pico · depois | 50 | 2 ms | 8 ms | 39,0 req/s | 0% | ✅ Recuperou |

Medição em regime permanente, sem o ramp-up. Em todos os cenários, o total de amostras do JTL bate com o `statistics.json` do JMeter.

### 2.1 Carga

| Métrica | Valor | Critério |
|---|---|---|
| p95 | 8 ms | < 800 ms ✅ |
| p99 / máximo | 8 ms / 13 ms | – |
| Erros | 0% (9.262 requisições na janela) | < 1% ✅ |
| Vazão | 38,6 req/s | ≥ 35 req/s ✅ |
| CPU do alvo | 7% em média, 11% de pico | – |

A requisição mais lenta é o **bundle JS** (p95 de 8 ms). Todas as outras ficam em 1–2 ms, **inclusive a imagem de 600 KB**. Essa diferença é a primeira pista do gargalo (seção 4).

O dashboard completo do JMeter para este cenário está em [resultados/carga/relatorio/index.html](../resultados/carga/relatorio/index.html).

### 2.2 Estresse

| Usuários | p95 | p99 | Máximo | Vazão medida | Vazão prevista pelo modelo | CPU média |
|---:|---:|---:|---:|---:|---:|---:|
| 100 | 8 ms | 8 ms | 14 ms | 77,6 req/s | 77,8 req/s | 11% |
| 200 | 8 ms | 8 ms | 21 ms | 155,5 req/s | 155,6 req/s | 21% |
| 400 | 8 ms | 8 ms | 24 ms | 309,7 req/s | 311,1 req/s | 40% |
| 600 | 7 ms | 9 ms | 70 ms | 465,3 req/s | 466,7 req/s | 57% |
| 800 | 278 ms | 603 ms | 1.500 ms | 602,6 req/s | 622,2 req/s | 83% |
| 1.000 | 1.699 ms | 2.420 ms | 4.294 ms | 550,3 req/s | 777,8 req/s | **99%** |
| 1.200 | 2.301 ms | 3.305 ms | 5.206 ms | 546,2 req/s | 933,3 req/s | **100%** |
| 1.500 | 5.799 ms | 10.008 ms | 13.115 ms | 524,2 req/s | 1.166,7 req/s | **97%** |

Até 600 usuários, a vazão acompanha o modelo quase exatamente e a CPU cresce de forma linear. A partir de 800 a CPU se aproxima de 100% e o padrão muda:

- **A vazão trava em cerca de 550 req/s.** Usuários a mais não geram mais respostas, só mais fila.
- **O tempo de resposta sobe para todas as requisições por igual.** Com 1.000 usuários, todas ficam com p95 entre 1,4 e 1,9 s, inclusive o HTML de 770 bytes. É o sinal típico de fila na CPU, não de lentidão de um recurso específico.
- **Os erros só aparecem com 1.500 usuários** e são todos timeouts: **823 respostas passaram de 10 s**, a maioria na página inicial, que abre cada visita.

**Capacidade**: 800 usuários simultâneos, cerca de 600 req/s com 1 CPU. **Ponto de degradação**: 1.000 usuários. **Ruptura**: 1.500 usuários.

### 2.3 Pico

| Janela | Usuários | p95 | Máximo | Vazão | Erros | CPU média / pico |
|---|---:|---:|---:|---:|---:|---:|
| Antes (só a base) | 50 | 8 ms | 11 ms | 38,5 req/s | 0% | 6% / 43% |
| **Durante** (salto + 60 s) | **550** | **7 ms** | 57 ms | 358,4 req/s | 0% | 49% / 76% |
| Depois (de volta à base) | 50 | 8 ms | 14 ms | 39,0 req/s | 0% | 6% / 12% |

Em janelas de 5 s, o p95 não passou de 8 ms em nenhum momento do pico. A vazão subiu de 38 para cerca de 430 req/s em 10 s e voltou a 39 req/s assim que as threads do pico encerraram. O site não ficou com degradação residual.

O pico (550 usuários) ficou **abaixo da capacidade medida no estresse** (800), então o resultado bate com o previsto.

### 2.4 Smoke em produção (GitHub Pages)

1 visita, 7 requisições, **0 falhas**. Os tempos incluem a internet até a CDN: página inicial 360 ms, JS 113 ms, imagem de 600 KB 191 ms. As respostas vieram com `X-Cache: HIT`, ou seja, servidas pelo cache da CDN do GitHub.

## 3. Achados

### OBS-01: páginas de projeto respondem HTTP 404 em produção

| | |
|---|---|
| **Onde** | `/projetos/milky-moo` e `/projetos/jmeter` no GitHub Pages |
| **Esperado** | HTTP 200 |
| **Obtido** | HTTP 404. O GitHub Pages não conhece as rotas da SPA e entrega o `404.html`, que é uma cópia do `index.html`. O React monta a página certa, então quem visita **não percebe nada**. |
| **Impacto** | Buscadores tendem a não indexar páginas que respondem 404. Previews de link (LinkedIn, WhatsApp) e monitores de uptime também tratam a página como inexistente. **É justamente a página que um recrutador recebe por link.** |
| **Severidade** | Média: não afeta quem navega, mas afeta como o portfólio é encontrado e compartilhado |
| **Sugestão** | No build, copiar o `index.html` para `projetos/milky-moo/index.html` e `projetos/jmeter/index.html`. O Pages passa a responder 200 nessas rotas. Dá para fazer no mesmo plugin do `vite.config.js` que hoje gera o `404.html`. |

O plano de teste **aceita o 404 nessas rotas** (asserção `200|404`) para não mascarar a performance com um problema funcional já conhecido. As asserções continuam falhando em 5xx, em timeout e se o HTML não vier.

### OBS-02: as imagens são 92% do peso de uma visita

Uma visita baixa cerca de **868 KB**. Desse total, **797 KB são as duas capturas de tela em PNG** da página da Milky Moo (600 KB + 186 KB), contra 66 KB do JS já comprimido. No teste local isso não pesou, porque o nginx envia arquivos estáticos via `sendfile`, quase sem CPU. Para um visitante no 4G, porém, é o que mais atrasa a página. Convertendo as imagens para WebP ou AVIF, o peso da visita deve cair para menos da metade.

## 4. Análise: onde está o gargalo

**Hipótese**: o nginx gasta a maior parte da CPU comprimindo com gzip, a cada requisição, o mesmo bundle JS de 208 KB.

**Evidências**:
1. Na carga, o JS é a única requisição com p95 acima de 2 ms. A imagem de 600 KB, que não é comprimida, sai em 1–2 ms.
2. No estresse, a CPU satura (99–100%) exatamente quando a vazão para de crescer.
3. A memória do alvo ficou entre 35 e 55 MB, de 256 MB disponíveis, e não houve erros de conexão antes da saturação. Isso descarta memória e limite de conexões.

**Experimento antes × depois**: os mesmos degraus foram repetidos com HTML, JS e CSS **pré-comprimidos no build** (`gzip_static on`). O nginx passa a entregar o `.gz` pronto, sem comprimir nada. Nada mais mudou: mesmo plano, mesmo limite de 1 CPU, mesmo modelo de carga.

| Usuários | p95 antes | p95 depois | Vazão antes | Vazão depois | CPU antes | CPU depois |
|---:|---:|---:|---:|---:|---:|---:|
| 800 | 278 ms | **2 ms** | 602,6 req/s | 620,5 req/s | 83% | **16%** |
| 1.000 | 1.699 ms | **2 ms** | 550,3 req/s | 776,5 req/s | 99% | **19%** |
| 1.200 | 2.301 ms | **2 ms** | 546,2 req/s | 930,8 req/s | 100% | **22%** |
| 1.500 | 5.799 ms | **2 ms** | 524,2 req/s | 1.162 req/s | 97% | **27%** |

**A hipótese se confirma.** Com 1.500 usuários, a CPU caiu de 97% para 27%, o p95 de 5,8 s para 2 ms e a vazão voltou a acompanhar o modelo: 1.162 req/s medidos contra 1.167 previstos. Os 4 degraus atenderam o critério. Com 27% de CPU em 1.500 usuários, a capacidade nova fica bem acima disso, mas ela **não foi medida** e por isso não aparece como número neste relatório.

Comandos para repetir o experimento: [README](../README.md#-como-rodar-os-testes).

## 5. Recomendações

| # | Recomendação | Ganho esperado | Onde se aplica |
|---|---|---|---|
| 1 | **Pré-comprimir os assets no build** (`gzip_static` / `brotli_static`, ou um plugin de compressão no Vite) | Comprovado no experimento: capacidade bem acima de 1.500 usuários no mesmo hardware | Se o site sair do GitHub Pages para um servidor próprio. No Pages a CDN já comprime e guarda em cache. |
| 2 | **Corrigir o 404 das rotas da SPA** (OBS-01) | Páginas de projeto indexáveis e com preview de link | Produção, já |
| 3 | **Converter as capturas para WebP/AVIF** (OBS-02) | Visita com menos da metade do peso | Produção, já |
| 4 | **Cache longo para os arquivos com hash** (`Cache-Control: max-age=31536000, immutable`) | Visitantes que voltam não baixam o JS de novo | O GitHub Pages fixa `max-age=600` e não deixa mudar. Vale para um host que permita cabeçalhos (Netlify, Vercel, Cloudflare). |

## 6. Limitações

- **O alvo local não é a CDN do GitHub.** Os números medem um nginx com 1 CPU nas condições do [plano](plano-de-teste.md#3-ambiente). Eles mostram **como** o site se comporta e **onde** está o gargalo, não quantos usuários o GitHub Pages aguenta: a CDN é distribuída e, por política de uso, não deve ser estressada.
- **Gerador e alvo na mesma máquina.** O alvo foi limitado a 1 dos 16 núcleos e o JMeter não chegou perto de saturar, mas a rede é a interface virtual do Docker. Por isso os tempos absolutos (1–8 ms) não incluem latência de internet. A latência real aparece no smoke em produção.
- **Só o servidor foi medido.** O tempo de execução do JS e a renderização no navegador (LCP, CLS) ficam para um teste de front-end, como o Lighthouse.

## 7. Próximos passos

1. Corrigir o OBS-01 no portfólio e confirmar com o smoke em produção (`scripts/rodar.sh smoke-producao`), que deve passar a mostrar 200 nas rotas.
2. Converter as imagens (OBS-02) e repetir a carga para registrar o novo peso por visita.
3. Medir o front-end com Lighthouse para completar a visão de performance.
