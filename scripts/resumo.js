// Consolida os resultados do JMeter em métricas e imagens.
//
//   node scripts/resumo.js                  -> resultados/resumo.json, resultados/resumo.md, dashboard/*.svg
//   node scripts/resumo.js --ruptura <dir>  -> sai com código 0 se o degrau de estresse rompeu
//
// As métricas são calculadas direto do resultados.jtl de cada cenário, só na
// janela de regime permanente (o ramp-up fica de fora), e conferidas contra o
// statistics.json do dashboard do JMeter.

const fs = require('fs')
const path = require('path')

const RAIZ = path.join(__dirname, '..')
const RES = path.join(RAIZ, 'resultados')

// Critérios de aceite (docs/plano-de-teste.md, seção 4)
const CRITERIOS = { p95: 800, erro: 1, ruptura: { p95: 2400, erro: 5 } }

const env = Object.fromEntries(
  fs.readFileSync(process.env.CENARIOS_CONF ? path.resolve(RAIZ, process.env.CENARIOS_CONF) : path.join(__dirname, 'cenarios.conf'), 'utf8')
    .split(/\r?\n/)
    .filter((l) => /^[A-Z_]+=/.test(l))
    .map((l) => {
      const [k, ...v] = l.split('=')
      return [k, v.join('=').replace(/^"|"$/g, '')]
    }),
)
const num = (k) => Number(env[k])

// Modelo de carga: 7 requisições por visita e 3 pausas de leitura por visita.
const REQ_POR_VISITA = 7
const PAUSA_MEDIA_S = (num('PAUSA') + num('PAUSA_VAR') / 2) / 1000
const vazaoEsperada = (usuarios) => (usuarios * REQ_POR_VISITA) / (3 * PAUSA_MEDIA_S)
// Vazão mínima da carga: 90% do que o modelo prevê para os usuários da carga
CRITERIOS.vazao = Math.floor(vazaoEsperada(num('CARGA_USUARIOS')) * 0.9)

// ---------- leitura ----------

function lerCsv(arquivo) {
  const linhas = fs.readFileSync(arquivo, 'utf8').split(/\r?\n/).filter(Boolean)
  const cab = dividir(linhas[0])
  return linhas.slice(1).map((l) => {
    const c = dividir(l)
    return Object.fromEntries(cab.map((h, i) => [h, c[i]]))
  })
}

function dividir(linha) {
  const out = []
  let atual = ''
  let aspas = false
  for (let i = 0; i < linha.length; i++) {
    const ch = linha[i]
    if (aspas) {
      if (ch === '"' && linha[i + 1] === '"') { atual += '"'; i++ }
      else if (ch === '"') aspas = false
      else atual += ch
    } else if (ch === '"') aspas = true
    else if (ch === ',') { out.push(atual); atual = '' }
    else atual += ch
  }
  out.push(atual)
  return out
}

function amostras(pasta) {
  return lerCsv(path.join(pasta, 'resultados.jtl')).map((r) => ({
    t: Number(r.timeStamp),
    ms: Number(r.elapsed),
    label: r.label,
    ok: r.success === 'true',
    codigo: r.responseCode,
    falha: r.failureMessage,
    usuarios: Number(r.allThreads),
  }))
}

function recursos(pasta) {
  const arq = path.join(pasta, 'recursos.csv')
  if (!fs.existsSync(arq)) return []
  return lerCsv(arq).map((r) => ({ t: Number(r.epoch_s) * 1000, cpu: Number(r.cpu_pct) }))
    .filter((r) => Number.isFinite(r.cpu))
}

// ---------- métricas ----------

// Sem spread (Math.max(...lista)): com 100 mil+ amostras o spread estoura a pilha
const maior = (v) => v.reduce((a, b) => (b > a ? b : a), -Infinity)
const menor = (v) => v.reduce((a, b) => (b < a ? b : a), Infinity)

function percentil(ordenado, p) {
  if (!ordenado.length) return 0
  const i = Math.ceil((p / 100) * ordenado.length) - 1
  return ordenado[Math.max(0, Math.min(ordenado.length - 1, i))]
}

