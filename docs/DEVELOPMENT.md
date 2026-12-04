# Desenvolvimento, QA e release

## Ambiente

Node.js >=22, npm, Git. Windows x64 e PowerShell para NSIS e serviços GPS; Chromium via Playwright para E2E. Docker Compose somente para o teste GPS Linux. Nenhum serviço pago obrigatório.

```bash
npm ci
npm run build:web
npm start
```

`npm run preview:web` serve o build em 127.0.0.1:4173. O desktop carrega dist/index.html; compile novamente após alterar o renderer.

## Gates independentes

| Gate | Comando ou workflow | Evidência |
| --- | --- | --- |
| Importações, unitários e build | npm run check | Resultado dos testes e build |
| Contrato da superfície | npm run qa:surface | qa-artifacts/phase5-summary.json |
| E2E visual/funcional | npx playwright install chromium; npm run qa:web | qa-artifacts/playwright-summary.json, relatórios e test-results |
| GPS real Linux | [tracking-linux.yml](../.github/workflows/tracking-linux.yml) | API, telemetria, histórico, cercas, revogação, odômetro |
| GPS runtime Windows | [tracking-runtime.yml](../.github/workflows/tracking-runtime.yml) | Instalação, serviços, listeners, backup, retenção |
| Build e release | [entrega-frota-standalone.yml](../.github/workflows/entrega-frota-standalone.yml) | EXE, latest.yml, blockmap, SHA256SUMS e manifesto |

O [CI principal](../.github/workflows/ci-frota-main.yml) roda em PR e main. Os workflows GPS têm filtros de caminhos para PR e push na main e admitem execução manual. A release invoca os dois como gates independentes antes do build. Em falha, diagnostique o job específico e reexecute somente o necessário no mesmo commit; após corrigir código, valide no novo SHA. Nunca considere uma execução de outro commit como evidência do atual.

### GPS descartável no Linux

```bash
docker compose -f qa/tracking-compose.yml config --quiet
docker compose -f qa/tracking-compose.yml up -d
node tooling/qa-tracking-real.mjs
docker compose -f qa/tracking-compose.yml down -v
```

Use exclusivamente ambiente de teste vazio. O último comando destrói os volumes da pilha de QA. A demonstração usa veículos e coordenadas fictícios e não produz vídeo por si só; veja [guia GPS](TRACKING.md). Não execute contra dados de cliente.

### Windows

```powershell
npm run build:win
```

O build prepara dependências de rastreamento verificadas, compila o web e produz EXE x64 em release/. A instalação de serviços GPS exige elevação; o build não publica nem instala automaticamente serviços no cliente. O instalador distribuído usa os pacotes embutidos; Docker não é necessário no cliente.

## Publicação

A publicação é exclusivamente manual, em Actions → Validar, empacotar e publicar Frota → Run workflow, selecionando main e marcando publish_release (desmarcado por padrão). Sem marcar, gera apenas artefatos de validação. Executa gates GPS, QA, build e verificação de EXE/manifestos. Resolve a versão sem sobrescrever tags existentes; usa prefixo frota-v. O GitHub Releases é o canal do updater. O Drive é opcional; se o secret estiver configurado, erros da etapa de sincronização podem bloquear o fluxo. Não coloque tokens em arquivos, instaladores ou logs. Consulte [AUTO_UPDATE](AUTO_UPDATE.md) e o workflow real. Push e merge não iniciam a publicação. O CI principal continua automático, inclusive seu build de validação, sem publicar instalador. Os gates GPS automáticos são limitados aos caminhos relevantes.

## Migração e homologação

A execução normal de CI não certifica banco legado real (o manifesto de entrega registra essa ausência). Para F7/F8, use ambiente Windows isolado com cópia do banco legado, WAL inativo, evidências F5 e Playwright frescas do mesmo HEAD e instalador correspondente:

```powershell
$env:ARTISYS_LEGACY_DB="C:\caminho\artisys-frota-manutencao.sqlite"
npm run release:certify
```

Não alterar o original. F7 verifica migrations, escrita/reabertura, backup/restauração, dados preexistentes e hash do original. F8 verifica evidências e hash do instalador. Consulte [F7/F8](PHASES_7_8.md). Homologação física inclui Android/iOS, rede móvel, CGNAT, perda de conexão, reboot do Windows e restore de ambos os bancos.

## Checklist de PR

- Alteração limitada ao escopo, sem dados reais ou secrets.
- Contratos e docs coerentes com as funções alteradas.
- Testes de regressão e gates pertinentes aprovados no SHA do PR; merge somente após checks aplicáveis.
- Release confirmada por artefatos publicados, nunca apenas por execução iniciada.
