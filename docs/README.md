# Documentação — ArtiSys Frota + Manutenção

Este índice é o ponto de entrada para operação, suporte e desenvolvimento. O [README principal](../README.md), o [contrato automatizado](../qa/product-contract.json) e os workflows da branch consultada prevalecem sobre contagens e instruções históricas.

## Guias ativos

| Documento | Finalidade |
| --- | --- |
| [Operação e segurança](OPERATIONS.md) | Primeiro uso, importação, backup, permissões e troubleshooting |
| [Desenvolvimento e release](DEVELOPMENT.md) | Setup, testes por responsabilidade, build e homologação |
| [Matriz funcional](FUNCTIONALITY_MATRIX.md) | Telas, ações e regras canônicas |
| [Acesso pelo celular](MOBILE_ACCESS.md) | HTTPS local, pareamento, limites |
| [Rastreamento](TRACKING.md) | Traccar, serviços Windows, GPS, mapa offline, backup e demonstração |
| [Atualizações](AUTO_UPDATE.md) | Canal GitHub Releases e comportamento do atualizador |
| [Integração Agro](INTEGRATION_MAIN.md) | Contrato local de integração |
| [V2: segurança e integridade](V2_HARDENING.md) | Arquivamento, exclusão, backup e autorização |
| [V2: campo e financeiro](V2_FIELD_FINANCE.md) | Fila offline, evidências e indicadores |
| [V2: desempenho](V2_P4.md) | Paginação, alertas e UX |
| [P15: desempenho](P15-DESEMPENHO.md) | Consultas, medições e teste com 1.000 rastreadores |
| [P6: refinamentos](P6-REFINEMENTS.md) | Importação, filtros, permissões e identidade |
| [Roadmap de código](ROADMAP-CODIGO.md) | Entregas e pendências exclusivamente de software |
| [Status atual](../PRODUCT_STATUS.md) | Escopo e limites da validação |

## Histórico técnico e migração

Os documentos a seguir registram fases anteriores, não são instruções atuais para release ou confirmação de homologação: [origem](SOURCE_BASELINE.md), [extração](PHASES_0_4.md), [F5/F6](PHASES_5_6.md), [F7/F8](PHASES_7_8.md), [cutover](CUTOVER.md), [entrega isolada](ENTREGA-ISOLADA.md), [inventário de dependências](DEPENDENCY_INVENTORY.md), [compatibilidade histórica](DATA_COMPATIBILITY.md), [core compartilhado](SHARED_CORE_PLAN.md), [Woodpecker/utilidades](ARTISYS_RELEASE.md). A integração legada está em [AGRO_INTEGRATION.md](../AGRO_INTEGRATION.md); decisões de UI estão em [DESIGN.md](../DESIGN.md) e [UX-CONTRACT.md](../UX-CONTRACT.md).

## Manutenção da documentação

- Alteração de tela ou ação: atualizar contrato e matriz no mesmo PR.
- Alteração de runtime, portas, dependências ou segurança: atualizar o guia correspondente e executar os testes afetados.
- Alteração de release: conferir os workflows reais; não afirmar aprovação sem evidência do commit.
- Registrar limites de homologação, custos opcionais e compatibilidade de dados; nunca incluir credenciais ou dados reais em exemplos.
