/* UI action contracts. These map to existing RPC action names; no second data store. */
export const ACTION_LABELS = Object.freeze({
  save: 'Salvar',
  remove: 'Arquivar veículo',
  purge: 'Excluir definitivamente',
  reactivate: 'Reativar veículo',
  create: 'Criar',
  addItem: 'Adicionar item',
  authorize: 'Autorizar OS',
  start: 'Iniciar OS',
  complete: 'Concluir OS',
  cancel: 'Cancelar OS',
  receive: 'Entrada de estoque',
  consume: 'Saída de estoque',
  reserve: 'Reservar peças',
  release: 'Liberar reserva',
  addExpense: 'Registrar despesa',
  csv: 'Exportar CSV',
  issue: 'Registrar emissão',
  backup: 'Criar cópia local',
  restore: 'Restaurar cópia',
  inspect: 'Registrar inspeção',
  revise: 'Revisar orçamento',
  perform: 'Registrar manutenção',
  settle: 'Registrar recebimento',
  dispatch: 'Iniciar viagem',
  event: 'Atualizar andamento',
  incident: 'Registrar ocorrência',
  tripExpense: 'Despesa da viagem',
  install: 'Instalar pneu',
  removeTire: 'Retirar pneu',
});
export const REPORT_TYPES = [
  { value: 'commercial-margin', label: 'Margem por serviço comercial' },
  { value: 'vehicle-profit', label: 'Resultado por veículo' },
  { value: 'vehicle-cost', label: 'Custos por veículo' },
  { value: 'vehicle-documents', label: 'Documentos da frota' },
  { value: 'freight-margin', label: 'Resultado por viagem/frete' },
  { value: 'maintenance-history', label: 'Histórico de manutenção' },
  { value: 'fuel-consumption', label: 'Abastecimentos e consumo' },
  { value: 'operating-cost', label: 'Custos operacionais por veículo' },
  { value: 'equipment-profit', label: 'Resultado por equipamento' },
  { value: 'vehicle-utilization', label: 'Ocupação observada por veículo' },
];
const f = (key, label, type = 'text', extra = {}) => ({ key, label, type, ...extra });
const choice = (key, label, options, extra = {}) => f(key, label, 'select', { options, ...extra });
const assetChoice = (vehicles) =>
  choice(
    'assetId',
    'Veículo',
    vehicles.map((v) => ({ value: v.assetId, label: (v.plate || v.assetId) + ' · ' + v.assetId })),
    { required: true },
  );
