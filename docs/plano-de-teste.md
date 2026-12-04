# Plano de teste de performance: portfólio QA

| | |
|---|---|
| **Sistema sob teste** | Portfólio QA, SPA em React + Vite publicada no GitHub Pages: <https://anabcodes.github.io/portfolio-qa-anabraghim/> |
| **Versão testada** | Build com os assets `index-DtZhWOLP.js` e `index-D2Q7koLJ.css`, os mesmos hashes que estavam em produção em 04/12/2026 |
| **Ferramenta** | Apache JMeter 5.6.3, em Docker (imagem própria, baixada do site da Apache com checksum SHA-512 conferido) |
| **Responsável** | Ana Júlia de Lima Braghim |
| **Data do plano** | 04/12/2026 (critérios fixados antes da execução oficial) |

## 1. Objetivo

Responder três perguntas, uma por cenário:

1. **Carga**: o site atende o uso esperado dentro dos critérios de aceite?
2. **Estresse**: a partir de quantos usuários simultâneos o tempo de resposta degrada e onde está a ruptura?
3. **Pico**: o site aguenta um salto repentino de acessos (ex.: um post que viraliza no LinkedIn) e volta ao normal depois?

## 2. Escopo

**Dentro do escopo**: as requisições que o servidor do portfólio entrega numa visita típica.

| # | Requisição | Por quê |
|---|---|---|
| 01 | Página inicial (`/portfolio-qa-anabraghim/`) | Porta de entrada; o HTML aponta para os assets com hash |
| 02 | Bundle JS (`assets/index-*.js`, 208 KB, 65 KB com gzip) | Toda a aplicação está nele; sem ele a página fica em branco |
| 03 | CSS (`assets/index-*.css`) | Necessário para a primeira pintura |
| 04 | Página de projeto Milky Moo (`/projetos/milky-moo`) | Página de projeto mais visitada |
| 05 | Imagem `bug-mapa-lojas.png` (600 KB) | Maior arquivo do site, carregado na página da Milky Moo |
| 06 | Imagem `bug-formulario-contato.png` (186 KB) | Segunda imagem da mesma página |
| 07 | Página de projeto JMeter (`/projetos/jmeter`) | Segunda página de projeto |

**Fora do escopo**:
- **Google Fonts** (`fonts.googleapis.com`): serviço de terceiros, fora do controle do site. Testar carga nele seria testar o Google.
- **Renderização no navegador** (tempo de execução do JS, LCP, CLS): é assunto de teste de front-end, como o Lighthouse, não de carga no servidor.
- **O currículo em PDF** previsto no esqueleto da página: ele ainda não existe no site. A imagem de 600 KB ocupa o lugar de "arquivo grande".

## 3. Ambiente

### Por que não rodar carga em produção

O site é servido pela CDN do GitHub Pages (`Server: GitHub.com`, `X-Cache: HIT`). Estressar essa URL mediria a CDN e o rate limit do GitHub, não o site. Além disso, a política de uso do GitHub proíbe gerar carga excessiva na plataforma. Por isso:

| Ambiente | O que recebe |
|---|---|
| **Produção** (GitHub Pages) | Só o **smoke**: 1 usuário, 1 visita, 7 requisições. Confirma que as URLs do plano existem e respondem. |
| **Homologação local** (Docker) | Carga, estresse e pico. |

### Homologação local: espelho do GitHub Pages

O ambiente é o mesmo build que está em produção, servido por **nginx 1.27** num container com **1 CPU e 256 MB**, para simular um servidor modesto e tornar o limite alcançável. O [nginx.conf](../alvo/nginx.conf) reproduz o comportamento observado em produção:

| Comportamento | Produção (observado) | Homologação |
|---|---|---|
| Caminho base | `/portfolio-qa-anabraghim/` | igual |
| Rotas da SPA (`/projetos/...`) | `404.html` com **status 404** | igual |
| Compressão | gzip | gzip nível 6 |
| Cache | `Cache-Control: max-age=600` | igual |

O JMeter roda em outro container na mesma rede Docker, com 1 a 2 GB de heap. A máquina tem 16 núcleos lógicos, então gerador e alvo não disputam a mesma CPU: o alvo está limitado a 1 núcleo.

## 4. Critérios de aceite

Fixados **antes** da execução oficial:

| Métrica | Critério | Justificativa |
|---|---|---|
| **Tempo de resposta** | p95 < **800 ms** | Páginas e assets estáticos. Acima disso o usuário já percebe lentidão antes mesmo do JS rodar. |
| **Taxa de erro** | < **1%** | Respostas 5xx, timeouts (conexão 5 s, resposta 10 s) e falhas de asserção. |
| **Vazão mínima (carga)** | ≥ **35 req/s** | 90% da vazão que o modelo de carga prevê para 50 usuários (seção 5). |
| **Ruptura (estresse)** | erros > 5% **ou** p95 > 2.400 ms (3× o limite) | Ponto em que o estresse para de subir degraus. |