function metricas(lista, inicio, fim, cpu = []) {
  const s = lista.filter((a) => a.t >= inicio && a.t < fim)
  const tempos = s.map((a) => a.ms).sort((a, b) => a - b)
  const erros = s.filter((a) => !a.ok)
  const seg = (fim - inicio) / 1000
  const c = cpu.filter((r) => r.t >= inicio && r.t < fim).map((r) => r.cpu)
  const motivos = {}
  for (const e of erros) {
    const m = e.codigo && /^\d+$/.test(e.codigo) ? `HTTP ${e.codigo}` : (e.codigo || e.falha || 'erro').slice(0, 80)
    motivos[m] = (motivos[m] || 0) + 1
  }
  return {
    amostras: s.length,
    usuarios: s.length ? maior(s.map((a) => a.usuarios)) : 0,
    media_ms: Math.round(tempos.reduce((a, b) => a + b, 0) / (tempos.length || 1)),
    mediana_ms: percentil(tempos, 50),
    p90_ms: percentil(tempos, 90),
    p95_ms: percentil(tempos, 95),
    p99_ms: percentil(tempos, 99),
    max_ms: tempos[tempos.length - 1] || 0,
    vazao_rps: +(s.length / seg).toFixed(1),
    erro_pct: +((erros.length / (s.length || 1)) * 100).toFixed(2),
    motivos_erro: motivos,
    cpu_alvo_media_pct: c.length ? Math.round(c.reduce((a, b) => a + b, 0) / c.length) : null,
    cpu_alvo_max_pct: c.length ? Math.round(maior(c)) : null,
    janela_s: Math.round(seg),
  }
}

function porRequisicao(lista, inicio, fim) {
  const labels = [...new Set(lista.map((a) => a.label))].sort()
  return labels.map((label) => {
    const m = metricas(lista.filter((a) => a.label === label), inicio, fim)
    return { label, media_ms: m.media_ms, p95_ms: m.p95_ms, erro_pct: m.erro_pct }
  })
}

// Confere o total do JTL com o statistics.json gerado pelo JMeter.
function conferir(pasta, lista) {
  const arq = path.join(pasta, 'relatorio', 'statistics.json')
  if (!fs.existsSync(arq)) return null
  const total = JSON.parse(fs.readFileSync(arq, 'utf8')).Total
  return {
    amostras_jmeter: total.sampleCount,
    amostras_jtl: lista.length,
    confere: total.sampleCount === lista.length,
    jmeter_p95_ms_total: Math.round(total.pct2ResTime),
    jmeter_media_ms_total: Math.round(total.meanResTime),
    jmeter_erro_pct_total: +total.errorPct.toFixed(2),
  }
}

const atende = (m, comVazao = false) =>
  m.p95_ms < CRITERIOS.p95 && m.erro_pct < CRITERIOS.erro && (!comVazao || m.vazao_rps >= CRITERIOS.vazao)

const rompeu = (m) => m.erro_pct > CRITERIOS.ruptura.erro || m.p95_ms > CRITERIOS.ruptura.p95

// ---------- cenários ----------

function janelaPermanente(lista, rampupS) {
  const inicio = menor(lista.map((a) => a.t))
  const fim = maior(lista.map((a) => a.t)) + 1
  return [inicio + rampupS * 1000, fim, inicio]
}

// Calcula a partir do resultados.jtl e guarda em metricas.json (versionado).
// Sem o .jtl (ele não vai para o Git, é grande), usa o metricas.json da última execução:
// assim rodar um cenário só não apaga os números dos outros.
function comCache(pasta, calcular) {
  const jtl = path.join(pasta, 'resultados.jtl')
  const cache = path.join(pasta, 'metricas.json')
  if (fs.existsSync(jtl)) {
    const r = calcular()
    fs.writeFileSync(cache, `${JSON.stringify(r, null, 2)}\n`)
    return r
  }
  return fs.existsSync(cache) ? JSON.parse(fs.readFileSync(cache, 'utf8')) : null
}