const money = (key, label, extra = {}) => f(key, label, 'money', { min: 0, ...extra });
const num = (key, label, extra = {}) => f(key, label, 'number', { min: 0, ...extra });
const triggerTypes = [
  { value: 'odometer', label: 'Quilometragem (km)' },
  { value: 'hourmeter', label: 'Horímetro (h)' },
  { value: 'calendar-days', label: 'Dias corridos' },
];
export function getActionFields(
  screen,
  action,
  {
    selected = null,
    vehicles = [],
    drivers = [],
    routes = [],
    contracts = [],
    plans = [],
    suppliers = [],
    customers = [],
    equipment = [],
    serviceTeam = [],
    backups = [],
  } = {},
) {
  const vehicle = assetChoice(vehicles);
  const billFields = [
    choice(
      'billingMode',
      'Modalidade de cobrança',
      [
        { value: 'fixed', label: 'Valor fechado' },
        { value: 'hour', label: 'Por hora' },
        { value: 'day', label: 'Por diária' },
        { value: 'km', label: 'Por km' },
      ],
      {
        required: true,
        help: 'Valor fechado: preço único. Por hora, diária ou km: o valor final é recalculado na conclusão com o que foi realmente executado.',
      },
    ),
    money('rateMinor', 'Valor (R$)', {
      required: true,
      min: 0.01,
      help: 'No valor fechado, é o preço total. Nas outras modalidades, é o preço de cada hora, diária ou km.',
    }),
    num('estimatedUnits', 'Quantidade prevista', {
      required: true,
      min: 0.01,
      showIf: (d) => d.billingMode && d.billingMode !== 'fixed',
      help: 'Horas, diárias ou km previstos. Serve só para o orçamento; na conclusão você informa o realizado.',
    }),
  ];
  if (screen === 'service-orders' && action === 'revise') return billFields;
  if (screen === 'equipment-plans' && action === 'save')
    return [
      f('id', 'Código', 'text', { required: true, readOnly: !!selected }),
      choice(
        'equipmentId',
        'Equipamento',
        equipment.map((x) => ({ value: x.id, label: x.name + ' · ' + x.assetId })),
        { required: true },
      ),
      f('name', 'Descrição da preventiva', 'text', { required: true }),
      choice(
        'metric',
        'Critério',
        [
          { value: 'hourmeter', label: 'Horímetro' },
          { value: 'calendar-days', label: 'Dias corridos' },
        ],
        { required: true },
      ),
      num('interval', 'Intervalo', { required: true, min: 0.01 }),
      num('warningLead', 'Avisar com antecedência (mesma unidade)'),
    ];
  if (screen === 'equipment-plans' && action === 'perform')
    return [
      f('notes', 'Serviço executado', 'textarea', { required: true }),
      money('costMinor', 'Custo (R$)', { required: true }),
    ];
  if (screen === 'service-team' && action === 'save')
    return [
      f('id', 'Código', 'text', { required: true, readOnly: !!selected }),
      f('name', 'Nome', 'text', { required: true }),
      choice(
        'role',
        'Função',
        [
          { value: 'operator', label: 'Operador' },
          { value: 'helper', label: 'Ajudante' },
          { value: 'both', label: 'Ambas' },
        ],
        { required: true },
      ),
      f('phone', 'Telefone'),
      f('qualification', 'Qualificação'),
      f('qualificationExpiresAt', 'Validade da qualificação', 'date'),
      choice('active', 'Ativo', [
        { value: 'yes', label: 'Sim' },
        { value: 'no', label: 'Não' },
      ]),
    ];
  if (screen === 'equipment' && action === 'inspect')
    return [
      choice(
        'result',
        'Resultado',
        [
          { value: 'ok', label: 'Aprovado' },
          { value: 'attention', label: 'Atenção' },
          { value: 'blocked', label: 'Bloqueado' },
        ],
        { required: true },
      ),
      f('performedAt', 'Data da inspeção', 'date', { required: true }),
      f('inspectionDue', 'Próxima inspeção', 'date', { required: true }),
      f('inspector', 'Responsável', 'text', { required: true }),
      f('notes', 'Observações', 'textarea', { required: true }),
    ];
  if (screen === 'customers' && action === 'save')
    return [
      f('id', 'Código', 'text', { required: true, readOnly: !!selected }),
      f('name', 'Nome ou razão social', 'text', { required: true }),
      f('taxId', 'CPF/CNPJ'),
      f('phone', 'Telefone'),
      f('email', 'E-mail'),
      f('address', 'Endereço'),
    ];
  if (screen === 'equipment' && action === 'save')
    return [
      f('id', 'Código', 'text', { required: true, readOnly: !!selected }),
      vehicle,
      f('name', 'Nome', 'text', { required: true }),
      f('serialNumber', 'Número de série', 'text', { required: true }),
      f('manufacturer', 'Fabricante'),
      f('model', 'Modelo'),
      num('capacityKg', 'Capacidade (kg)'),
      num('reachM', 'Alcance (m)'),
      num('hourmeter', 'Horímetro (h)', {
        help: 'Horas de uso do motor ou do equipamento. Usado nas revisões por horímetro.',
      }),
      f('inspectionDue', 'Próxima inspeção', 'date'),
      f('notes', 'Observações', 'textarea'),
    ];
  if (screen === 'service-orders' && action === 'create')
    return [
      choice(
        'customerId',
        'Cliente',
        customers.map((x) => ({ value: x.id, label: x.name + ' · ' + x.id })),
        { required: true },
      ),
      vehicle,
      choice('equipmentId', 'Equipamento (opcional)', [
        { value: '', label: 'Sem equipamento' },
        ...equipment.map((x) => ({ value: x.id, label: x.name + ' · ' + x.assetId })),
      ]),
      f('description', 'Serviço', 'textarea', { required: true }),
      f('address', 'Endereço da execução', 'text', { required: true }),
      choice('operatorId', 'Operador cadastrado (opcional)', [
        { value: '', label: 'Informar nome abaixo' },
        ...serviceTeam
          .filter((x) => x.active && x.role !== 'helper')
          .map((x) => ({ value: x.id, label: x.name + ' · ' + x.id })),
      ]),
      f('operator', 'Nome do operador (se não cadastrado)'),
      f('helperIds', 'Códigos dos ajudantes (separados por vírgula)'),
      f('helpers', 'Nomes dos ajudantes não cadastrados'),
      f('scheduledAt', 'Início previsto', 'datetime-local', { required: true }),
      f('scheduledEnd', 'Fim previsto', 'datetime-local', { required: true }),
      ...billFields,
    ];
  if (screen === 'service-orders' && action === 'complete')
    return [
      num('workedHours', 'Horas trabalhadas', {
        required: true,
        min: 0.01,
        help: 'Horas efetivamente trabalhadas no cliente. Na cobrança por hora, definem o valor final.',
      }),
      ...(['day', 'km'].includes(selected?.payload?.billingMode)
        ? [num('actualUnits', 'Quantidade faturável (diárias ou km)', { required: true, min: 0.01 })]
        : []),
      money('actualCostMinor', 'Custo direto (R$)', {
        required: true,
        help: 'Gastos só deste serviço, como pedágio ou diária de ajudante. Não repita combustível ou manutenção já lançados: eles entram no resultado do caminhão por conta própria.',
      }),
      f('dueDate', 'Vencimento', 'date', { required: true }),
      f('executionNotes', 'Relato de execução', 'textarea'),
      f('proofRef', 'Referência do comprovante'),
    ];
  if (screen === 'service-orders' && action === 'cancel')
    return [f('reason', 'Motivo', 'textarea', { required: true })];
  if (screen === 'payables' && action === 'settle')
    return [money('amountMinor', 'Valor pago (R$)', { required: true, min: 0.01 })];
  if (['receivables', 'freight-receivables'].includes(screen) && action === 'settle')
    return [
      money('amountMinor', 'Valor recebido (R$)', {
        required: true,
        min: 0.01,
        help: 'Pode ser parcial. O saldo continua em aberto até ser quitado.',
      }),
    ];
  if (screen === 'fleet' && action === 'purge')
    return [
      f('confirmation', 'Digite o código do veículo para confirmar a exclusão definitiva', 'text', { required: true }),
    ];
  if (screen === 'fleet' && action === 'save')
    return [
      f('assetId', 'Código interno', 'text', { required: true, readOnly: !!selected, placeholder: 'Ex.: CAM-001' }),
      f('plate', 'Placa', 'text', { required: true, placeholder: 'ABC1D23' }),
      f('manufacturer', 'Fabricante'),
      f('model', 'Modelo'),
      num('year', 'Ano'),
      f('renavam', 'RENAVAM'),
      num('odometer', 'Quilometragem (km)'),
      num('hourmeter', 'Horímetro (h)'),
    ];
  if (screen === 'readings' && action === 'save')
    return [
      num('odometer', 'Quilometragem atual (km)', { help: 'Preencha somente se fez a leitura.' }),
      num('hourmeter', 'Horímetro atual (h)', { help: 'Preencha somente se fez a leitura.' }),
    ];
  if (screen === 'preventive-plans' && ['create', 'save'].includes(action))
    return [
      vehicle,
      f('name', 'Nome do plano', 'text', { required: true, placeholder: 'Ex.: Troca de óleo' }),
      choice('trigger.metric', 'Critério', triggerTypes, {
        required: true,
        help: 'Quilometragem para itens do motor e rodagem, horímetro para o equipamento munck, dias corridos para itens com prazo.',
      }),
      num('trigger.interval', 'Intervalo de manutenção', {
        required: true,
        min: 0.001,
        help: 'De quanto em quanto a revisão se repete, na unidade do critério: km, horas ou dias.',
      }),
      num('metadata.warningLead', 'Avisar com antecedência (mesma unidade do intervalo)'),
      f('trigger.baseline', 'Leitura ou data inicial', 'baseline', {
        required: true,
        help: 'Km, horímetro ou data da última vez que esta revisão foi feita. A próxima é contada a partir daqui.',
      }),
    ];
  if (screen === 'work-orders' && action === 'create')
    return [
      vehicle,
      choice('type', 'Tipo', [
        { value: 'preventive', label: 'Preventiva' },
        { value: 'corrective', label: 'Corretiva' },
      ]),
      f('title', 'Título da OS', 'text', { required: true, placeholder: 'Ex.: Revisão dos freios' }),
      choice('priority', 'Prioridade', [
        { value: 'normal', label: 'Normal' },
        { value: 'high', label: 'Alta' },
        { value: 'urgent', label: 'Urgente' },
      ]),
      f('reportedIssue', 'Descrição do serviço', 'textarea', { required: false }),
      choice('sourceRef', 'Plano preventivo (para OS preventiva)', [
        { value: '', label: 'Não vincular (OS corretiva)' },
        ...plans.map((p) => ({ value: p.id, label: p.name + ' · ' + p.assetId })),
      ]),
    ];
  if (screen === 'work-orders' && action === 'addItem')
    return [
      choice('item.type', 'Tipo de item', [
        { value: 'part', label: 'Peça' },
        { value: 'service', label: 'Serviço' },
      ]),
      f('item.sku', 'Código da peça (SKU) — para peças', 'text'),
      f('item.description', 'Descrição', 'text', { required: true }),
      num('item.quantity', 'Quantidade', { required: true, min: 0.001 }),
      money('item.unitCostMinor', 'Custo unitário (R$)'),
    ];
  if (screen === 'work-orders' && action === 'authorize')
    return [f('authorizedByPartyId', 'Responsável pela autorização', 'text', { required: true })];
  if (screen === 'work-orders' && action === 'start')
    return [f('technicianPartyId', 'Técnico responsável', 'text', { required: true })];
  if (screen === 'work-orders' && action === 'complete')
    return [f('notes', 'Observações da conclusão', 'textarea'), num('meterReading', 'Leitura final (opcional)')];
  if (['work-orders', 'freights', 'service-orders'].includes(screen) && action === 'cancel')
    return [f('reason', 'Motivo do cancelamento', 'textarea', { required: true })];
  if (screen === 'inventory' && ['receive', 'consume', 'reserve', 'release'].includes(action))
    return [
      f('sku', 'Código da peça (SKU)', 'text', { required: true }),
      num('quantity', 'Quantidade', { required: true, min: 0.001 }),
    ];
  if (screen === 'checklists' && action === 'save')
    return [
      vehicle,
      f('title', 'Título da inspeção', 'text', { required: true }),
      choice('status', 'Situação', [
        { value: 'pending', label: 'Pendente' },
        { value: 'ok', label: 'Concluída' },
        { value: 'attention', label: 'Precisa de atenção' },
      ]),
      f('notes', 'Observações', 'textarea'),
    ];
  if (screen === 'finance' && action === 'addExpense')
    return [
      vehicle,
      money('amountMinor', 'Valor (R$)', { required: true, min: 0.01 }),
      choice('category', 'Categoria', [
        { value: 'maintenance', label: 'Manutenção' },
        { value: 'fuel', label: 'Combustível' },
        { value: 'parts', label: 'Peças' },
        { value: 'other', label: 'Outros' },
      ]),
      f('description', 'Descrição', 'text', { required: true }),
      f('occurredAt', 'Data da despesa', 'date'),
      f('dueDate', 'Vencimento (opcional)', 'date'),
      f('paymentDate', 'Data do pagamento (se pago)', 'date'),
      choice('paymentMethod', 'Forma de pagamento', [
        { value: '', label: 'Não informado' },
        { value: 'pix', label: 'Pix' },
        { value: 'dinheiro', label: 'Dinheiro' },
        { value: 'cartao', label: 'Cartão' },
        { value: 'boleto', label: 'Boleto' },
        { value: 'transferencia', label: 'Transferência' },
        { value: 'outro', label: 'Outro' },
      ]),
    ];
  if (screen === 'reports' && ['csv', 'issue'].includes(action))
    return [
      choice('type', 'Relatório', REPORT_TYPES),
      choice('assetId', 'Veículo', [
        { value: '', label: 'Todos' },
        ...vehicles.map((v) => ({ value: v.assetId, label: v.plate + ' · ' + v.assetId })),
      ]),
      f('from', 'De (opcional)', 'date'),
      f('to', 'Até (opcional)', 'date'),
    ];
  if (screen === 'drivers' && action === 'save')
    return [
      f('partyId', 'Código do motorista', 'text', { required: true, readOnly: !!selected }),
      f('licenseNumber', 'Número da CNH', 'text', { required: true }),
      choice(
        'licenseCategory',
        'Categoria',
        [
          { value: 'A', label: 'A' },
          { value: 'B', label: 'B' },
          { value: 'C', label: 'C' },
          { value: 'D', label: 'D' },
          { value: 'E', label: 'E' },
        ],
        { required: true },
      ),
      f('licenseExpiresAt', 'Validade da CNH', 'date', { required: true }),
      choice('status', 'Situação', [
        { value: 'active', label: 'Ativo' },
        { value: 'inactive', label: 'Inativo' },
      ]),
    ];
  if (screen === 'freight-routes' && action === 'save')
    return [
      f('id', 'Código da rota', 'text', { required: true, readOnly: !!selected }),
      f('origin', 'Origem', 'text', { required: true }),
      f('destination', 'Destino', 'text', { required: true }),
      num('distanceKm', 'Distância (km)', { required: true }),
      money('tollEstimateMinor', 'Pedágio estimado (R$)'),
    ];
  if (screen === 'freight-contracts' && action === 'save')
    return [
      f('id', 'Código do contrato', 'text', { required: true, readOnly: !!selected }),
      f('customerPartyId', 'Código do cliente', 'text', { required: true }),
      choice(
        'rateType',
        'Tipo de tarifa',
        [
          { value: 'fixed', label: 'Valor fixo' },
          { value: 'per-km', label: 'Por km' },
          { value: 'per-ton', label: 'Por tonelada' },
        ],
        { required: true },
      ),
      money('rateMinor', 'Valor da tarifa (R$)', { required: true, min: 0.01 }),
    ];
  if (screen === 'freights' && action === 'create')
    return [
      f('customerPartyId', 'Código do cliente', 'text', { required: true }),
      f('origin', 'Origem', 'text', { required: true }),
      f('destination', 'Destino', 'text', { required: true }),
      f('cargoDescription', 'Descrição da carga', 'textarea', { required: true }),
      choice('routeId', 'Rota cadastrada (opcional)', [
        { value: '', label: 'Sem rota' },
        ...routes.map((x) => ({ value: x.id, label: x.origin + ' → ' + x.destination })),
      ]),
      choice('contractId', 'Contrato (opcional)', [
        { value: '', label: 'Sem contrato' },
        ...contracts.map((x) => ({ value: x.id, label: x.id + ' · ' + x.customerPartyId })),
      ]),
      num('weightKg', 'Peso (kg) para tarifa por tonelada'),
      money('priceMinor', 'Valor do frete (R$) — opcional se houver contrato'),
    ];
  if (screen === 'freights' && action === 'dispatch')
    return [
      choice(
        'vehicleAssetId',
        'Veículo da frota',
        vehicles.map((v) => ({ value: v.assetId, label: (v.plate || v.assetId) + ' · ' + v.assetId })),
        { required: true },
      ),
      choice(
        'driverPartyId',
        'Motorista cadastrado',
        drivers
          .filter((x) => x.status !== 'inactive')
          .map((v) => ({ value: v.partyId, label: v.partyId + ' · CNH ' + v.licenseNumber })),
        { required: true },
      ),
      num('odometerStart', 'Quilometragem de saída', { required: true }),
    ];
  if (screen === 'freights' && action === 'event')
    return [
      choice(
        'status',
        'Etapa da viagem',
        [
          { value: 'loading', label: 'Carregamento' },
          { value: 'in-transit', label: 'Em trânsito' },
          { value: 'delivered', label: 'Entregue' },
        ],
        { required: true },
      ),
      f('location', 'Local (opcional)', 'text'),
      f('notes', 'Observações', 'textarea'),
    ];
  if (screen === 'freights' && action === 'incident')
    return [
      f('type', 'Tipo de ocorrência', 'text', { required: true }),
      f('description', 'Descrição', 'textarea', { required: true }),
      money('costMinor', 'Custo estimado (R$)'),
    ];
  if (screen === 'freights' && action === 'tripExpense')
    return [
      choice(
        'category',
        'Categoria',
        [
          { value: 'fuel', label: 'Combustível' },
          { value: 'toll', label: 'Pedágio' },
          { value: 'food', label: 'Alimentação' },
          { value: 'maintenance', label: 'Manutenção' },
          { value: 'other', label: 'Outros' },
        ],
        { required: true },
      ),
      f('description', 'Descrição da despesa', 'text', { required: true }),
      money('amountMinor', 'Valor (R$)', { required: true, min: 0.01 }),
    ];
  if (screen === 'freights' && action === 'complete')
    return [
      num('odometerEnd', 'Quilometragem de chegada', { required: true }),
      f('proofDocumentRef', 'Referência do comprovante de entrega', 'text'),
      f('dueDate', 'Vencimento (opcional)', 'date'),
    ];
  if (screen === 'freights' && action === 'cancel')
    return [f('reason', 'Motivo do cancelamento', 'textarea', { required: true })];
  if (screen === 'suppliers' && action === 'save')
    return [
      f('partyId', 'Código do fornecedor', 'text', { required: true, readOnly: !!selected }),
      f('name', 'Nome comercial', 'text', { required: true }),
      f('categories', 'Categorias (separadas por vírgulas)', 'text', { placeholder: 'Combustível, Peças' }),
    ];
  if (screen === 'documents' && action === 'save')
    return [
      f('id', 'Código do documento', 'text', { required: true, readOnly: !!selected }),
      vehicle,
      f('type', 'Tipo', 'text', { required: true, placeholder: 'Licenciamento' }),
      f('number', 'Número', 'text', { required: true }),
      f('expiresAt', 'Validade', 'date', { required: true }),
    ];
  if (screen === 'tires' && action === 'save')
    return [
      f('id', 'Código do pneu', 'text', { required: true, readOnly: !!selected }),
      f('serialNumber', 'Número de série', 'text', { required: true }),
    ];
  if (screen === 'tires' && action === 'install')
    return [
      vehicle,
      f('position', 'Posição', 'text', { required: true, placeholder: 'DD, DE...' }),
      num('odometer', 'KM da instalação', { required: true }),
    ];
  if (screen === 'tires' && action === 'remove')
    return [
      num('odometer', 'KM da retirada', { required: true }),
      choice(
        'reason',
        'Motivo',
        [
          { value: 'rotation', label: 'Rodízio' },
          { value: 'wear', label: 'Desgaste' },
          { value: 'damage', label: 'Avaria' },
        ],
        { required: true },
      ),
    ];
  if (screen === 'fuelings' && action === 'create')
    return [
      vehicle,
      choice('supplierPartyId', 'Fornecedor (opcional)', [
        { value: '', label: 'Sem fornecedor' },
        ...suppliers.map((v) => ({ value: v.partyId, label: v.name || v.partyId })),
      ]),
      choice('driverPartyId', 'Motorista (opcional)', [
        { value: '', label: 'Sem motorista' },
        ...drivers.map((d) => ({ value: d.partyId, label: d.name || d.partyId })),
      ]),
      choice(
        'fuelType',
        'Combustível',
        [
          { value: 'diesel', label: 'Diesel' },
          { value: 'diesel-s10', label: 'Diesel S10' },
          { value: 'gasoline', label: 'Gasolina' },
          { value: 'ethanol', label: 'Etanol' },
          { value: 'other', label: 'Outro' },
        ],
        { required: true },
      ),
      choice('fullTank', 'Tanque cheio?', [
        { value: 'no', label: 'Não informado / parcial' },
        { value: 'yes', label: 'Sim' },
      ]),
      f('receiptRef', 'Referência do comprovante'),
      num('liters', 'Litros', { required: true, min: 0.001 }),
      money('unitPriceMinor', 'Preço por litro (R$)', { required: true, min: 0.01 }),
      num('odometer', 'KM no abastecimento', { required: true }),
      f('occurredAt', 'Data do abastecimento', 'date', { required: true }),
    ];
  if (screen === 'settings' && action === 'restore')
    return [
      choice(
        'id',
        'Cópia que será restaurada',
        backups.map((b) => ({ value: b.id, label: b.id + ' · ' + new Date(b.createdAt).toLocaleString('pt-BR') })),
        { required: true },
      ),
    ];
  return [];
}
const getPath = (object, path) => path.split('.').reduce((value, part) => value?.[part], object);
function setPath(object, path, value) {
  const parts = path.split('.');
  let parent = object;
  for (const part of parts.slice(0, -1)) parent = parent[part] ??= {};
  parent[parts[parts.length - 1]] = value;
}
export function defaultDraft(fields, selected = null) {
  const draft = {};
  for (const field of fields) {
    let value = getPath(selected?.payload ?? selected ?? {}, field.key);
    if (field.key === 'active' && typeof value === 'boolean') value = value ? 'yes' : 'no';
    if (field.type === 'money' && value != null) value = Number(value) / 100;
    if (field.type === 'date' && value) value = String(value).slice(0, 10);
    if (field.type === 'datetime-local' && value) {
      const d = new Date(value);
      if (Number.isFinite(d.getTime()))
        value = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    }
    if (field.type === 'baseline' && typeof value === 'string') value = value.slice(0, 10);
    draft[field.key] = value == null ? (field.options?.[0]?.value ?? '') : String(value);
  }
  if ('billingMode' in draft && draft.billingMode === 'fixed' && !draft.estimatedUnits) draft.estimatedUnits = '1';
  return draft;
}
export function buildActionInput(
  screen,
  action,
  fields,
  draft,
  { selected = null, uuid = () => crypto.randomUUID() } = {},
) {
  const payload = {};
  const raw = (key) => draft[key];
  for (const field of fields) {
    const input = String(raw(field.key) ?? '').trim();
    if (field.required && !input) throw new Error('Preencha ' + field.label + '.');
    if (!input && !field.required) continue;
    let value = input;
    if (field.type === 'number' || field.type === 'money' || field.type === 'baseline') {
      if (field.type === 'baseline' && draft['trigger.metric'] === 'calendar-days') {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(input)) throw new Error('Informe a data inicial.');
        value = new Date(input + 'T12:00:00').toISOString();
      } else {
        value = Number(input.replace(',', '.'));
        if (!Number.isFinite(value) || value < (field.min ?? 0))
          throw new Error('Confira o valor de ' + field.label + '.');
        if (field.type === 'money') value = Math.round(value * 100);
      }
    }
    if (field.type === 'date') value = new Date(input + 'T12:00:00').toISOString();
    if (field.type === 'datetime-local') value = new Date(input).toISOString();
    setPath(payload, field.key, value);
  }
  const existing = selected?.payload ?? selected ?? null;
  if (screen === 'service-orders') payload.id = action === 'create' ? uuid() : existing?.id;
  if (['receivables', 'freight-receivables', 'payables'].includes(screen)) payload.id = existing?.id;
  if (screen === 'payables') payload.paymentId = uuid();
  if ((screen === 'equipment-plans' && action === 'perform') || (screen === 'equipment' && action === 'inspect'))
    payload.id = existing?.id;
  if (
    selected?.version != null &&
    ['customers', 'service-team', 'equipment', 'equipment-plans', 'service-orders', 'receivables'].includes(screen) &&
    action !== 'create'
  )
    payload.expectedVersion = selected.version;
  if (
    action === 'save' &&
    existing &&
    [
      'fleet',
      'preventive-plans',
      'checklists',
      'drivers',
      'freight-routes',
      'freight-contracts',
      'tires',
      'documents',
      'suppliers',
    ].includes(screen)
  ) {
    if (screen === 'fleet') payload.assetId = existing.assetId;
    else if (screen === 'drivers') payload.partyId = existing.partyId;
    else if (screen === 'preventive-plans') payload.id = existing.id;
    else payload.id = existing.id;
  }
  if (
    (screen === 'preventive-plans' && action === 'create') ||
    (screen === 'work-orders' && action === 'create') ||
    (screen === 'freights' && action === 'create') ||
    (screen === 'fuelings' && action === 'create') ||
    (screen === 'finance' && action === 'addExpense') ||
    (screen === 'checklists' && action === 'save' && !existing)
  )
    payload.id = uuid();
  if (screen === 'suppliers' && action === 'save')
    payload.categories = String(draft.categories ?? '')
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean);
  if (screen === 'freights' && action === 'tripExpense') payload.expenseId = uuid();
  if (screen === 'freights' && action === 'incident') payload.incidentId = uuid();
  if (screen === 'work-orders' && action === 'addItem') {
    payload.item.id = uuid();
  }
  if (
    (screen === 'work-orders' && action !== 'create') ||
    (screen === 'fleet' && action === 'remove') ||
    (screen === 'readings' && action === 'save')
  )
    payload.id = existing?.id ?? existing?.assetId;
  if (screen === 'readings' && action === 'save') payload.assetId = existing?.assetId;
  if (screen === 'work-orders' && action !== 'create') payload.id = existing?.id;
  if (screen === 'freights' && action !== 'create') payload.id = existing?.id;
  if (screen === 'tires' && ['install', 'remove'].includes(action)) payload.id = existing?.id;
  if (
    selected?.version != null &&
    [
      'save',
      'remove',
      'addItem',
      'authorize',
      'start',
      'complete',
      'cancel',
      'dispatch',
      'event',
      'incident',
      'tripExpense',
      'install',
    ].includes(action)
  )
    payload.expectedVersion = selected.version;
  if (screen === 'work-orders' && action === 'complete' && !raw('meterReading')) delete payload.meterReading;
  if (screen === 'fleet' && ['remove', 'purge', 'reactivate'].includes(action))
    return { ...payload, id: existing.assetId, expectedVersion: selected.version };
  return payload;
}
export function allowedActions(screen, selected = null, { backups = [], roles = [] } = {}) {
  const p = selected?.payload ?? selected;
  if (screen === 'equipment-plans') return p ? ['save', 'perform'] : ['save'];
  if (screen === 'equipment') return p ? ['save', 'inspect'] : ['save'];
  if (['customers', 'service-team'].includes(screen)) return ['save'];
  if (['receivables', 'freight-receivables', 'payables'].includes(screen))
    return p && p.balanceMinor > 0 ? ['settle'] : [];
  if (screen === 'service-orders')
    return !p
      ? ['create']
      : [
          'create',
          ...(p.status === 'draft'
            ? ['revise', 'authorize', 'cancel']
            : p.status === 'authorized'
              ? ['start', 'cancel']
              : p.status === 'in-progress'
                ? ['complete', 'cancel']
                : []),
        ];
  if (screen === 'fleet')
    return p
      ? [
          'save',
          ...(roles.includes('admin') || roles.includes('fleet-manager')
            ? [p.archivedAt ? 'reactivate' : 'remove']
            : []),
          ...(roles.includes('admin') ? ['purge'] : []),
        ]
      : ['save'];
  if (screen === 'readings') return p ? ['save'] : [];
  if (screen === 'preventive-plans') return p ? ['create', 'save'] : ['create'];
  if (screen === 'work-orders') {
    if (!p) return ['create'];
    const s = p.status;
    return [
      'create',
      ...(s === 'draft' || s === 'authorized' ? ['addItem'] : []),
      ...(s === 'draft' ? ['authorize'] : []),
      ...(s === 'authorized' ? ['start'] : []),
      ...(s === 'in-progress' ? ['complete'] : []),
      ...(!['completed', 'cancelled'].includes(s) ? ['cancel'] : []),
    ];
  }
  if (screen === 'tires') return !p ? ['save'] : ['save', ...(p.status === 'installed' ? ['remove'] : ['install'])];
  if (screen === 'fuelings') return ['create'];
  if (['documents', 'suppliers'].includes(screen)) return ['save'];
  if (screen === 'freights')
    return !p
      ? ['create']
      : [
          'create',
          ...(p.status === 'planned' ? ['dispatch', 'cancel'] : []),
          ...(p.status === 'in-transit' ? ['event', 'incident', 'tripExpense', 'complete', 'cancel'] : []),
          ...(p.status === 'completed' ? ['incident', 'tripExpense'] : []),
        ];
  if (['drivers', 'freight-routes', 'freight-contracts'].includes(screen)) return ['save'];
  if (screen === 'inventory') return ['receive', 'consume', 'reserve', 'release'];
  if (screen === 'checklists') return p?.fieldInspection ? [] : ['save'];
  if (screen === 'finance') return ['addExpense'];
  if (screen === 'reports') return ['csv', 'issue'];
  if (screen === 'settings') return backups.length ? ['backup', 'restore'] : ['backup'];
  return [];
}
export const isDestructive = (screen, action) =>
  action === 'purge' ||
  action === 'remove' ||
  action === 'restore' ||
  (['work-orders', 'freights', 'service-orders'].includes(screen) && action === 'cancel');
