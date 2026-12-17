# Matriz funcional — ArtiSys Frota + Manutenção

Fonte: [qa/product-contract.json](../qa/product-contract.json), revisão 17/12/2026. **33 telas e 98 ações contratuais**. Os identificadores abaixo são contratos de software, não uma lista de todos os botões; telas sem ações contratuais podem exibir indicadores e consultas.

| Tela | ID | Ações no contrato |
| --- | --- | --- |
| Visão geral | `overview` | Consulta / visualização |
| Frota | `fleet` | `save`, `remove`, `purge`, `reactivate` |
| Rastreamento | `tracking` | `acknowledge`, `manualRelease`, `guard`, `starterLog`, `starter`, `link`, `revoke`, `history`, `export`, `geofence`, `associate`, `orderHistory`, `searchAlerts`, `telemetryReport` |
| Leituras | `readings` | `save` |
| Abastecimentos | `fuelings` | `correct`, `create` |
| Pneus | `tires` | `save`, `install`, `remove` |
| Documentos | `documents` | `save` |
| Fornecedores | `suppliers` | `save` |
| Viagens e fretes | `freights` | `create`, `dispatch`, `event`, `incident`, `tripExpense`, `complete`, `cancel` |
| Motoristas | `drivers` | `save` |
| Rotas | `freight-routes` | `save` |
| Contratos | `freight-contracts` | `save` |
| Planos preventivos | `preventive-plans` | `create`, `save` |
| Ordens de manutenção | `work-orders` | `create`, `addItem`, `authorize`, `start`, `complete`, `cancel` |
| Agenda | `schedule` | Consulta / visualização |
| Estoque | `inventory` | `receive`, `consume`, `reserve`, `release` |
| Checklists | `checklists` | `save` |
| Operação em campo | `field` | `saveTemplate`, `submit`, `logExecution` |
| Clientes | `customers` | `save` |
| Operadores e ajudantes | `service-team` | `save` |
| Equipamentos | `equipment` | `save`, `inspect` |
| Preventivas de equipamentos | `equipment-plans` | `save`, `perform` |
| OS comerciais | `service-orders` | `create`, `authorize`, `start`, `complete`, `cancel`, `revise`, `attach`, `evidence` |
| Recebíveis de serviços | `receivables` | `settle` |
| Recebíveis de fretes | `freight-receivables` | `settle` |
| Contas a pagar | `payables` | `settle` |
| Indicadores | `analytics` | `query`, `quote` |
| Financeiro | `finance` | `addExpense` |
| Relatórios | `reports` | `csv`, `issue`, `preview`, `emit`, `download`, `saveFavorite`, `removeFavorite`, `dossier`, `saveDossier`, `emitDossier` |
| Importação | `fleet-import` | `preview`, `apply` |
| Configurações | `settings` | `signedDocument`, `account`, `backup`, `restore`, `saveCompany`, `assignDriver` |
| Gestão de frota | `fleet-administration` | `obligation`, `obligationStatus`, `rental`, `rentalStatus`, `measurement`, `receive` |
| Área do motorista | `driver-workspace` | `event` |

## Regras canônicas

- fleet.vehicles é fonte única de km/horímetro; a última OS preventiva concluída vinculada ao plano define o novo marco.
- OS de manutenção concluída projeta custo e consumo de peças uma vez; abastecimento projeta custo a partir de fleet.fuelings. Não duplicar lançamentos.
- Motoristas, fornecedores, pneus e documentos usam os mesmos cadastros operacionais no desktop e acesso móvel pareado.
- OS comercial e frete concluídos são fontes de receitas; baixas parciais não alteram os fatos originais. A agenda considera manutenção, frete e serviços, evitando dupla utilização.
- Configurações, exclusão física, valores e relatórios financeiros exigem as permissões correspondentes. Backend valida autorização independentemente da interface.
- Importação histórica não movimenta estoque nem sobrescreve cadastros; confira [P6](P6-REFINEMENTS.md).
- GPS não altera hodômetro; telemetria independente e opcional. Sem serviço GPS o core permanece operacional.
- Leia [operação em campo e financeiro](V2_FIELD_FINANCE.md) e [integridade](V2_HARDENING.md) para as restrições específicas.

A contagem é de ações do contrato, não certificação de execução em campo. Use QA e evidências do commit para verificar os fluxos.