function cenarioSimples(nome, rampupS) {
  const pasta = path.join(RES, nome)
  return comCache(pasta, () => {
    const lista = amostras(pasta)
    const [ini, fim] = janelaPermanente(lista, rampupS)
    const m = metricas(lista, ini, fim, recursos(pasta))
    return { ...m, por_requisicao: porRequisicao(lista, ini, fim), conferencia: conferir(pasta, lista) }
  })
}

function degrausEstresse(base = path.join(RES, 'estresse')) {
  if (!fs.existsSync(base)) return []
  return fs.readdirSync(base).filter((d) => d.startsWith('degrau-')).sort().map((d) => {
    const pasta = path.join(base, d)
    const u = Number(d.replace('degrau-', ''))
    return comCache(pasta, () => {
      const lista = amostras(pasta)
      const [ini, fim] = janelaPermanente(lista, num('ESTRESSE_RAMPUP'))
      const m = metricas(lista, ini, fim, recursos(pasta))
      return {
        degrau: u,
        ...m,
        vazao_esperada_rps: +vazaoEsperada(u).toFixed(1),
        atende: atende(m),
        rompeu: rompeu(m),
        conferencia: conferir(pasta, lista),
      }
    })
  }).filter(Boolean)
}

function cenarioPico() {
  const pasta = path.join(RES, 'pico')
  return comCache(pasta, () => {
    const lista = amostras(pasta)
    const cpu = recursos(pasta)
    const t0 = menor(lista.map((a) => a.t))
    const fim = maior(lista.map((a) => a.t)) + 1
    const s = (seg) => t0 + seg * 1000
    const picoIni = num('PICO_INICIO')
    const picoFim = picoIni + num('PICO_RAMPUP') + num('PICO_JANELA')
    const janelas = {
      antes: metricas(lista, s(num('PICO_BASE_RAMPUP')), s(picoIni) - 1000, cpu),
      durante: metricas(lista, s(picoIni), s(picoFim), cpu),
      depois: metricas(lista, s(picoFim + 15), fim, cpu), // 15 s para as threads do pico encerrarem
    }
    // Série temporal de 5 em 5 s
    const serie = []
    for (let t = t0; t < fim; t += 5000) {
      const m = metricas(lista, t, t + 5000)
      serie.push({ s: Math.round((t - t0) / 1000), usuarios: m.usuarios, p95_ms: m.p95_ms, erro_pct: m.erro_pct, vazao_rps: m.vazao_rps })
    }
    return { ...janelas, atende: atende(janelas.durante), recuperou: atende(janelas.depois), serie, conferencia: conferir(pasta, lista) }
  })
}

function smoke() {
  const pasta = path.join(RES, 'smoke-producao')
  return comCache(pasta, () => {
    const lista = amostras(pasta)
    return {
      requisicoes: lista.map((a) => ({ label: a.label, codigo: a.codigo, ms: a.ms, ok: a.ok })),
      erro_pct: metricas(lista, 0, Infinity).erro_pct,
      data: new Date(lista[0].t).toISOString().slice(0, 10),
    }
  })
}

// ---------- modo --ruptura (usado pelo rodar.sh/ps1) ----------

if (process.argv[2] === '--ruptura') {
  const pasta = path.resolve(process.argv[3])
  const lista = amostras(pasta)
  const [ini, fim] = janelaPermanente(lista, num('ESTRESSE_RAMPUP'))
  const m = metricas(lista, ini, fim)
  console.log(`   p95 ${m.p95_ms} ms · erros ${m.erro_pct}% · ${m.vazao_rps} req/s`)
  process.exit(rompeu(m) ? 0 : 1)
}

// ---------- consolidação ----------

const carga = cenarioSimples('carga', num('CARGA_RAMPUP'))
const estresse = degrausEstresse()
const experimento = degrausEstresse(path.join(RES, 'experimento-gzip-static', 'estresse'))
const pico = cenarioPico()
const prod = smoke()

const ultimoOk = [...estresse].reverse().find((d) => d.atende && estresse.slice(0, estresse.indexOf(d) + 1).every((x) => x.atende))
const primeiroFalho = estresse.find((d) => !d.atende)
const ruptura = estresse.find((d) => d.rompeu)

