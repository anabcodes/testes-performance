<!-- Gerado por scripts/resumo.js. Não edite à mão. -->

| Cenário | Usuários | Média | p95 | Vazão | Erros | Critério |
|---|---:|---:|---:|---:|---:|---|
| Carga | 50 | 2 ms | 8 ms | 38.6 req/s | 0% | ✅ Atendeu |
| Estresse · degrau | 100 | 2 ms | 8 ms | 77.6 req/s | 0% | ✅ Atendeu |
| Estresse · degrau | 200 | 2 ms | 8 ms | 155.5 req/s | 0% | ✅ Atendeu |
| Estresse · degrau | 400 | 2 ms | 8 ms | 309.7 req/s | 0% | ✅ Atendeu |
| Estresse · degrau | 600 | 2 ms | 7 ms | 465.3 req/s | 0% | ✅ Atendeu |
| Estresse · degrau | 800 | 40 ms | 278 ms | 602.6 req/s | 0% | ✅ Atendeu |
| Estresse · degrau | 1000 | 526 ms | 1699 ms | 550.3 req/s | 0% | ❌ Não atendeu |
| Estresse · degrau | 1200 | 901 ms | 2301 ms | 546.2 req/s | 0% | ❌ Não atendeu |
| Estresse · degrau | 1500 | 1560 ms | 5799 ms | 524.2 req/s | 1.3% | ❌ Não atendeu |
| Pico · durante | 550 | 2 ms | 7 ms | 358.4 req/s | 0% | ✅ Atendeu |
| Pico · depois | 50 | 2 ms | 8 ms | 39 req/s | 0% | ✅ Atendeu |

**Experimento antes × depois (gzip_static)**

| Usuários | p95 antes | p95 depois | Vazão antes | Vazão depois | CPU antes | CPU depois | Critério depois |
|---:|---:|---:|---:|---:|---:|---:|---|
| 800 | 278 ms | 2 ms | 602.6 req/s | 620.5 req/s | 83% | 16% | ✅ Atendeu |
| 1000 | 1699 ms | 2 ms | 550.3 req/s | 776.5 req/s | 99% | 19% | ✅ Atendeu |
| 1200 | 2301 ms | 2 ms | 546.2 req/s | 930.8 req/s | 100% | 22% | ✅ Atendeu |
| 1500 | 5799 ms | 2 ms | 524.2 req/s | 1162 req/s | 97% | 27% | ✅ Atendeu |
