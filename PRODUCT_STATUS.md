# Status do produto — ArtiSys Frota + Manutenção

Referência: revisão de código de 17/12/2026. Este arquivo descreve escopo de código, não garante que todo ambiente de cliente esteja homologado.

| Item | Estado |
| --- | --- |
| Produto | fleet-maintenance |
| Banco operacional | artisys-frota-manutencao.sqlite |
| Migrations obrigatórias | frota/001-initial.sql + manutencao/001-initial.sql |
| Contrato | 33 telas / 98 ações em qa/product-contract.json |
| Core | Local-first, nenhuma dependência paga obrigatória |
| Distribuição | Windows x64, Electron/NSIS; acesso móvel LAN e GPS opcionais |

## Escopo presente no código

- Frota, manutenção, abastecimento, pneus, documentos, fornecedores, estoque e checklists.
- Fretes, contratos, rotas, equipe, clientes, equipamentos Munck, preventivas e OS comerciais.
- Importação CSV e XLSX multiabas (veículos, abastecimentos, manutenções históricas e despesas), com prévia e limites documentados.
- Central de relatórios com prévia, favoritos, emissão e exportação PDF/CSV/XLSX; dossiê 360° na ficha do veículo, fotos, indicadores, patrimônio, TCO e comparação com veículos comparáveis.
- Campo, fotos/assinaturas, fila offline limitada, recebíveis de OS/fretes, contas a pagar e indicadores.
- Permissões, arquivamento/reativação, exclusão definitiva administrativa condicionada a vínculos, backup validado e atualização consentida.
- Traccar e PostgreSQL opcionais, QR, posições/histórico, cercas, PMTiles, associação de OS, retenção manual ou agendada por consentimento e gates de GPS separados.

- Gestão de multas, IPVA, seguros e locações com baixas financeiras; área do motorista restrita às viagens atribuídas.
- Histórico de alertas, indicadores de telemetria, cópias externas configuráveis e recuperação coordenada offline.

## Validação e limites

A [matriz funcional](docs/FUNCTIONALITY_MATRIX.md) representa o contrato de código. O resultado atual de CI e as releases devem ser consultados no GitHub; não são inferidos do contrato. A certificação real do banco legado F7/F8, homologação em Android/iOS e reconciliação de planilhas de clientes precisam de evidência específica. Não há emissão fiscal nem garantia de rastreio quando o celular ou a infraestrutura estiver offline. A gestão móvel fora da LAN não é habilitada por padrão.

Os registros de fases anteriores em docs são históricos; o monorepo de origem continua referência de compatibilidade, não a fonte de release atual. Consulte [índice](docs/README.md) e [desenvolvimento](docs/DEVELOPMENT.md).

O [roadmap de código](docs/ROADMAP-CODIGO.md) separa entregas de software e procedimentos operacionais; homologação física não é item desse roadmap.