const resumo = {
  gerado_em: new Date().toISOString(),
  ferramenta: 'Apache JMeter 5.6.3 (Docker)',
  alvo: 'Build do portfólio em nginx (Docker, 1 CPU, 256 MB), espelho do GitHub Pages',
  criterios: CRITERIOS,
  modelo: { req_por_visita: REQ_POR_VISITA, pausa_media_s: PAUSA_MEDIA_S },
  smoke_producao: prod,
  carga: carga && { usuarios: num('CARGA_USUARIOS'), ...carga, atende: atende(carga, true) },
  estresse: {
    degraus: estresse,
    capacidade_usuarios: ultimoOk ? ultimoOk.degrau : null,
    degradacao_usuarios: primeiroFalho ? primeiroFalho.degrau : null,
    ruptura_usuarios: ruptura ? ruptura.degrau : null,
  },
  pico: pico && { base: num('PICO_BASE'), pico: num('PICO_BASE') + num('PICO_USUARIOS'), ...pico },
  experimento_gzip_static: experimento.length ? {
    descricao: 'Mesmos degraus com HTML/JS/CSS pré-comprimidos (gzip_static): o nginx deixa de comprimir a cada requisição.',
    comparacao: experimento.map((d) => {
      const antes = estresse.find((x) => x.degrau === d.degrau)
      return {
        usuarios: d.degrau,
        antes: antes && { p95_ms: antes.p95_ms, vazao_rps: antes.vazao_rps, erro_pct: antes.erro_pct, cpu_media_pct: antes.cpu_alvo_media_pct, atende: antes.atende },
        depois: { p95_ms: d.p95_ms, vazao_rps: d.vazao_rps, erro_pct: d.erro_pct, cpu_media_pct: d.cpu_alvo_media_pct, atende: d.atende },
      }
    }),
  } : null,
}

fs.writeFileSync(path.join(RES, 'resumo.json'), JSON.stringify(resumo, null, 2) + '\n')

// ---------- resumo.md ----------

const st = (ok) => (ok ? '✅ Atendeu' : '❌ Não atendeu')
const linhas = ['| Cenário | Usuários | Média | p95 | Vazão | Erros | Critério |', '|---|---:|---:|---:|---:|---:|---|']
if (carga) linhas.push(`| Carga | ${num('CARGA_USUARIOS')} | ${carga.media_ms} ms | ${carga.p95_ms} ms | ${carga.vazao_rps} req/s | ${carga.erro_pct}% | ${st(resumo.carga.atende)} |`)
for (const d of estresse) linhas.push(`| Estresse · degrau | ${d.degrau} | ${d.media_ms} ms | ${d.p95_ms} ms | ${d.vazao_rps} req/s | ${d.erro_pct}% | ${st(d.atende)} |`)
if (pico) {
  const u = num('PICO_BASE') + num('PICO_USUARIOS')
  linhas.push(`| Pico · durante | ${u} | ${pico.durante.media_ms} ms | ${pico.durante.p95_ms} ms | ${pico.durante.vazao_rps} req/s | ${pico.durante.erro_pct}% | ${st(pico.atende)} |`)
  linhas.push(`| Pico · depois | ${num('PICO_BASE')} | ${pico.depois.media_ms} ms | ${pico.depois.p95_ms} ms | ${pico.depois.vazao_rps} req/s | ${pico.depois.erro_pct}% | ${st(pico.recuperou)} |`)
}
if (resumo.experimento_gzip_static) {
  linhas.push('', '**Experimento antes × depois (gzip_static)**', '',
    '| Usuários | p95 antes | p95 depois | Vazão antes | Vazão depois | CPU antes | CPU depois | Critério depois |',
    '|---:|---:|---:|---:|---:|---:|---:|---|')
  for (const c of resumo.experimento_gzip_static.comparacao) {
    const a = c.antes || {}
    linhas.push(`| ${c.usuarios} | ${a.p95_ms ?? '–'} ms | ${c.depois.p95_ms} ms | ${a.vazao_rps ?? '–'} req/s | ${c.depois.vazao_rps} req/s | ${a.cpu_media_pct ?? '–'}% | ${c.depois.cpu_media_pct}% | ${st(c.depois.atende)} |`)
  }
}
fs.writeFileSync(path.join(RES, 'resumo.md'), `<!-- Gerado por scripts/resumo.js. Não edite à mão. -->\n\n${linhas.join('\n')}\n`)
console.log(linhas.join('\n'))

