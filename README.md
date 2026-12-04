# Teste de Performance: carga, estresse e pico no meu portfólio

![Teste de performance](https://img.shields.io/badge/teste-performance-0b7a55?style=flat-square)
![Capacidade](https://img.shields.io/badge/capacidade-800%20usu%C3%A1rios-064e3b?style=flat-square)
![Apache JMeter](https://img.shields.io/badge/Apache%20JMeter-5.6.3-0f172a?style=flat-square&logo=apachejmeter&logoColor=d22128)
![Docker](https://img.shields.io/badge/Docker-0f172a?style=flat-square&logo=docker&logoColor=2496ed)
![GitHub Actions](https://img.shields.io/badge/GitHub%20Actions-0f172a?style=flat-square&logo=githubactions&logoColor=white)

Projeto de portfólio de QA. Usei o JMeter para simular muitas pessoas acessando o [meu portfólio](https://anabcodes.github.io/portfolio-qa-anabraghim/) ao mesmo tempo. O objetivo era medir a velocidade do site, encontrar o seu limite e descobrir **por que** ele degrada.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="dashboard/dashboard-escuro.svg">
  <img alt="Resumo: carga com 50 usuários, p95 de 8 ms e 38,6 req/s, sem erros; capacidade de 800 usuários, com degradação a partir de 1.000; pico de 50 para 550 usuários com p95 de 7 ms; com arquivos pré-comprimidos, p95 de 2 ms até 1.500 usuários." src="dashboard/dashboard-claro.svg">
</picture>

## 🔎 Principais achados

| | Achado | Resultado |
|---|---|---|
| ✅ | [**Carga**: 50 usuários simultâneos](docs/relatorio.md#21-carga) | p95 de **8 ms** (limite de 800 ms), 38,6 req/s, 0% de erros |
| ⚠️ | [**Estresse**: capacidade de 800 usuários](docs/relatorio.md#22-estresse) | Com 1.000 usuários a CPU satura, a vazão trava em ~550 req/s e o p95 vai a 1,7 s |
| ✅ | [**Pico**: de 50 para 550 usuários em 10 s](docs/relatorio.md#23-pico) | p95 de 7 ms durante o pico e recuperação imediata |
| 🧪 | [**Gargalo**: o gzip feito a cada requisição](docs/relatorio.md#4-análise-onde-está-o-gargalo) | Com os arquivos pré-comprimidos: **1.500 usuários com p95 de 2 ms** e a CPU caindo de 97% para 27% |
| 🐞 | [**Produção**: páginas de projeto respondem HTTP 404](docs/relatorio.md#obs-01-páginas-de-projeto-respondem-http-404-em-produção) | O visitante vê a página, mas buscadores e previews de link a tratam como inexistente |

<details>
<summary><b>Por que a carga não rodou no GitHub Pages</b></summary>
<br>
O portfólio é servido pela CDN do GitHub. Estressar essa URL mediria a CDN e o rate limit do GitHub, não o site, e a política de uso da plataforma proíbe gerar carga excessiva. Por isso produção recebe só um <b>smoke</b> de 1 usuário. Carga, estresse e pico rodam numa <b>homologação local</b>: o mesmo build que está no ar, servido por nginx em Docker com 1 CPU, configurado para se comportar como o Pages (mesmo caminho, mesmo 404 nas rotas, gzip e cache iguais).
</details>

## 📚 O que ler

| | Documento | O que tem |
|---|---|---|
| 📋 | [**Plano de teste**](docs/plano-de-teste.md) | Objetivo, escopo, ambiente, critérios de aceite, modelo de carga e cenários |
| 📊 | [**Relatório**](docs/relatorio.md) | Resultados, gargalo, experimento antes × depois e recomendações |
| 🧩 | [**Plano do JMeter**](jmeter/plano.jmx) | Um único `.jmx` parametrizado: os cenários mudam só as propriedades `-J` |
| 📈 | [**Dashboard do JMeter (carga)**](resultados/carga/relatorio/index.html) | O relatório HTML gerado pelo próprio JMeter (baixe e abra no navegador) |

## ▶️ Como rodar os testes

Pré-requisitos: [Docker](https://www.docker.com/) e [Node.js](https://nodejs.org/) 20 ou superior. Não precisa instalar Java nem JMeter, porque os dois rodam em container.

```bash
scripts/rodar.sh smoke-producao   # 1 usuário em produção, só para confirmar que as URLs respondem
scripts/rodar.sh carga            # 50 usuários, 5 min
scripts/rodar.sh estresse         # degraus de 100 a 1.500 usuários, até a ruptura
scripts/rodar.sh pico             # 50 → 550 usuários em 10 s
scripts/rodar.sh todos            # tudo acima, cerca de 40 min

EXPERIMENTO=gzip-static scripts/rodar.sh estresse   # o experimento antes × depois
```

No Windows (PowerShell): `.\scripts\rodar.ps1 carga`. Para o experimento, antes rode `$env:EXPERIMENTO = 'gzip-static'`.

Cada cenário grava em `resultados/<cenário>/` o `resultados.jtl`, o dashboard HTML em `relatorio/` e o uso de CPU do alvo em `recursos.csv`. No fim, o `scripts/resumo.js` consolida tudo em [resultados/resumo.md](resultados/resumo.md) e atualiza as imagens do dashboard.

Por baixo, cada cenário é o comando clássico do JMeter em modo não gráfico:

```bash
jmeter -n -t jmeter/plano.jmx -l resultados.jtl -e -o relatorio -Jusuarios=50 -Jrampup=60 -Jduracao=300
```

> [!NOTE]
> Os parâmetros de cada cenário ficam em [scripts/cenarios.conf](scripts/cenarios.conf). O alvo é o build congelado em `alvo/site/`, a versão que estava no ar no dia do teste. Para testar uma versão nova do portfólio, rode `scripts/preparar-alvo.sh`.

> [!IMPORTANT]
> **Os números dependem da máquina.** O alvo é limitado a 1 CPU, mas um processador diferente muda a capacidade absoluta. O que deve se repetir é o **formato**: linear até a saturação da CPU, depois a vazão trava e o p95 dispara, e o gargalo some com `gzip_static`.

## 🗂️ Estrutura

```
docs/          plano de teste e relatório
jmeter/        plano.jmx e a imagem Docker do JMeter 5.6.3
alvo/          nginx que imita o GitHub Pages + o build testado do portfólio
scripts/       rodar.sh / rodar.ps1, parâmetros dos cenários e resumo.js
resultados/    resumo.json/md, statistics.json de cada execução e o dashboard da carga
dashboard/     imagens do resumo (geradas pelo resumo.js)
```

---

<p align="center">
  Feito por <b>Ana Júlia de Lima Braghim</b><br><br>
  <a href="https://www.linkedin.com/in/anabraghim"><img src="https://img.shields.io/badge/LinkedIn-anabraghim-0a66c2?style=flat-square&logo=linkedin&logoColor=white" alt="LinkedIn"></a>
  <a href="https://www.instagram.com/anajcodes"><img src="https://img.shields.io/badge/Instagram-anajcodes-e4405f?style=flat-square&logo=instagram&logoColor=white" alt="Instagram"></a>
  <br><br>
  <sub>O alvo é o meu próprio portfólio. Nenhum cenário de carga foi executado contra a infraestrutura do GitHub.</sub>
</p>
