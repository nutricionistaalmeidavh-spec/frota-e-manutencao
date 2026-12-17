# P15 — Desempenho e manutenção

## O que mudou

- **Consultas indexadas.** `shared/query.mjs` define a porta de consulta; `shared/query-sqlite.mjs` a executa no SQLite com os índices de `shared/record-indexes.mjs`; o navegador usa a versão equivalente em memória. Os índices são criados ao abrir o banco, sem migration e sem alterar registros.
- **Painel** (`src/overview.js`): totais por agregação, mês corrente e vencimentos próximos por intervalo. Cadastros (veículos, pessoas, equipamentos, planos) continuam lidos por inteiro.
- **Financeiro** (`src/ledger.js`): filtro de período aplicado já na leitura. As quatro telas financeiras recebem uma página por vez, com os totais do filtro calculados no servidor.
- **Rastreamento:** contatos dos veículos vigiados gravados em lote e sem histórico, alertas lidos por data, tabela com 50 linhas por página, rua procurada só para as linhas visíveis. O painel recebe apenas a contagem de dispositivos sem sinal.
- **Código:** formatação padronizada (`npm run format`), com o commit ignorado no blame por `.git-blame-ignore-revs`. `src/presentation.js` e `web/main.jsx` foram divididos por assunto.
- **Removido, sem nenhuma importação em produção:** `src/maintenance/`, `src/index.js` e funções auxiliares sem chamada. O adaptador Agro foi mantido: é contrato documentado.

## Medições

Máquina Linux com 2 núcleos, dados fictícios: 1.000 veículos, 50 mil abastecimentos, 5 mil OS (96 MB). Mediana de três execuções, antes (`b5a5af7`) e depois.

| Operação | Antes | Depois |
| --- | ---: | ---: |
| Painel inicial | 1.636 ms | 116 ms |
| Indicadores, 30 dias | 1.040 ms | 106 ms |
| Financeiro, 30 dias | 444 ms | 23 ms |
| Operação em campo | 474 ms | 55 ms |
| Planos preventivos | 272 ms | 32 ms |
| Dossiê de dois veículos | 6.471 ms | 815 ms |
| Indicadores, todo o histórico | 910 ms | 490 ms |
| Financeiro, todo o histórico | 273 ms | 254 ms |

Navegador (Chromium, mesma base, ponte de teste no lugar do IPC do Electron), antes em `f73b9dc`:

| Tela | Antes | Depois |
| --- | ---: | ---: |
| Financeiro: tempo até a lista | 15,0 s | 0,5 s |
| Financeiro: dados transferidos | 27,9 MB | 29 KB |
| Painel: tempo até os números | 3,3 s | 0,4 s |
| Rastreamento: elementos na página | 15.625 | 2.330 |

### 1.000 rastreadores

Traccar 6.18.1 e PostgreSQL 16 reais, 500 conexões Teltonika por TCP e 500 OsmAnd por HTTP, uma posição a cada 30 s por dez minutos, 10% dos veículos sob vigilância: 21.233 envios sem falha, 2.000 posições gravadas por minuto, leitura do rastreamento com mediana de 128 ms e p95 de 263 ms, 12% de um núcleo e 203 MB de memória. Nesse cenário, com banco do Frota quase vazio, a versão anterior teve resultado equivalente; o ganho aparece quando há histórico acumulado.

Para repetir em laboratório: `GPS_TEST_TOKEN=... node tooling/bench-tracking.mjs --devices 1000 --minutes 10`.

## Limites

- Não medido em Windows, no aplicativo empacotado, com rastreadores físicos ou por períodos acima de dez minutos.
- A primeira abertura após atualizar cria os índices: cerca de 0,6 s na base de 96 MB.
- Indicadores sem período, consumo de combustível e busca por texto ainda percorrem o histórico.
- Arquivos que seguem grandes: `web/main.jsx` (763 linhas), `web/action-model.mjs`, `web/dossier-workspace.jsx`, `src/dossier-export.js`, `src/tracking.js` e `src/commercial.js`.