// ---------- dashboard SVG (claro/escuro) ----------

const TEMAS = {
  claro: { fundo: '#f8fafc', cartao: '#ffffff', borda: '#e2e8f0', texto: '#0f172a', sec: '#475569', grade: '#e2e8f0', serie: '#0b7a55', serie2: '#2563eb', limite: '#c2410c', ok: '#0b7a55', falha: '#c2410c', faixa: '#064e3b', faixaTexto: '#d9f99d', faixaSec: '#b4e2cc' },
  escuro: { fundo: '#0b1220', cartao: '#0f172a', borda: '#1e293b', texto: '#e2e8f0', sec: '#94a3b8', grade: '#1e293b', serie: '#10b981', serie2: '#3b82f6', limite: '#ea580c', ok: '#10b981', falha: '#ea580c', faixa: '#10b981', faixaTexto: '#04140d', faixaSec: '#064e3b' },
}
const FONTE = `system-ui, -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif`
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const fmt = (n) => Number(n).toLocaleString('pt-BR')

function dashboard(tema) {
  const T = TEMAS[tema]
  const L = 960
  const H = 560
  const o = []
  o.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${L}" height="${H}" viewBox="0 0 ${L} ${H}" font-family="${FONTE}" role="img" aria-labelledby="t d">`)
  o.push(`<title id="t">Resumo do teste de performance do portfólio</title>`)
  o.push(`<desc id="d">${esc(descricao())}</desc>`)
  o.push(`<rect width="${L}" height="${H}" rx="14" fill="${T.fundo}"/>`)
  // faixa
  o.push(`<rect x="16" y="16" width="${L - 32}" height="64" rx="10" fill="${T.faixa}"/>`)
  o.push(`<text x="36" y="46" font-size="20" font-weight="700" fill="${T.faixaTexto}">Carga, estresse e pico · portfólio QA</text>`)
  o.push(`<text x="36" y="67" font-size="13" fill="${T.faixaTexto}" opacity=".85">Apache JMeter 5.6.3 · alvo: build do portfólio em nginx (1 CPU, 256 MB) · ${esc(dataExec())}</text>`)

  // cartões
  const cards = []
  if (carga) cards.push(['Carga · p95', `${fmt(carga.p95_ms)} ms`, `${num('CARGA_USUARIOS')} usuários · limite ${CRITERIOS.p95} ms`, resumo.carga.atende])
  if (carga) cards.push(['Carga · vazão', `${fmt(carga.vazao_rps)} req/s`, `mínimo ${CRITERIOS.vazao} req/s · erros ${fmt(carga.erro_pct)}%`, resumo.carga.atende])
  if (estresse.length) cards.push(['Capacidade', `${fmt(resumo.estresse.capacidade_usuarios ?? 0)} usuários`, primeiroFalho ? `degrada a partir de ${fmt(primeiroFalho.degrau)}` : 'sem degradação nos degraus', !!ultimoOk])
  if (pico) cards.push([`Pico · ${num('PICO_BASE')} → ${num('PICO_BASE') + num('PICO_USUARIOS')}`, `${fmt(pico.durante.p95_ms)} ms`, `p95 no pico · erros ${fmt(pico.durante.erro_pct)}%`, pico.atende])
  const cw = (L - 32 - 16 * (cards.length - 1)) / cards.length
  cards.forEach(([rot, val, sub, ok], i) => {
    const x = 16 + i * (cw + 16)
    o.push(`<rect x="${x}" y="96" width="${cw}" height="104" rx="10" fill="${T.cartao}" stroke="${T.borda}"/>`)
    o.push(`<text x="${x + 18}" y="122" font-size="13" fill="${T.sec}">${esc(rot)}</text>`)
    o.push(`<text x="${x + 18}" y="156" font-size="26" font-weight="700" fill="${T.texto}">${esc(val)}</text>`)
    o.push(`<text x="${x + 18}" y="182" font-size="12" fill="${T.sec}">${esc(sub)}</text>`)
    // status: ícone + rótulo, nunca só cor
    o.push(`<circle cx="${x + cw - 24}" cy="118" r="7" fill="${ok ? T.ok : T.falha}"/>`)
    o.push(`<text x="${x + cw - 24}" y="122" font-size="10" font-weight="700" text-anchor="middle" fill="${T.cartao}">${ok ? '✓' : '!'}</text>`)
  })

  // gráfico p95 × usuários
  o.push(`<rect x="16" y="216" width="${L - 32}" height="${H - 232}" rx="10" fill="${T.cartao}" stroke="${T.borda}"/>`)
  o.push(`<text x="36" y="246" font-size="15" font-weight="600" fill="${T.texto}">Tempo de resposta (p95) × usuários · estresse</text>`)
  // legenda das séries (além dos rótulos diretos no fim de cada linha)
  const lx = L - 52
  if (experimento.length) {
    o.push(`<circle cx="${lx - 330}" cy="241" r="5" fill="${T.serie}"/><text x="${lx - 320}" y="245" font-size="12" fill="${T.sec}">compressão a cada requisição</text>`)
    o.push(`<rect x="${lx - 145}" y="236" width="10" height="10" rx="2" fill="${T.serie2}"/><text x="${lx - 130}" y="245" font-size="12" fill="${T.sec}">pré-comprimido (gzip_static)</text>`)
  }
  o.push(curva(T, { x: 36, y: 266, w: L - 72, h: H - 232 - 80 }))
  o.push(`</svg>`)
  return o.join('\n')
}

