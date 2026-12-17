import { readableRef } from '../src/ux-performance.js';
import { ACTION_LABELS } from './action-model.mjs';
import { PRIMARY_LABELS } from './ux.jsx';

// Rótulos, colunas e formatação das telas de registros.
export const unwrap = (r) => r?.payload ?? r;
export const getRows = (screen, data) => {
  if (screen === 'inventory')
    return Object.values(data?.state ?? {}).map((v) => ({ payload: v, id: v.sku, version: data?.version }));
  if (screen === 'reports') return data?.issued ?? [];
  if (screen === 'settings') return (data?.backups ?? []).map((v) => ({ payload: v, id: v.id }));
  return data?.rows ?? [];
};
export const recordId = (r) => String(unwrap(r)?.id ?? unwrap(r)?.assetId ?? unwrap(r)?.sku ?? r?.id ?? '');
export const shortDate = (v) => {
  if (!v) return '—';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleDateString('pt-BR');
};
export const brl = (v) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(v ?? 0) / 100);
export const numeric = (v) => new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 }).format(Number(v ?? 0));
export const screenHelp = {
  'service-team': 'Cadastre operadores e ajudantes para vincular aos serviços.',
  'equipment-plans': 'Planeje e registre manutenções pelo horímetro ou calendário do equipamento.',
  'fleet-import': 'Importe veículos, abastecimentos e manutenção via XLSX ou CSV, sem sobrescrever cadastros.',
  customers: 'Cadastro dos clientes atendidos.',
  equipment: 'Controle dos equipamentos hidráulicos vinculados à frota.',
  'service-orders': 'Organize serviços externos, operadores, horários e custos.',
  field: 'Execute checklists e registre atividades mesmo com conexão instável.',
  analytics: 'Consulte os resultados e calcule preços com margem mínima.',
  payables: 'Registre pagamentos parciais ou integrais das despesas.',
  'freight-receivables': 'Recebimentos dos fretes concluídos.',
  receivables: 'Controle os recebimentos das ordens comerciais concluídas.',
  overview: 'Acompanhe os principais números, pendências e custos da operação.',
  tracking: 'Acompanhe os celulares vinculados aos veículos e consulte os trajetos.',
  fleet: 'Consulte, cadastre e atualize os veículos e máquinas da frota.',
  readings: 'Registre quilometragem e horímetro sem perder o histórico de versão do veículo.',
  fuelings: 'Registre cada abastecimento, custo e quilometragem da frota.',
  tires: 'Acompanhe a instalação, retirada e vida útil dos pneus.',
  documents: 'Controle documentos dos veículos e suas datas de validade.',
  suppliers: 'Cadastre fornecedores da operação, oficinas e postos.',
  freights: 'Planeje, despache e conclua fretes com despesas e resultado por viagem.',
  drivers: 'Cadastre motoristas vinculados à mesma base da frota.',
  'freight-routes': 'Cadastre trechos e distâncias para precificar os fretes.',
  'freight-contracts': 'Defina tarifas fixas, por km ou tonelada para clientes.',
  'preventive-plans': 'Defina intervalos de manutenção por veículo e acompanhe os vencimentos.',
  'work-orders': 'Acompanhe cada OS da abertura até a conclusão, com etapas e responsáveis.',
  schedule: 'Ordens abertas organizadas para orientar o planejamento.',
  inventory: 'Controle entradas, saídas e reservas de peças.',
  checklists: 'Registre inspeções de segurança e observações por veículo.',
  finance: 'Registre despesas e acompanhe o valor associado a cada veículo.',
  reports: 'Exporte informações diretamente dos dados salvos no sistema.',
  settings: 'Gerencie cópias de segurança locais com indicação do que será restaurado.',
};
export const columns = {
  'service-team': [
    ['id', 'Código'],
    ['name', 'Nome'],
    ['role', 'Função'],
    ['qualification', 'Qualificação'],
    ['qualificationExpiresAt', 'Validade'],
    ['active', 'Ativo'],
  ],
  'equipment-plans': [
    ['id', 'Código'],
    ['equipmentId', 'Equipamento'],
    ['name', 'Plano'],
    ['interval', 'Intervalo'],
    ['next', 'Próximo marco'],
    ['state', 'Situação'],
    ['remaining', 'Restante'],
  ],
  customers: [
    ['id', 'Código'],
    ['name', 'Cliente'],
    ['taxId', 'CPF/CNPJ'],
    ['phone', 'Telefone'],
  ],
  equipment: [
    ['id', 'Código'],
    ['assetId', 'Veículo'],
    ['name', 'Equipamento'],
    ['serialNumber', 'Série'],
    ['hourmeter', 'Horas'],
    ['inspectionStatus', 'Inspeção'],
    ['inspectionDue', 'Próxima inspeção'],
  ],
  'service-orders': [
    ['id', 'OS'],
    ['customerId', 'Cliente'],
    ['assetId', 'Veículo'],
    ['description', 'Serviço'],
    ['scheduledAt', 'Início previsto'],
    ['status', 'Situação'],
    ['priceMinor', 'Valor'],
  ],
  receivables: [
    ['id', 'OS'],
    ['customerId', 'Cliente'],
    ['amountMinor', 'Valor'],
    ['settledMinor', 'Recebido'],
    ['balanceMinor', 'Saldo'],
    ['marginMinor', 'Margem direta'],
    ['dueDate', 'Vencimento'],
  ],
  fleet: [
    ['assetId', 'Código'],
    ['archivedAt', 'Arquivamento'],
    ['plate', 'Placa'],
    ['manufacturer', 'Fabricante'],
    ['model', 'Modelo'],
    ['year', 'Ano'],
    ['odometer', 'KM'],
    ['hourmeter', 'Horas'],
  ],
  readings: [
    ['assetId', 'Código'],
    ['plate', 'Placa'],
    ['odometer', 'KM'],
    ['hourmeter', 'Horas'],
    ['lastReadingAt', 'Última leitura'],
  ],
  fuelings: [
    ['occurredAt', 'Data'],
    ['assetId', 'Veículo'],
    ['driverPartyId', 'Motorista'],
    ['fuelType', 'Combustível'],
    ['liters', 'Litros'],
    ['unitPriceMinor', 'R$/L'],
    ['totalMinor', 'Total'],
    ['odometer', 'KM'],
  ],
  tires: [
    ['id', 'Pneu'],
    ['serialNumber', 'Série'],
    ['assetId', 'Veículo'],
    ['position', 'Posição'],
    ['status', 'Situação'],
  ],
  documents: [
    ['id', 'Documento'],
    ['assetId', 'Veículo'],
    ['type', 'Tipo'],
    ['number', 'Número'],
    ['expiresAt', 'Validade'],
  ],
  suppliers: [
    ['partyId', 'Fornecedor'],
    ['name', 'Nome'],
    ['categories', 'Categorias'],
  ],
  freights: [
    ['id', 'Frete'],
    ['origin', 'Origem'],
    ['destination', 'Destino'],
    ['vehicleAssetId', 'Veículo'],
    ['status', 'Situação'],
    ['priceMinor', 'Receita prevista'],
    ['expenseMinor', 'Despesas'],
    ['marginMinor', 'Resultado estimado'],
  ],
  drivers: [
    ['partyId', 'Motorista'],
    ['licenseNumber', 'CNH'],
    ['licenseCategory', 'Categoria'],
    ['licenseExpiresAt', 'Validade'],
    ['status', 'Situação'],
  ],
  'freight-routes': [
    ['id', 'Rota'],
    ['origin', 'Origem'],
    ['destination', 'Destino'],
    ['distanceKm', 'Distância (km)'],
    ['tollEstimateMinor', 'Pedágio estimado'],
  ],
  'freight-contracts': [
    ['id', 'Contrato'],
    ['customerPartyId', 'Cliente'],
    ['rateType', 'Tarifa'],
    ['rateMinor', 'Valor'],
  ],
  'preventive-plans': [
    ['name', 'Plano'],
    ['assetId', 'Veículo'],
    ['trigger.metric', 'Critério'],
    ['due.state', 'Situação'],
    ['due.remaining', 'Restante'],
    ['due.warningLead', 'Antecedência'],
  ],
  'work-orders': [
    ['id', 'OS'],
    ['title', 'Descrição'],
    ['assetId', 'Veículo'],
    ['status', 'Situação'],
    ['totalCostMinor', 'Valor'],
  ],
  schedule: [
    ['agendaType', 'Tipo'],
    ['title', 'Descrição'],
    ['assetId', 'Veículo'],
    ['status', 'Situação'],
    ['scheduledAt', 'Data'],
  ],
  inventory: [
    ['sku', 'Código da peça'],
    ['onHand', 'Disponível + reservado'],
    ['reserved', 'Reservado'],
  ],
  checklists: [
    ['title', 'Inspeção'],
    ['assetId', 'Veículo'],
    ['status', 'Situação'],
    ['notes', 'Observações'],
  ],
  'freight-receivables': [
    ['id', 'Frete'],
    ['assetId', 'Veículo'],
    ['customerPartyId', 'Cliente'],
    ['amountMinor', 'Valor'],
    ['settledMinor', 'Recebido'],
    ['balanceMinor', 'Saldo'],
    ['dueDate', 'Vencimento'],
  ],
  payables: [
    ['description', 'Despesa'],
    ['amountMinor', 'Valor'],
    ['settledMinor', 'Pago'],
    ['balanceMinor', 'Saldo'],
    ['dueDate', 'Vencimento'],
  ],
  finance: [
    ['direction', 'Tipo'],
    ['description', 'Lançamento'],
    ['allocation.kind', 'Origem'],
    ['allocation.id', 'Referência'],
    ['amountMinor', 'Valor'],
    ['occurredAt', 'Competência'],
    ['dueDate', 'Vencimento'],
    ['status', 'Situação'],
    ['paymentMethod', 'Pagamento'],
  ],
  reports: [
    ['type', 'Relatório emitido'],
    ['issuedAt', 'Emissão'],
    ['size', 'Tamanho'],
  ],
  settings: [
    ['id', 'Cópia local'],
    ['createdAt', 'Criada em'],
  ],
};
export const columnValue = (row, key) =>
  key.split('.').reduce((o, k) => o?.[k], key.startsWith('due.') ? row : unwrap(row));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function formatValue(value, key) {
  if (key === 'year' && value) return String(value);
  if (typeof value === 'string' && UUID.test(value)) return 'Nº ' + value.slice(0, 6).toUpperCase();
  if (typeof value === 'string' && /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(value))
    return readableRef(value);
  if (['scheduledAt', 'scheduledEnd'].includes(key) && value) return new Date(value).toLocaleString('pt-BR');
  if (key === 'fuelType')
    return (
      { diesel: 'Diesel', 'diesel-s10': 'Diesel S10', gasoline: 'Gasolina', ethanol: 'Etanol', other: 'Outro' }[
        value
      ] ?? '—'
    );
  if (key === 'direction') return value === 'income' ? 'Receita' : 'Despesa';
  if (key === 'next' && typeof value === 'string') return shortDate(value);
  if (key === 'archivedAt') return value ? 'Arquivado' : 'Ativo';
  if (key === 'inspectionDue' || key === 'qualificationExpiresAt') return shortDate(value);
  if (key === 'role') return { operator: 'Operador', helper: 'Ajudante', both: 'Ambas' }[value] ?? value;
  if (key === 'inspectionStatus') return { ok: 'Aprovado', attention: 'Atenção', blocked: 'Bloqueado' }[value] ?? '—';
  if (key === 'due.due') return value ? 'Vencida' : 'Em dia';
  if (key === 'due.state' || (key === 'state' && ['overdue', 'upcoming', 'ok'].includes(value)))
    return { overdue: 'Vencida', upcoming: 'A vencer', ok: 'Em dia' }[value] ?? '—';
  if (value == null || value === '') return '—';
  if (key.includes('Minor')) return value == null ? '—' : brl(value);
  if (
    [
      'createdAt',
      'issuedAt',
      'dueDate',
      'openedAt',
      'lastReadingAt',
      'licenseExpiresAt',
      'departedAt',
      'completedAt',
      'occurredAt',
      'expiresAt',
    ].includes(key)
  )
    return shortDate(value);
  if (key === 'trigger.metric')
    return { odometer: 'Quilometragem', hourmeter: 'Horímetro', 'calendar-days': 'Dias corridos' }[value] ?? value;
  if (key === 'allocation.kind') return { freight: 'Frete', vehicle: 'Veículo' }[value] ?? value;
  if (key === 'rateType') return { fixed: 'Fixo', 'per-km': 'Por km', 'per-ton': 'Por tonelada' }[value] ?? value;
  if (key === 'status')
    return (
      {
        draft: 'Rascunho',
        authorized: 'Autorizada',
        'in-progress': 'Em execução',
        completed: 'Concluída',
        cancelled: 'Cancelada',
        pending: 'Pendente',
        ok: 'Concluída',
        attention: 'Atenção',
        planned: 'Planejado',
        'in-transit': 'Em viagem',
        inactive: 'Inativo',
        active: 'Ativo',
        installed: 'Instalado',
        stock: 'No estoque',
        removed: 'Retirado',
      }[value] ?? value
    );
  if (typeof value === 'boolean') return value ? 'Sim' : 'Não';
  if (typeof value === 'number') return numeric(value);
  if (value == null || value === '') return '—';
  if (Array.isArray(value)) return value.join(', ');
  if (typeof value === 'object') return 'Ver detalhes';
  return String(value);
}
export function actionTitle(screen, action, selected) {
  if (screen === 'fleet' && action === 'save') return selected ? 'Editar veículo' : 'Novo veículo';
  if (screen === 'readings' && action === 'save') return 'Registrar leitura';
  if (screen === 'preventive-plans' && action === 'create') return 'Novo plano preventivo';
  if (screen === 'preventive-plans' && action === 'save') return 'Editar plano preventivo';
  if (screen === 'work-orders' && action === 'create') return 'Nova ordem de serviço';
  if (screen === 'freights' && action === 'create') return 'Novo frete';
  if (screen === 'fuelings' && action === 'create') return 'Novo abastecimento';
  if (screen === 'suppliers' && action === 'save') return selected ? 'Editar fornecedor' : 'Novo fornecedor';
  if (screen === 'documents' && action === 'save') return selected ? 'Editar documento' : 'Novo documento';
  if (screen === 'tires' && action === 'save') return selected ? 'Editar pneu' : 'Novo pneu';
  if (screen === 'tires' && action === 'remove') return 'Retirar pneu';
  if (screen === 'drivers' && action === 'save') return selected ? 'Editar motorista' : 'Novo motorista';
  if (screen === 'freight-routes' && action === 'save') return selected ? 'Editar rota' : 'Nova rota';
  if (screen === 'freight-contracts' && action === 'save') return selected ? 'Editar contrato' : 'Novo contrato';
  if (screen === 'checklists' && action === 'save') return selected ? 'Editar inspeção' : 'Nova inspeção';
  return ACTION_LABELS[action] ?? action;
}
export function actionSubmitLabel(screen, action, selected) {
  if (screen === 'fleet' && action === 'save') return selected ? 'Salvar alterações' : 'Cadastrar veículo';
  if (screen === 'readings' && action === 'save') return 'Registrar leitura';
  if (screen === 'preventive-plans' && action === 'create') return 'Criar plano';
  if (screen === 'work-orders' && action === 'create') return 'Criar ordem de serviço';
  if (screen === 'freights' && action === 'create') return 'Criar frete';
  if (screen === 'fuelings' && action === 'create') return 'Registrar abastecimento';
  if (screen === 'tires' && action === 'remove') return 'Retirar pneu';
  return 'Confirmar ' + (ACTION_LABELS[action] ?? action).toLocaleLowerCase('pt-BR');
}
export const metrics = [
  ['vehicles', 'Veículos cadastrados', ''],
  ['preventivePlans', 'Planos preventivos', ''],
  ['maintenanceDue', 'Manutenções vencidas', 'warning'],
  ['openWorkOrders', 'Ordens em aberto', ''],
  ['expiredDocuments', 'Documentos vencidos', 'warning'],
  ['fuelCostMinor', 'Custo combustível', 'money'],
  ['expenseMinor', 'Despesas registradas', 'money'],
  ['expiringDocuments', 'Documentos a vencer', 'warning'],
  ['installedTires', 'Pneus instalados', ''],
  ['fuelLiters', 'Litros abastecidos', ''],
  ['plannedFreights', 'Fretes planejados', ''],
  ['inTransitFreights', 'Fretes em viagem', ''],
  ['maintenanceUpcoming', 'Manutenções a vencer', 'warning'],
  ['commercialRevenueMinor', 'Receita comercial', 'money'],
  ['commercialBalanceMinor', 'Contas a receber', 'money'],
  ['commercialMarginMinor', 'Margem comercial direta', 'money'],
];
const NEW_RECORD_LABELS = {
  'fleet:save': 'Novo veículo',
  'work-orders:create': 'Nova ordem de serviço',
  'preventive-plans:create': 'Novo plano preventivo',
  'freights:create': 'Novo frete',
  'fuelings:create': 'Novo abastecimento',
  'suppliers:save': 'Novo fornecedor',
  'documents:save': 'Novo documento',
  'tires:save': 'Novo pneu',
  'drivers:save': 'Novo motorista',
  'freight-routes:save': 'Nova rota',
  'freight-contracts:save': 'Novo contrato',
};
export function buttonLabel(screen, action, selected) {
  if (!selected && ['create', 'save', 'addExpense'].includes(action) && PRIMARY_LABELS[screen])
    return PRIMARY_LABELS[screen];
  const key = screen + ':' + action;
  if (key === 'fleet:save' && selected) return ACTION_LABELS[action] ?? action;
  return NEW_RECORD_LABELS[key] ?? ACTION_LABELS[action] ?? action;
}