As métricas são medidas **em regime permanente**: o período de ramp-up fica de fora. O [scripts/resumo.js](../scripts/resumo.js) faz esse corte e confere o total de amostras contra o `statistics.json` do próprio JMeter.

## 5. Modelo de carga

Cada usuário virtual faz uma **visita** em loop. A visita tem 7 requisições e 3 pausas de leitura de 2 a 4 s (média de 3 s):

```
página inicial → JS → CSS → [lê] → projeto Milky Moo → 2 imagens → [lê] → projeto JMeter → [lê]
```

Vazão esperada ≈ usuários × 7 ÷ 9 s ≈ **0,78 req/s por usuário**. Para 50 usuários, isso dá cerca de 39 req/s. Na baseline com 100 usuários foram medidos 75,6 req/s, contra 77,8 previstos, o que confirma o modelo.

Cada iteração é um **novo visitante**: o Cache Manager é limpo a cada iteração.

## 6. Cenários

| Cenário | Forma | Usuários | Ramp-up | Duração |
|---|---|---|---|---|
| **Smoke** (produção) | 1 visita | 1 | – | ~7 s |
| **Carga** | subida + patamar | 50 | 60 s | 5 min |
| **Estresse** | degraus, um por execução | 100 → 200 → 400 → 600 → 800 → 1.000 → 1.200 → 1.500 | 30 s por degrau | 2,5 min por degrau, até a ruptura |
| **Pico** | base + salto | 50 → **550** em 10 s | 30 s (base) | 5 min no total; pico de 60 s começando em 2 min |

**Por que 50 usuários na carga**: um portfólio pessoal recebe poucos acessos simultâneos. 50 usuários *ao mesmo tempo* equivalem a dezenas de milhares de visitas por dia, ou seja, o uso esperado com muita folga.

**Pico**: as métricas são separadas em três janelas: **antes** (só a base), **durante** (salto + 60 s) e **depois** (de volta à base). Assim dá para ver o impacto e a recuperação.

Os parâmetros ficam em [scripts/cenarios.conf](../scripts/cenarios.conf), que é a fonte única para os scripts e para o resumo.

## 7. Verificações em cada requisição

| Requisição | Asserção |
|---|---|
| Página inicial | status 200, `id="root"` e o `<title>` do portfólio no HTML |
| Rotas da SPA | status 200 **ou** 404 (comportamento do Pages, ver OBS-01) e `id="root"` no HTML |
| JS, CSS e imagens | status 200 |

**Se a página inicial falhar**, o visitante desiste e a visita recomeça (Result Status Action Handler → *Start Next Thread Loop*). Sem o HTML, um navegador não saberia o hash do JS e do CSS. Essa regra foi incluída depois da primeira execução do degrau de 1.500 usuários: nele, os timeouts da página inicial geravam 404 falsos em cascata. O degrau foi executado de novo com o plano corrigido. Nos degraus anteriores não houve erro, então a regra não alteraria nada neles.

Os caminhos do JS e do CSS **não estão fixos no plano**. Eles são extraídos do HTML da página inicial (correlação com Regular Expression Extractor). Assim o plano continua funcionando a cada novo deploy, quando os hashes mudam.

## 8. Riscos e limitações

| Risco | Como foi tratado |
|---|---|
| O alvo local não é a CDN do GitHub | Declarado no relatório: os números medem o **servidor estático** nas condições da seção 3, não a CDN. A CDN tende a aguentar mais, porque está distribuída. |
| Gerador de carga virar o gargalo | CPU e memória do alvo são monitoradas a cada ~2 s (`recursos.csv`). O JMeter tem núcleos livres de sobra e o heap foi conferido. |
| Ramp-up distorcer as médias | As métricas usam só a janela de regime permanente. |
| Variação entre execuções | O estresse usa uma execução por degrau, com 15 s de intervalo para esvaziar conexões. |

## 9. Entregáveis

- [jmeter/plano.jmx](../jmeter/plano.jmx): o plano de teste
- [resultados/resumo.json](../resultados/resumo.json) e [resultados/resumo.md](../resultados/resumo.md): as métricas consolidadas
- [resultados/carga/relatorio/index.html](../resultados/carga/relatorio/index.html): o dashboard HTML do JMeter para a carga
- [docs/relatorio.md](relatorio.md): os resultados, a análise e as recomendações

## 10. Experimento complementar (adicionado após a análise)

O estresse indicou a CPU como gargalo, e a hipótese levantada foi a compressão gzip feita a cada requisição. Para testá-la, os degraus de 800 a 1.500 usuários foram repetidos com o mesmo plano, a mesma carga e o mesmo limite de 1 CPU. A única diferença foi o alvo com **arquivos pré-comprimidos** (`gzip_static`, via [docker-compose.experimento.yml](../docker-compose.experimento.yml)). Os resultados estão na seção 4 do [relatório](relatorio.md#4-análise-onde-está-o-gargalo).