// Escala y em ms, com teto que mostra o limite e o maior p95 medido
function curva(T, area) {
  if (!estresse.length) return ''
  const pontos = estresse.map((d) => ({ u: d.degrau, p: d.p95_ms, ok: d.atende }))
  const maxU = maior(pontos.map((p) => p.u))
  const maxP = Math.max(CRITERIOS.p95 * 1.25, ...pontos.map((p) => p.p)) * 1.1
  const esq = 56
  const x = (u) => area.x + esq + (u / maxU) * (area.w - esq - 20)
  const y = (p) => area.y + area.h - 28 - (p / maxP) * (area.h - 40)
  const o = []
  // grade e eixo y
  const passo = escolherPasso(maxP)
  for (let v = 0; v <= maxP; v += passo) {
    o.push(`<line x1="${area.x + esq}" y1="${y(v)}" x2="${area.x + area.w - 20}" y2="${y(v)}" stroke="${T.grade}" stroke-width="1"/>`)
    o.push(`<text x="${area.x + esq - 8}" y="${y(v) + 4}" font-size="11" text-anchor="end" fill="${T.sec}">${fmt(v)} ms</text>`)
  }
  // eixo x
  for (const p of pontos) o.push(`<text x="${x(p.u)}" y="${area.y + area.h - 8}" font-size="11" text-anchor="middle" fill="${T.sec}">${fmt(p.u)}</text>`)
  o.push(`<text x="${area.x + area.w - 20}" y="${area.y + area.h + 10}" font-size="11" text-anchor="end" fill="${T.sec}">usuários →</text>`)
  // limite
  o.push(`<line x1="${area.x + esq}" y1="${y(CRITERIOS.p95)}" x2="${area.x + area.w - 20}" y2="${y(CRITERIOS.p95)}" stroke="${T.limite}" stroke-width="1.5" stroke-dasharray="6 6"/>`)
  o.push(`<text x="${area.x + esq + 8}" y="${y(CRITERIOS.p95) - 6}" font-size="12" fill="${T.texto}">limite p95 · ${CRITERIOS.p95} ms</text>`)
  // ponto de degradação
  if (primeiroFalho) {
    const xd = x(primeiroFalho.degrau)
    o.push(`<line x1="${xd}" y1="${area.y}" x2="${xd}" y2="${area.y + area.h - 28}" stroke="${T.sec}" stroke-width="1" stroke-dasharray="3 5"/>`)
    o.push(`<text x="${xd - 8}" y="${area.y + 12}" font-size="12" text-anchor="end" fill="${T.texto}">ponto de degradação · ${fmt(primeiroFalho.degrau)} usuários</text>`)
  }
  // série 1: linha de base
  o.push(`<polyline points="${pontos.map((p) => `${x(p.u)},${y(p.p)}`).join(' ')}" fill="none" stroke="${T.serie}" stroke-width="2" stroke-linejoin="round"/>`)
  for (const p of pontos) {
    o.push(`<circle cx="${x(p.u)}" cy="${y(p.p)}" r="5" fill="${T.serie}" stroke="${T.cartao}" stroke-width="2"><title>${fmt(p.u)} usuários: p95 ${fmt(p.p)} ms${p.ok ? '' : ' (fora do critério)'}</title></circle>`)
  }
  // série 2: experimento gzip_static (marcador quadrado = codificação secundária)
  if (experimento.length) {
    const exp = experimento.map((d) => ({ u: d.degrau, p: d.p95_ms }))
    o.push(`<polyline points="${exp.map((p) => `${x(p.u)},${y(p.p)}`).join(' ')}" fill="none" stroke="${T.serie2}" stroke-width="2" stroke-linejoin="round"/>`)
    for (const p of exp) o.push(`<rect x="${x(p.u) - 5}" y="${y(p.p) - 5}" width="10" height="10" rx="2" fill="${T.serie2}" stroke="${T.cartao}" stroke-width="2"><title>${fmt(p.u)} usuários com gzip_static: p95 ${fmt(p.p)} ms</title></rect>`)
    const ue = exp[exp.length - 1]
    o.push(`<text x="${x(ue.u) - 10}" y="${y(ue.p) - 12}" font-size="12" font-weight="600" text-anchor="end" fill="${T.texto}">${fmt(ue.p)} ms com gzip_static</text>`)
  }
  // rótulo seletivo: último ponto
  const ult = pontos[pontos.length - 1]
  o.push(`<text x="${x(ult.u) - 10}" y="${y(ult.p) - 10}" font-size="12" font-weight="600" text-anchor="end" fill="${T.texto}">${fmt(ult.p)} ms</text>`)
  return o.join('\n')
}

