# ArtiSys Frota — revisão do roadmap de código

Revisão de 17/12/2026. O critério de entrega é código integrado, compatibilidade e evidências de testes automatizados. Procedimentos de campo, hardware e aceitação do cliente ficam fora deste roadmap. Core local, gratuito e sem serviço pago obrigatório.

| Fase | Entregas desta revisão | Limites de software |
| --- | --- | --- |
| P8 | Associação/revogação de rastreadores, unicidade de IMEI, segregação do histórico antigo. | Não habilita bloqueio de partida. |
| P9 | Central de Licenças existente preservada, vínculo de conta ao motorista e autorização das próprias viagens. | Sem mudança na central, nas chaves ou no canal de publicação. |
| P10 | Pasta externa configurável, saúde do supervisor, conjuntos de backup, recuperação coordenada offline com validação e reversão, aviso de atualização no modo servidor. | Atualização coordenada por conjunto assinado, consentimento, backup, validação em cópia isolada e reversão de binários antes da liberação. |
| P11 | Histórico paginado de alertas, filtros, som opcional, webhook HTTPS opt-in assinado. | Webhook é melhor esforço; não depende de provedor pago. |
| P12 | Diagnóstico de interfaces e orientação de conectividade, protocolos e primeiro posicionamento. | Assistente WireGuard local: provisiona túnel dedicado, firewall restrito e relay; roteador/CGNAT são operação externa. |
| P13 | Agendamento opcional de retenção, com backup antes da limpeza. | Conserva comandos administrativos para manutenção; não remove histórico por padrão. |
| P14 | Reconciliação de operações interrompidas e preservação do journal de auditoria. | Partida remota permanece deliberadamente bloqueada. |
| P15 | Obrigações, locações, medições, baixas, disponibilidade, portal do motorista e indicadores de telemetria. | Relatório de telemetria em CSV; sem inferência de períodos sem cobertura. |
| P16 | Benchmark de longa duração com amostragem limitada e métricas periódicas. | Provisionamento white-label por perfil JSON sem credenciais; executor de soak isolado com relatório e critérios de aprovação. A execução integral de 72h não é presumida. |

## Operação de recuperação

Configure o destino externo nas configurações do aplicativo. Use um destino protegido e separado dos dados ativos. Os conjuntos possuem checksums e manifesto; não combine cópias de instantes independentes. Para recuperar SQLite, journal e GPS de um conjunto, feche o desktop, pare os serviços de aplicação e de entrada GPS (mantenha PostgreSQL disponível) e execute em ambiente administrativo local:

```sh
node tooling/restore-coordinated.mjs "<data-dir>" "<backup-dir>" daily-AAAA-MM-DD daily-AAAA-MM-DD
```

O último argumento confirma o conjunto. O comando valida o manifesto e prepara uma cópia de segurança antes de aplicar a recuperação. Não cole credenciais em comandos; as ferramentas leem o arquivo local protegido. Se a reversão falhar, mantenha serviços parados e preserve os arquivos de segurança.

A retenção GPS é inicialmente desativada. Utilize `tracking-service.ps1 -Action retention-schedule -RetentionDays 180 -ConfirmRetention` apenas após aceitar o prazo e a perda de histórico; `-Action retention-disable` desativa a tarefa, sem apagar dados.

## Critérios de verificação

- `npm run check`, `npm run format:check`, `npm run qa:surface` e E2E no CI.
- Releases continuam manuais e exigem autorização; merge não publica automaticamente.
- ExcelJS segue em 4.4.0; nenhuma dependência paga obrigatória foi acrescentada.
- A instalação e a aceitação em ambiente físico constituem documentação operacional separada, não pendências de implementação neste roadmap.