function escolherPasso(max) {
  for (const p of [100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000]) if (max / p <= 6) return p
  return 20000
}

function dataExec() {
  const d = prod?.data || new Date().toISOString().slice(0, 10)
  return d.split('-').reverse().join('/')
}

function descricao() {
  const p = []
  if (carga) p.push(`Carga com ${num('CARGA_USUARIOS')} usuários: p95 ${carga.p95_ms} ms, ${carga.vazao_rps} req/s, ${carga.erro_pct}% de erros (${resumo.carga.atende ? 'atendeu' : 'não atendeu'}).`)
  if (estresse.length) p.push(`Estresse: atende o critério até ${resumo.estresse.capacidade_usuarios} usuários${primeiroFalho ? ` e degrada a partir de ${primeiroFalho.degrau}` : ''}. p95 por degrau: ${estresse.map((d) => `${d.degrau} usuários ${d.p95_ms} ms`).join('; ')}.`)
  if (pico) p.push(`Pico de ${num('PICO_BASE')} para ${num('PICO_BASE') + num('PICO_USUARIOS')} usuários: p95 ${pico.durante.p95_ms} ms e ${pico.durante.erro_pct}% de erros durante o pico.`)
  if (experimento.length) p.push(`Experimento com arquivos pré-comprimidos (gzip_static): p95 por degrau ${experimento.map((d) => `${d.degrau} usuários ${d.p95_ms} ms`).join('; ')}.`)
  return p.join(' ')
}

const DASH = path.join(RAIZ, 'dashboard')
fs.mkdirSync(DASH, { recursive: true })
for (const tema of Object.keys(TEMAS)) fs.writeFileSync(path.join(DASH, `dashboard-${tema}.svg`), dashboard(tema) + '\n')
console.log('\nresumo.json, resumo.md e dashboard/*.svg gerados.')
