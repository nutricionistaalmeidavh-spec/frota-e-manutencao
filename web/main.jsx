import { Accounts, SignedDocuments } from './accounts.jsx';
import { CompanySettings } from './company-settings.jsx';
import './p6.css';
import { readCsvRows } from '../src/fleet-import.js';
import { CommercialEvidence } from './commercial-evidence.jsx';
import { PAGED_COLLECTIONS, paginateRows, searchRows, lookupDependencies } from '../src/ux-performance.js';
import './p4.css';

import React, { useEffect, useMemo, useRef, useState, lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserPersistence, createBrowserRecovery } from '../shared/persistence-browser.mjs';
import { createFleetMaintenancePresentation } from '../src/presentation.js';
import { createRpcBackend } from '../runtime/backend.mjs';
import {
  ACTION_LABELS,
  allowedActions,
  buildActionInput,
  defaultDraft,
  getActionFields,
  isDestructive,
} from './action-model.mjs';
import { Icon } from './icons.jsx';
import {
  HelpTip,
  ProfileSwitch,
  useProfile,
  navSectionsFor,
  isHidden,
  OverviewActions,
  greeting,
  EMPTY_COPY,
  PRIMARY_LABELS,
  ImportSteps,
  summarizeImport,
} from './ux.jsx';
import './ux.css';
import { MonthlyResults, VehicleSheet } from './vehicle-sheet.jsx';
import { trackingSummary, TRACKING_POLL_MS } from '../src/dashboard.js';
import { readableRef } from '../src/ux-performance.js';
import './styles.css';
import './premium.css';
import './ui-polish.css';
import { cellTone, metricTone, isStateKey, moneySign, criticalRow } from './ui-semantics.mjs';
import { DesktopNavigation, useNavigationPreferences, AnimatedMoney, LoadingSkeleton } from './ui-polish.jsx';
import { UpdaterPanel } from './updater.jsx';
import { createMobileBackend } from './mobile-client.mjs';
import { MobileAccess } from './mobile-access.jsx';

async function makeBackend() {
  if (globalThis.artisys) return globalThis.artisys;
  if (globalThis.__ARTISYS_REMOTE__) return createMobileBackend();
  const persistence = createBrowserPersistence({ productId: 'fleet-maintenance' });
  const recovery = createBrowserRecovery(persistence);
  return createRpcBackend({ presentation: createFleetMaintenancePresentation({ persistence, recovery }) });
}
const FieldWorkspace = lazy(() => import('./field-workspace.jsx').then((m) => ({ default: m.FieldWorkspace })));
const ReportsWorkspace = lazy(() => import('./reports-workspace.jsx').then((m) => ({ default: m.ReportsWorkspace })));
const AnalyticsWorkspace = lazy(() =>
  import('./analytics-workspace.jsx').then((m) => ({ default: m.AnalyticsWorkspace })),
);
const TrackingWorkspace = lazy(() => import('./tracking.jsx').then((m) => ({ default: m.TrackingWorkspace })));
const unwrap = (r) => r?.payload ?? r;
const getRows = (screen, data) => {
  if (screen === 'inventory')
    return Object.values(data?.state ?? {}).map((v) => ({ payload: v, id: v.sku, version: data?.version }));
  if (screen === 'reports') return data?.issued ?? [];
  if (screen === 'settings') return (data?.backups ?? []).map((v) => ({ payload: v, id: v.id }));
  return data?.rows ?? [];
};
const recordId = (r) => String(unwrap(r)?.id ?? unwrap(r)?.assetId ?? unwrap(r)?.sku ?? r?.id ?? '');
const shortDate = (v) => {
  if (!v) return '—';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleDateString('pt-BR');
};
const brl = (v) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(v ?? 0) / 100);
const numeric = (v) => new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 }).format(Number(v ?? 0));
const screenHelp = {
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
const columns = {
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
const columnValue = (row, key) => key.split('.').reduce((o, k) => o?.[k], key.startsWith('due.') ? row : unwrap(row));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function formatValue(value, key) {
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
function actionTitle(screen, action, selected) {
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
function actionSubmitLabel(screen, action, selected) {
  if (screen === 'fleet' && action === 'save') return selected ? 'Salvar alterações' : 'Cadastrar veículo';
  if (screen === 'readings' && action === 'save') return 'Registrar leitura';
  if (screen === 'preventive-plans' && action === 'create') return 'Criar plano';
  if (screen === 'work-orders' && action === 'create') return 'Criar ordem de serviço';
  if (screen === 'freights' && action === 'create') return 'Criar frete';
  if (screen === 'fuelings' && action === 'create') return 'Registrar abastecimento';
  if (screen === 'tires' && action === 'remove') return 'Retirar pneu';
  return 'Confirmar ' + (ACTION_LABELS[action] ?? action).toLocaleLowerCase('pt-BR');
}
const metrics = [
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
function App() {
  const [profile, setProfile] = useProfile();
  const { compact, setCompact, closedGroups, toggleGroup } = useNavigationPreferences();
  const [trackingData, setTrackingData] = useState(null),
    [navAlerts, setNavAlerts] = useState({});
  const [backend, setBackend] = useState(null),
    [hasUsers, setHasUsers] = useState(null);
  const [needsPairing, setNeedsPairing] = useState(false),
    [pairCode, setPairCode] = useState('');
  const [credentials, setCredentials] = useState({ username: 'admin', password: '' });
  const [financialScope, setFinancialScope] = useState({ assetId: '', from: '', to: '' });
  const [auth, setAuth] = useState(null),
    [meta, setMeta] = useState(null),
    [screen, setScreen] = useState('overview');
  const [data, setData] = useState(null),
    [vehicles, setVehicles] = useState([]),
    [drivers, setDrivers] = useState([]),
    [routes, setRoutes] = useState([]),
    [contracts, setContracts] = useState([]),
    [plans, setPlans] = useState([]),
    [suppliers, setSuppliers] = useState([]),
    [customers, setCustomers] = useState([]),
    [equipment, setEquipment] = useState([]),
    [serviceTeam, setServiceTeam] = useState([]),
    [busy, setBusy] = useState(false);
  const [importKind, setImportKind] = useState('fleet'),
    [importMapping, setImportMapping] = useState({}),
    [importCsv, setImportCsv] = useState(''),
    [importResult, setImportResult] = useState(null),
    [previewedCsv, setPreviewedCsv] = useState(null),
    [importAsset, setImportAsset] = useState('');
  const [message, setMessage] = useState(null),
    [error, setError] = useState(''),
    [loading, setLoading] = useState(false);
  const [chosen, setChosen] = useState(null),
    [panel, setPanel] = useState(null),
    [draft, setDraft] = useState({});
  const [search, setSearch] = useState(''),
    [mobileNav, setMobileNav] = useState(false),
    [refresh, setRefresh] = useState(0),
    [page, setPage] = useState(1),
    [pageSize, setPageSize] = useState(50),
    [query, setQuery] = useState(''),
    [help, setHelp] = useState(false),
    [tour, setTour] = useState(-1),
    [tourForced, setTourForced] = useState(false),
    [customerNames, setCustomerNames] = useState({});
  const serverPaged = Object.hasOwn(PAGED_COLLECTIONS, screen);
  const tourSteps = [
    ['fleet', '1. Cadastre os veículos', 'Informe placa e leituras iniciais.'],
    ['preventive-plans', '2. Planeje as manutenções', 'Crie os intervalos preventivos.'],
    ['field', '3. Organize a operação', 'Configure checklists e acompanhe a disponibilidade.'],
    ['finance', '4. Acompanhe os custos', 'Registre despesas e consulte os indicadores.'],
  ];
  const initialDraft = useRef({});
  const mainHeading = useRef(null),
    mobileMenuButton = useRef(null);
  useEffect(() => {
    if (!mobileNav) return;
    const mq = window.matchMedia('(max-width:800px)');
    const close = () => {
      setMobileNav(false);
      requestAnimationFrame(() => mobileMenuButton.current?.focus());
    };
    const onKey = (e) => {
      if (e.key === 'Escape' && mq.matches) {
        e.preventDefault();
        close();
      }
    };
    const onResize = () => {
      if (!mq.matches) setMobileNav(false);
    };
    document.addEventListener('keydown', onKey);
    mq.addEventListener('change', onResize);
    return () => {
      document.removeEventListener('keydown', onKey);
      mq.removeEventListener('change', onResize);
    };
  }, [mobileNav]);
  useEffect(() => {
    let alive = true;
    makeBackend()
      .then(async (b) => {
        if (b.paired && !b.paired()) {
          if (alive) {
            setBackend(b);
            setHasUsers(true);
            setNeedsPairing(true);
          }
          return;
        }
        try {
          const state = await b.authState();
          if (alive) {
            setHasUsers(state.hasUsers);
            setBackend(b);
          }
        } catch (e) {
          if (b.paired) {
            b.forget();
            if (alive) {
              setBackend(b);
              setHasUsers(true);
              setNeedsPairing(true);
            }
          } else throw e;
        }
      })
      .catch((e) => {
        if (alive) setError(e.message);
      });
    return () => {
      alive = false;
    };
  }, []);
  useEffect(() => {
    let active = true;
    if (!backend || !auth) return;
    backend
      .describe({ auth })
      .then((m) => {
        if (active) {
          setMeta(m);
          setScreen(m.navigation[0]?.id ?? 'overview');
          try {
            setTour(localStorage.getItem('artisys-frota-tour-v1:' + auth.userId) ? -1 : 0);
          } catch {
            setTour(-1);
          }
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [backend, auth]);
  useEffect(() => {
    if (query === search) return;
    const timer = setTimeout(() => {
      setQuery(search);
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [search, query]);
  useEffect(() => {
    let active = true;
    if (!backend || !auth || !meta) return;
    setLoading(true);
    backend
      .load({
        screenId: screen,
        auth,
        context: serverPaged
          ? { page: { limit: pageSize, offset: (page - 1) * pageSize, search: query } }
          : ['finance', 'receivables', 'payables', 'freight-receivables'].includes(screen)
            ? financialScope
            : {},
      })
      .then((d) => {
        if (active) setData(d);
      })
      .catch((e) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [
    backend,
    auth,
    meta,
    screen,
    refresh,
    serverPaged,
    serverPaged ? page : 0,
    serverPaged ? pageSize : 0,
    serverPaged ? query : '',
    financialScope,
  ]);
  useEffect(() => {
    let active = true;
    if (!backend || !auth || !['service-orders', 'receivables', 'schedule'].includes(screen)) return;
    backend
      .load({ screenId: 'customers', auth })
      .then((d) => {
        if (active)
          setCustomerNames(
            Object.fromEntries(
              (d.rows ?? [])
                .map(unwrap)
                .filter((c) => c?.id && c?.name)
                .map((c) => [c.id, c.name]),
            ),
          );
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [backend, auth, screen, refresh]);
  useEffect(() => {
    let active = true;
    if (
      !backend ||
      !auth ||
      !(
        columns[screen]?.some(([k]) => ['assetId', 'vehicleAssetId'].includes(k)) ||
        ['fleet-import', 'finance', 'receivables', 'payables', 'freight-receivables'].includes(screen)
      )
    )
      return;
    backend
      .load({ screenId: 'fleet', auth })
      .then((d) => {
        if (active) setVehicles((d.rows ?? []).map(unwrap).filter((v) => !v.archivedAt));
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [backend, auth, screen, refresh]);
  const importHeaders = useMemo(() => {
    try {
      return readCsvRows(importCsv)[0] ?? [];
    } catch {
      return [];
    }
  }, [importCsv]);
  const importFields = {
    fleet: ['codigo', 'placa', 'km', 'horimetro'],
    fuelings: ['litros', 'data', 'valor', 'preco', 'km', 'posto', 'veiculo', 'codigo'],
    maintenance: ['servico', 'data', 'custo', 'km', 'veiculo', 'codigo'],
    expenses: ['servico', 'data', 'custo', 'vencimento', 'pagamento', 'forma', 'categoria', 'veiculo', 'codigo'],
  }[importKind];
  const allRows = useMemo(() => getRows(screen, data), [screen, data]);
  const filtered = useMemo(() => (serverPaged ? allRows : searchRows(allRows, query)), [allRows, query, serverPaged]);
  const paged = useMemo(
    () =>
      data?.pagination
        ? {
            rows: allRows,
            total: data.pagination.total,
            page: Math.floor(data.pagination.offset / data.pagination.limit) + 1,
            pages: Math.max(1, Math.ceil(data.pagination.total / data.pagination.limit)),
            limit: data.pagination.limit,
          }
        : paginateRows(filtered, page, pageSize),
    [data, allRows, filtered, page, pageSize],
  );
  const selected = paged.rows.find((r) => recordId(r) === chosen) ?? null;
  const title =
    meta?.screens?.find((s) => s.id === screen)?.title ??
    meta?.navigation?.find((n) => n.id === screen)?.label ??
    'Visão Geral';
  const plateById = useMemo(() => new Map(vehicles.map((v) => [v.assetId, v.plate])), [vehicles]);
  const permitted = meta?.screens?.find((s) => s.id === screen)?.actionDefinitions ?? {};
  const actions = allowedActions(screen, selected, { backups: data?.backups ?? [], roles: auth?.roles ?? [] }).filter(
    (a) => Object.hasOwn(permitted, a),
  );
  const actionFields = panel
    ? getActionFields(screen, panel, {
        selected,
        vehicles,
        drivers,
        routes,
        contracts,
        plans,
        suppliers,
        customers,
        equipment,
        serviceTeam,
        backups: data?.backups ?? [],
      })
    : [];
  const sections = navSectionsFor(profile, (id) => meta?.navigation?.some((n) => n.id === id));
  useEffect(() => {
    if (isHidden(profile, screen)) setScreen('overview');
  }, [profile, screen]);
  useEffect(() => {
    let active = true,
      timer;
    setTrackingData(null);
    if (!backend || !auth || screen !== 'overview' || !meta?.navigation?.some((n) => n.id === 'tracking')) return;
    const poll = async () => {
      try {
        const d = await backend.load({ screenId: 'tracking', auth, context: { summary: true } });
        if (active) setTrackingData(d);
      } catch {
        if (active) setTrackingData({ status: { configured: true, online: false } });
      }
      if (active) timer = setTimeout(poll, TRACKING_POLL_MS);
    };
    poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [backend, auth, meta, screen, refresh]);
  useEffect(() => {
    if (!backend || !auth || !meta?.navigation?.some((n) => n.id === 'overview')) {
      setNavAlerts({});
      return;
    }
    let live = true;
    backend
      .load({ screenId: 'overview', auth })
      .then((d) => {
        if (live) {
          const counts = {};
          for (const a of d.alerts ?? []) {
            if (meta.navigation.some((n) => n.id === a.screen))
              counts[a.screen] = (counts[a.screen] ?? 0) + Number(a.count ?? 0);
          }
          setNavAlerts(counts);
        }
      })
      .catch(() => {
        if (live) setNavAlerts({});
      });
    return () => {
      live = false;
    };
  }, [backend, auth, meta, refresh]);
  const importRows = useMemo(() => {
    try {
      return readCsvRows(importCsv);
    } catch {
      return [];
    }
  }, [importCsv]);
  const importSummary = useMemo(() => summarizeImport(importRows), [importRows]);
  const buttonLabel = (a) =>
    primaryLabel(a) ||
    (a === 'save' && screen === 'fleet' && !selected
      ? 'Novo veículo'
      : a === 'create' && screen === 'work-orders'
        ? 'Nova ordem de serviço'
        : a === 'create' && screen === 'preventive-plans'
          ? 'Novo plano preventivo'
          : a === 'create' && screen === 'freights'
            ? 'Novo frete'
            : a === 'create' && screen === 'fuelings'
              ? 'Novo abastecimento'
              : a === 'save' && screen === 'suppliers'
                ? 'Novo fornecedor'
                : a === 'save' && screen === 'documents'
                  ? 'Novo documento'
                  : a === 'save' && screen === 'tires'
                    ? 'Novo pneu'
                    : a === 'save' && screen === 'drivers'
                      ? 'Novo motorista'
                      : a === 'save' && screen === 'freight-routes'
                        ? 'Nova rota'
                        : a === 'save' && screen === 'freight-contracts'
                          ? 'Novo contrato'
                          : (ACTION_LABELS[a] ?? a));
  const primaryAction = actions.find((a) => ['create', 'save', 'addExpense'].includes(a));
  const primaryLabel = (a) =>
    (!selected && ['create', 'save', 'addExpense'].includes(a) && PRIMARY_LABELS[screen]) || null;
  const billing = actionFields.some((x) => x.key === 'billingMode') && actionFields.some((x) => x.key === 'rateMinor');
  const estimate = billing
    ? Number(String(draft.rateMinor ?? '').replace(',', '.')) *
      (draft.billingMode === 'fixed' ? 1 : Number(String(draft.estimatedUnits ?? '').replace(',', '.')))
    : NaN;
  const navigate = (id) => {
    if (busy) return;
    if (id !== screen) setData(null);
    setScreen(id);
    setChosen(null);
    setPanel(null);
    setMessage(null);
    setError('');
    setSearch('');
    setQuery('');
    setPage(1);
    setHelp(false);
    setMobileNav(false);
    requestAnimationFrame(() => mainHeading.current?.focus());
  };
  async function submitPair(e) {
    e.preventDefault();
    if (!backend || busy) return;
    setBusy(true);
    setError('');
    try {
      await backend.pair(pairCode);
      const s = await backend.authState();
      setHasUsers(s.hasUsers);
      setNeedsPairing(false);
      setPairCode('');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function authenticate(e) {
    e.preventDefault();
    if (busy || !backend) return;
    setBusy(true);
    setError('');
    try {
      if (!hasUsers) {
        await backend.bootstrap(credentials);
        setHasUsers(true);
      }
      const session = await backend.login(credentials);
      setAuth({
        sessionId: session.session.id,
        token: session.token,
        roles: session.session.roles ?? [],
        userId: session.session.userId,
      });
    } catch (e) {
      if (backend.paired && !backend.paired()) setNeedsPairing(true);
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function logout() {
    if (!backend || !auth) return;
    try {
      await backend.logout(auth);
    } catch {}
    setAuth(null);
    setMeta(null);
    setData(null);
    setChosen(null);
    setPanel(null);
    setError('');
    setCredentials((c) => ({ ...c, password: '' }));
  }
  const openAction = async (action) => {
    if (busy || loading || !Object.hasOwn(permitted, action)) return;
    setBusy(true);
    setError('');
    const lookup = {
      vehicles: [],
      drivers: [],
      routes: [],
      contracts: [],
      plans: [],
      suppliers: [],
      customers: [],
      equipment: [],
      serviceTeam: [],
      backups: data?.backups ?? [],
    };
    const names = {
      fleet: ['vehicles', setVehicles],
      drivers: ['drivers', setDrivers],
      'freight-routes': ['routes', setRoutes],
      'freight-contracts': ['contracts', setContracts],
      'preventive-plans': ['plans', setPlans],
      suppliers: ['suppliers', setSuppliers],
      customers: ['customers', setCustomers],
      equipment: ['equipment', setEquipment],
      'service-team': ['serviceTeam', setServiceTeam],
    };
    try {
      await Promise.all(
        lookupDependencies(screen, action).map(async (id) => {
          const d = await backend.load({ screenId: id, auth });
          const [key, setter] = names[id],
            values = (d.rows ?? []).map(unwrap).filter((v) => id !== 'fleet' || !v.archivedAt);
          lookup[key] = values;
          setter(values);
        }),
      );
      const prepared = defaultDraft(getActionFields(screen, action, { selected, ...lookup }), selected);
      initialDraft.current = { ...prepared };
      setPanel(action);
      setMessage(null);
      setDraft(prepared);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const closePanel = () => {
    if (busy) return;
    const changed = Object.keys(draft).some((key) => draft[key] !== initialDraft.current[key]);
    if (changed && !window.confirm('Descartar as alterações ainda não salvas?')) return;
    setPanel(null);
    setError('');
  };
  useEffect(() => {
    if (!panel) return;
    const onKey = (e) => {
      if (e.key === 'Escape' && !busy) {
        e.preventDefault();
        closePanel();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [panel, busy, draft]);
  async function runFleetImport(action) {
    if (busy || !importCsv.trim()) return;
    if (action === 'apply' && (previewedCsv !== importCsv || !importResult?.rows?.some((x) => x.status === 'ready')))
      return;
    if (action === 'apply' && !window.confirm('Importar somente linhas válidas, sem substituir registros existentes?'))
      return;
    setBusy(true);
    setError('');
    try {
      const result = await backend.action({
        screenId: 'fleet-import',
        action,
        input: { csv: importCsv, kind: importKind, mapping: importMapping, defaultAssetId: importAsset },
        auth,
      });
      setImportResult(result);
      setPreviewedCsv(action === 'preview' ? importCsv : null);
      if (action === 'apply') setRefresh((n) => n + 1);
    } catch (e) {
      setError(e.message);
      setPreviewedCsv(null);
    } finally {
      setBusy(false);
    }
  }
  async function submitAction(event) {
    event.preventDefault();
    if (busy || !panel) return;
    setError('');
    let input;
    try {
      input = buildActionInput(screen, panel, actionFields, draft, { selected });
    } catch (e) {
      setError(e.message);
      return;
    }
    if (
      isDestructive(screen, panel) &&
      !window.confirm(
        panel === 'purge'
          ? 'A exclusão definitiva remove o cadastro e seu histórico de alterações da base ativa. Backups anteriores podem conter os dados. Continuar?'
          : 'Esta ação altera dados salvos. Deseja continuar?',
      )
    )
      return;
    setBusy(true);
    const action = panel;
    try {
      if (screen === 'fuelings' && action === 'create') {
        const km = vehicles.find((v) => v.assetId === input.assetId)?.odometer;
        if (km > 0 && input.odometer > Number(km) + 50000) {
          if (!confirm('Salto acima de 50.000 km. Confirma a leitura de ' + input.odometer + ' km?')) return;
          input.confirmJump = true;
        }
      }
      const result = await backend.action({ screenId: screen, action, input, auth });
      if (screen === 'reports' && action === 'csv') {
        if (typeof result.content !== 'string') throw Error('O relatório retornou sem conteúdo para exportação.');
        const file = new Blob(['\uFEFF' + result.content], { type: 'text/csv;charset=utf-8' });
        const href = URL.createObjectURL(file),
          link = document.createElement('a');
        link.href = href;
        link.download = (input.type || 'relatorio') + '.csv';
        document.body.append(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(href);
      }
      const newData = await backend.load({
        screenId: screen,
        auth,
        context: serverPaged
          ? { page: { limit: pageSize, offset: (page - 1) * pageSize, search: query } }
          : ['finance', 'receivables', 'payables', 'freight-receivables'].includes(screen)
            ? financialScope
            : {},
      });
      setData(newData);
      setRefresh((n) => n + 1);
      setPanel(null);
      setChosen(null);
      const label = ACTION_LABELS[action] ?? action;
      setMessage({
        kind: 'success',
        text:
          label +
          ' concluído' +
          (result?.payload?.plate
            ? ' · ' + result.payload.plate
            : result?.payload?.title
              ? ' · ' + result.payload.title
              : result?.payload?.name
                ? ' · ' + result.payload.name
                : '') +
          '. As informações exibidas foram atualizadas.',
      });
    } catch (e) {
      setError(e.message || 'A operação não pôde ser concluída. Confira os campos e tente novamente.');
    } finally {
      setBusy(false);
    }
  }
  if (!backend || hasUsers === null)
    return (
      <div className="splash" role="status">
        Preparando ArtiSys Frota…
      </div>
    );
  if (needsPairing)
    return (
      <div className="auth-layout">
        <section className="auth-hero">
          <span className="brand-glyph">A</span>
          <p className="eyebrow">ARTISYS · ACESSO MOVEL</p>
          <h1>Conecte ao Frota no computador.</h1>
          <p>O Windows precisa estar ligado e na mesma rede Wi-Fi que este celular.</p>
        </section>
        <form className="login-card" onSubmit={submitPair}>
          <p className="eyebrow">PAREAMENTO SEGURO</p>
          <h2>Digite o código do computador</h2>
          <p>
            Abra Configurações → Acesso pelo celular no Frota do Windows e copie o código de oito dígitos. Confira o
            certificado HTTPS antes de informar sua senha.
          </p>
          <label>
            Código temporário
            <input
              data-testid="mobile-pair-input"
              inputMode="numeric"
              pattern="[0-9]{8}"
              maxLength={8}
              required
              autoComplete="one-time-code"
              value={pairCode}
              onChange={(e) => setPairCode(e.target.value.replace(/\D/g, ''))}
            />
          </label>
          {error && (
            <p className="error-text" role="alert">
              {error}
            </p>
          )}
          <button className="primary" disabled={busy} type="submit">
            {busy ? 'Conectando…' : 'Conectar celular'}
          </button>
        </form>
      </div>
    );
  if (!auth)
    return (
      <div className="auth-layout">
        <section className="auth-hero">
          <span className="brand-glyph">A</span>
          <p className="eyebrow">ARTISYS · GESTÃO LOCAL</p>
          <h1>Sua frota sob controle, do pátio à manutenção.</h1>
          <p>Veículos, ordens de serviço, peças e custos no mesmo fluxo de trabalho.</p>
          <div className="hero-proof">
            <span>Dados locais</span>
            <span>Sem assinatura obrigatória</span>
          </div>
        </section>
        <form className="login-card" onSubmit={authenticate}>
          <p className="eyebrow">ACESSO AO SISTEMA</p>
          <h2>{hasUsers ? 'Entre na sua operação' : 'Configure seu administrador'}</h2>
          <p>
            {hasUsers
              ? 'Use o usuário e a senha cadastrados neste computador.'
              : 'O primeiro acesso cria a conta administradora neste dispositivo.'}
          </p>
          <label>
            Usuário
            <input
              data-testid="username"
              autoComplete="username"
              value={credentials.username}
              onChange={(e) => setCredentials({ ...credentials, username: e.target.value })}
              required
            />
          </label>
          <label>
            Senha
            <input
              data-testid="password"
              type="password"
              minLength="8"
              autoComplete={hasUsers ? 'current-password' : 'new-password'}
              value={credentials.password}
              onChange={(e) => setCredentials({ ...credentials, password: e.target.value })}
              required
            />
          </label>
          {error && (
            <p className="error-text" role="alert">
              {error}
            </p>
          )}
          <button type="submit" className="primary" data-testid="auth-submit" disabled={busy}>
            {busy ? 'Aguarde…' : hasUsers ? 'Entrar' : 'Criar administrador e entrar'}
          </button>
          {hasUsers && backend?.recover && (
            <details>
              <summary>Recuperar acesso</summary>
              <p>Informe o usuário e a nova senha acima. Use o código gerado em Configurações.</p>
              <label>
                Código de recuperação
                <input type="password" autoComplete="off" name="recoveryCode" />
              </label>
              <button
                type="button"
                disabled={busy}
                className="secondary"
                onClick={async (e) => {
                  const code = e.currentTarget.form.elements.recoveryCode;
                  setBusy(true);
                  try {
                    await backend.recover({ ...credentials, code: code.value.trim() });
                    code.value = '';
                    setCredentials({ ...credentials, password: '' });
                    setError('Senha alterada. Entre novamente.');
                  } catch (e) {
                    setError(e.message);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Redefinir senha
              </button>
            </details>
          )}
          <small>
            {globalThis.__ARTISYS_REMOTE__
              ? 'Os dados permanecem no computador Windows. O celular requer a mesma rede Wi-Fi.'
              : 'O armazenamento da versão desktop permanece neste computador.'}
          </small>
        </form>
      </div>
    );
  if (!meta)
    return (
      <div className="splash" role="status">
        Carregando área de trabalho…
      </div>
    );
  return (
    <div className="app-shell">
      <a className="p4-skip" href="#main-workspace">
        Ir para conteúdo
      </a>
      <button
        ref={mobileMenuButton}
        className="mobile-menu"
        type="button"
        onClick={() => setMobileNav((v) => !v)}
        aria-expanded={mobileNav}
        aria-controls="primary-navigation"
        aria-label={mobileNav ? 'Fechar navegação' : 'Abrir navegação'}
      >
        <Icon name="overview" size={18} /> Menu
      </button>
      {mobileNav && (
        <button
          className="nav-scrim"
          aria-label="Fechar menu lateral"
          tabIndex={-1}
          onClick={() => {
            setMobileNav(false);
            requestAnimationFrame(() => mobileMenuButton.current?.focus());
          }}
        />
      )}
      <DesktopNavigation
        {...{
          compact,
          setCompact,
          closedGroups,
          toggleGroup,
          mobileNav,
          sections,
          meta,
          screen,
          navigate,
          profile,
          setProfile,
          alerts: {
            ...navAlerts,
            ...(screen === 'overview' && trackingSummary(trackingData).count > 0
              ? { tracking: trackingSummary(trackingData).count }
              : {}),
          },
        }}
      />
      <div className="workspace">
        <header className="topbar">
          <div>
            <span className="eyebrow">CENTRAL OPERACIONAL</span>
            <strong>{meta.brand.productName}</strong>
          </div>
          <div className="top-actions">
            <span className="local-chip">
              <Icon name="shield" size={14} /> Modo local
            </span>
            <button type="button" className="signout" onClick={logout}>
              Sair
            </button>
          </div>
        </header>
        <main id="main-workspace" className="main-area" tabIndex={-1}>
          <section className="page-heading" key={screen} data-screen={screen}>
            <div>
              <span className="eyebrow">ÁREA DE TRABALHO / {title.toLocaleUpperCase('pt-BR')}</span>
              <div className="p4-title">
                <h1 ref={mainHeading} tabIndex={-1}>
                  {title}
                </h1>
                <button
                  className="p4-context"
                  type="button"
                  aria-label={'Ajuda sobre ' + title}
                  aria-expanded={help}
                  onClick={() => setHelp((v) => !v)}
                >
                  ?
                </button>
              </div>
            </div>
            {screen === 'overview' && (
              <button className="primary" type="button" onClick={() => navigate('fleet')}>
                Gerenciar frota <Icon name="arrow" size={16} />
              </button>
            )}
          </section>
          {help && (
            <div className="p4-help" role="region" aria-label="Ajuda contextual">
              {screenHelp[screen]}
            </div>
          )}
          {screen === 'settings' && (
            <>
              <section className="content-panel profile-settings">
                <h2>Perfil da operação</h2>
                <ProfileSwitch profile={profile} onChange={setProfile} />
              </section>
              {data !== null && (
                <CompanySettings
                  company={data.company}
                  backend={backend}
                  auth={auth}
                  onSaved={() => setRefresh((n) => n + 1)}
                />
              )}
              <MobileAccess auth={auth} />
              {!backend.paired && (
                <SignedDocuments data={data} auth={auth} backend={backend} reload={() => setRefresh((n) => n + 1)} />
              )}
              {!backend.paired && (
                <Accounts backend={backend} auth={auth} data={data} reload={() => setRefresh((n) => n + 1)} />
              )}
            </>
          )}
          {message && (
            <div className="notice notice-success" role="status">
              {message.text}
              <button type="button" aria-label="Fechar aviso" onClick={() => setMessage(null)}>
                ×
              </button>
            </div>
          )}
          {error && !panel && (
            <div className="notice notice-error" role="alert">
              {error}
              <button type="button" aria-label="Fechar erro" onClick={() => setError('')}>
                ×
              </button>
            </div>
          )}
          {data === null ? (
            <LoadingSkeleton />
          ) : (
            <>
              {screen === 'overview' && (
                <div className="overview-body">
                  {tour >= 0 && (tourForced || !(Number(data?.cards?.vehicles) > 0)) && tour < tourSteps.length && (
                    <section className="content-panel p4-tour">
                      <p>
                        Primeiros passos · {tour + 1} de {tourSteps.length}
                      </p>
                      <h2>{tourSteps[tour][1]}</h2>
                      <p>{tourSteps[tour][2]}</p>
                      <div className="p4-tour-actions">
                        {meta.navigation.some((n) => n.id === tourSteps[tour][0]) && (
                          <button className="primary" onClick={() => navigate(tourSteps[tour][0])}>
                            Abrir etapa
                          </button>
                        )}
                        <button
                          className="secondary"
                          onClick={() => {
                            if (tour + 1 < tourSteps.length) setTour(tour + 1);
                            else {
                              setTour(-1);
                              try {
                                localStorage.setItem('artisys-frota-tour-v1:' + auth.userId, 'done');
                              } catch {}
                            }
                          }}
                        >
                          {tour + 1 === tourSteps.length ? 'Concluir guia' : 'Próxima etapa'}
                        </button>
                        <button
                          className="secondary"
                          onClick={() => {
                            setTour(-1);
                            try {
                              localStorage.setItem('artisys-frota-tour-v1:' + auth.userId, 'done');
                            } catch {}
                          }}
                        >
                          Dispensar guia
                        </button>
                      </div>
                    </section>
                  )}
                  {tour < 0 && (
                    <button
                      className="secondary"
                      onClick={() => {
                        setTourForced(true);
                        setTour(0);
                      }}
                    >
                      Rever primeiros passos
                    </button>
                  )}
                  <div className="group-title">
                    <div>
                      <span className="eyebrow">HOJE</span>
                      <h2>{greeting()}! Veja o que precisa de atenção</h2>
                    </div>
                    <span className="scope-label">
                      {numeric(data?.cards?.vehicles)} veículo{Number(data?.cards?.vehicles) === 1 ? '' : 's'} na frota
                    </span>
                  </div>
                  <OverviewActions
                    cards={data?.cards ?? {}}
                    profile={profile}
                    navigate={navigate}
                    tracking={meta?.navigation?.some((n) => n.id === 'tracking') ? trackingSummary(trackingData) : null}
                  />
                  <MonthlyResults data={data?.monthlyResult} navigate={navigate} />
                  <section className="content-panel p4-alerts">
                    <h2>Central de alertas</h2>
                    <p>Vencimentos, bloqueios e pendências dos próximos 30 dias.</p>
                    <div className="p4-alert-list">
                      {(data.alerts ?? [])
                        .filter((a) => meta.navigation.some((n) => n.id === a.screen))
                        .map((a) => (
                          <div className="p4-alert-row" key={a.id} data-severity={a.severity}>
                            <div>
                              <strong>
                                {a.severity === 'critical' ? 'Crítico' : 'Atenção'} · {a.label} ({a.count})
                              </strong>
                              <small>{a.examples.join(' · ')}</small>
                            </div>
                            <button className="secondary" onClick={() => navigate(a.screen)}>
                              Consultar
                            </button>
                          </div>
                        ))}
                      {!(data.alerts ?? []).length && <p>Nenhum alerta identificado.</p>}
                    </div>
                  </section>

                  <div className="group-title group-title-secondary">
                    <div>
                      <span className="eyebrow">NÚMEROS DA OPERAÇÃO</span>
                      <h2>Custos, documentos e uso</h2>
                    </div>
                  </div>
                  <div className="secondary-metrics">
                    {metrics
                      .slice(4)
                      .filter(
                        ([key]) =>
                          data?.cards?.[key] != null &&
                          key !== 'expiredDocuments' &&
                          key !== 'commercialBalanceMinor' &&
                          !(isHidden(profile, 'freights') && /Freights$/.test(key)) &&
                          !(isHidden(profile, 'tires') && key === 'installedTires') &&
                          !(isHidden(profile, 'service-orders') && /^commercial/.test(key)),
                      )
                      .map(([key, label, kind], index) => (
                        <article
                          className="secondary-metric semantic-card"
                          data-tone={metricTone(key, data?.cards?.[key])}
                          key={key}
                        >
                          <span className="secondary-icon">
                            <Icon name={index === 0 ? 'alert' : index >= 3 ? 'freights' : 'finance'} size={18} />
                          </span>
                          <div>
                            <span>{label}</span>
                            <strong className={kind === 'warning' && Number(data?.cards?.[key]) > 0 ? 'caution' : ''}>
                              {kind === 'money' ? (
                                <AnimatedMoney value={data?.cards?.[key]} sign={moneySign(key, data?.cards?.[key])} />
                              ) : (
                                numeric(data?.cards?.[key])
                              )}
                            </strong>
                          </div>
                        </article>
                      ))}
                  </div>
                  {Number(data?.cards?.vehicles) === 0 && (
                    <section className="insight-panel">
                      <div>
                        <span className="eyebrow">FLUXO DE TRABALHO</span>
                        <h2>
                          {Number(data?.cards?.vehicles) > 0 ? 'Continue seu controle de frota' : 'Por onde começar?'}
                        </h2>
                        <p>
                          Do cadastro ao acompanhamento: cada registro alimenta os próximos passos do controle
                          operacional.
                        </p>
                      </div>
                      <div className="quick-actions">
                        <button onClick={() => navigate('fleet')}>
                          Cadastrar ou consultar veículos <Icon name="arrow" size={17} />
                        </button>
                        <button onClick={() => navigate('preventive-plans')}>
                          Acompanhar preventivas <Icon name="arrow" size={17} />
                        </button>
                        <button onClick={() => navigate('fleet-import')}>
                          Importar planilhas <Icon name="arrow" size={17} />
                        </button>
                      </div>
                    </section>
                  )}
                </div>
              )}
              {screen === 'fleet-import' && (
                <section className="content-panel import-wizard">
                  <ImportSteps
                    hasFile={!!importCsv.trim()}
                    hasPreview={previewedCsv === importCsv && !!importResult}
                    imported={importResult?.imported != null}
                  />
                  <div className="import-grid">
                    <div className="import-main">
                      <label>
                        <span>
                          O que você vai importar{' '}
                          <HelpTip
                            text={
                              'Colunas reconhecidas: ' +
                              {
                                fleet: 'código, placa, km, horímetro',
                                fuelings:
                                  'data, litros e valor total ou preço por litro (opcionais: km, posto, veículo, código)',
                                maintenance: 'serviço, data, valor (opcionais: km, veículo, código)',
                                expenses:
                                  'descrição, data, valor (opcionais: vencimento, pagamento, forma, categoria, veículo, código)',
                              }[importKind] +
                              '. Todas as abas do arquivo entram juntas; título e logotipo acima do cabeçalho são ignorados.'
                            }
                          />
                        </span>
                        <select
                          value={importKind}
                          disabled={busy}
                          onChange={(e) => {
                            setImportKind(e.target.value);
                            setImportMapping({});
                            setImportResult(null);
                            setPreviewedCsv(null);
                          }}
                        >
                          <option value="fleet">Veículos</option>
                          <option value="fuelings">Abastecimentos</option>
                          <option value="maintenance">Manutenções antigas</option>
                          <option value="expenses">Despesas gerais e pagamentos</option>
                        </select>
                      </label>
                      {importKind !== 'fleet' && (
                        <label>
                          <span>
                            De qual caminhão é esta planilha?{' '}
                            <HelpTip text="Escolha o caminhão quando o arquivo for de um veículo só. Se a planilha tiver uma coluna com o veículo, deixe em Detectar pela planilha." />
                          </span>
                          <select
                            value={importAsset}
                            disabled={busy}
                            onChange={(e) => {
                              setImportAsset(e.target.value);
                              setImportResult(null);
                              setPreviewedCsv(null);
                            }}
                          >
                            <option value="">Detectar pela planilha</option>
                            {vehicles.map((v) => (
                              <option key={v.assetId} value={v.assetId}>
                                {(v.plate ?? '') + ' · ' + v.assetId}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                      <label className="drop-zone">
                        <strong>
                          {importCsv.trim()
                            ? 'Arquivo carregado — escolha outro para trocar'
                            : 'Escolha o arquivo do Excel (.xlsx) ou CSV'}
                        </strong>
                        <small>Até 1.000 linhas por vez. Registros já existentes não são substituídos.</small>
                        <input
                          type="file"
                          accept=".xlsx,.csv,text/csv"
                          disabled={busy}
                          onChange={async (e) => {
                            const file = e.target.files?.[0];
                            if (!file) return;
                            try {
                              setError('');
                              if (file.size > 5 * 1024 * 1024) throw Error('Arquivo acima de 5 MB.');
                              const csv = file.name.toLowerCase().endsWith('.xlsx')
                                ? await (await import('./spreadsheet-import.mjs')).xlsxToCsv(file)
                                : await file.text();
                              if (csv.length > 100000)
                                throw Error('Divida a planilha em lotes menores (100 mil caracteres).');
                              setImportCsv(csv);
                              setImportMapping({});
                              setImportResult(null);
                              setPreviewedCsv(null);
                            } catch (error) {
                              setError(error.message);
                              setImportCsv('');
                              setImportResult(null);
                              setPreviewedCsv(null);
                            }
                          }}
                        />
                      </label>
                      <details className="advanced">
                        <summary>Avançado: escolher colunas manualmente ou colar CSV</summary>
                        {importHeaders.length > 0 && (
                          <div className="field-grid">
                            {importFields.map((key) => (
                              <label key={key}>
                                Coluna para {key}
                                <select
                                  value={importMapping[key] ?? ''}
                                  disabled={busy}
                                  onChange={(e) => {
                                    setImportMapping((m) => ({ ...m, [key]: e.target.value || undefined }));
                                    setImportResult(null);
                                    setPreviewedCsv(null);
                                  }}
                                >
                                  <option value="">Detectar automaticamente</option>
                                  {importHeaders.map((h, i) => (
                                    <option key={i} value={h}>
                                      {h}
                                    </option>
                                  ))}
                                </select>
                              </label>
                            ))}
                          </div>
                        )}
                        <label>
                          Conteúdo CSV
                          <textarea
                            rows={6}
                            value={importCsv}
                            disabled={busy}
                            onChange={(e) => {
                              setImportCsv(e.target.value);
                              setImportResult(null);
                              setPreviewedCsv(null);
                            }}
                          />
                        </label>
                      </details>
                      <div className="panel-actions">
                        <button
                          className="secondary"
                          disabled={busy || !importCsv.trim()}
                          onClick={() => runFleetImport('preview')}
                        >
                          Conferir linhas
                        </button>
                        <button
                          className="primary"
                          disabled={
                            busy || previewedCsv !== importCsv || !importResult?.rows?.some((x) => x.status === 'ready')
                          }
                          onClick={() => runFleetImport('apply')}
                        >
                          Importar válidos
                        </button>
                      </div>
                    </div>
                    <aside className="import-summary" aria-live="polite">
                      <h3>O que foi reconhecido</h3>
                      {importSummary ? (
                        <ul>
                          <li>
                            ✓ {importSummary.lines} linha{importSummary.lines === 1 ? '' : 's'} de dados
                          </li>
                          {importSummary.sheets.length > 0 && (
                            <li>
                              ✓ {importSummary.sheets.length} aba{importSummary.sheets.length === 1 ? '' : 's'}:{' '}
                              {importSummary.sheets.slice(0, 4).join(', ')}
                              {importSummary.sheets.length > 4 ? '…' : ''}
                            </li>
                          )}
                          <li>✓ Colunas: {importSummary.columns.slice(0, 6).join(', ')}</li>
                          {importKind === 'fuelings' &&
                            !importSummary.columns.some((c) =>
                              /^(km|km atual|hodometro|odometro)$/i.test(
                                c.normalize('NFD').replace(/[\u0300-\u036f]/g, ''),
                              ),
                            ) && (
                              <li className="warn">! Sem coluna de km: a leitura ficará em branco até ser informada</li>
                            )}
                        </ul>
                      ) : (
                        <p>Escolha um arquivo para ver aqui as abas, colunas e linhas encontradas antes de importar.</p>
                      )}
                    </aside>
                  </div>
                  {importResult && (
                    <>
                      <p>
                        {importResult.imported != null
                          ? importResult.imported + ' registro(s) importado(s)'
                          : importResult.rows.filter((x) => x.status === 'ready').length + ' linha(s) apta(s)'}
                      </p>
                      <div className="table-scroll">
                        <table>
                          <thead>
                            <tr>
                              <th>Linha</th>
                              <th>Aba</th>
                              <th>Código</th>
                              <th>Placa</th>
                              <th>Situação</th>
                              <th>Valor</th>
                              <th>Motivo</th>
                            </tr>
                          </thead>
                          <tbody>
                            {importResult.rows.map((r) => (
                              <tr key={r.line}>
                                <td>{r.line}</td>
                                <td>{r.sheet}</td>
                                <td>{r.id ?? r.assetId}</td>
                                <td>{r.plate}</td>
                                <td>
                                  {
                                    {
                                      ready: 'Apta',
                                      duplicate: 'Duplicada',
                                      invalid: 'Inválida',
                                      imported: 'Importada',
                                      error: 'Erro',
                                    }[r.status]
                                  }
                                </td>
                                <td>
                                  {r.payload?.totalMinor != null
                                    ? brl(r.payload.totalMinor)
                                    : r.payload?.amountMinor != null
                                      ? brl(r.payload.amountMinor)
                                      : r.payload?.totalCostMinor != null
                                        ? brl(r.payload.totalCostMinor)
                                        : '—'}
                                </td>
                                <td>{r.reason}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </>
                  )}
                </section>
              )}
              {screen === 'field' && (
                <Suspense fallback={<p role="status">Carregando operação…</p>}>
                  <FieldWorkspace backend={backend} auth={auth} initial={data} />
                </Suspense>
              )}
              {screen === 'reports' && (
                <Suspense fallback={<p role="status">Carregando relatórios…</p>}>
                  <ReportsWorkspace backend={backend} auth={auth} initial={data} />
                </Suspense>
              )}
              {screen === 'analytics' && (
                <Suspense fallback={<p role="status">Carregando indicadores…</p>}>
                  <AnalyticsWorkspace backend={backend} auth={auth} initial={data} />
                </Suspense>
              )}
              {screen === 'tracking' && (
                <Suspense fallback={<p role="status">Carregando rastreamento…</p>}>
                  <TrackingWorkspace backend={backend} auth={auth} initial={data} />
                </Suspense>
              )}
              {['finance', 'receivables', 'payables', 'freight-receivables'].includes(screen) && (
                <section className="content-panel p6-filters">
                  <h2>Filtrar por competência</h2>
                  <div className="field-grid">
                    <label>
                      Veículo
                      <select
                        value={financialScope.assetId}
                        onChange={(e) => {
                          setChosen(null);
                          setPage(1);
                          setFinancialScope((v) => ({ ...v, assetId: e.target.value }));
                        }}
                      >
                        <option value="">Todos os veículos</option>
                        {vehicles.map((v) => (
                          <option key={v.assetId} value={v.assetId}>
                            {v.plate} · {v.assetId}
                          </option>
                        ))}
                      </select>
                    </label>
                    {[
                      ['from', 'De'],
                      ['to', 'Até'],
                    ].map(([k, l]) => (
                      <label key={k}>
                        {l}
                        <input
                          type="date"
                          value={financialScope[k]}
                          onChange={(e) => {
                            setChosen(null);
                            setPage(1);
                            setFinancialScope((v) => ({ ...v, [k]: e.target.value }));
                          }}
                        />
                      </label>
                    ))}
                  </div>
                  <button
                    className="secondary"
                    onClick={() => {
                      setPage(1);
                      setChosen(null);
                      setFinancialScope({ assetId: '', from: '', to: '' });
                    }}
                  >
                    Limpar filtros
                  </button>
                  <p>Registros antigos sem data de competência são exibidos somente sem filtro de data.</p>
                  <div className="p6-totals">
                    <strong
                      className="semantic-value"
                      data-tone={screen === 'finance' ? 'good' : screen === 'payables' ? 'warn' : 'info'}
                    >
                      {screen === 'finance'
                        ? 'Receitas: + ' +
                          brl(
                            allRows
                              .filter((r) => unwrap(r).direction === 'income')
                              .reduce((n, r) => n + unwrap(r).amountMinor, 0),
                          )
                        : (screen === 'payables' ? 'A pagar: ' : 'A receber: ') +
                          brl(allRows.reduce((n, r) => n + (unwrap(r).balanceMinor ?? 0), 0))}
                    </strong>
                    {screen === 'finance' && (
                      <strong className="semantic-value" data-tone="danger">
                        Despesas: −{' '}
                        {brl(
                          allRows
                            .filter((r) => unwrap(r).direction === 'expense')
                            .reduce((n, r) => n + unwrap(r).amountMinor, 0),
                        )}
                      </strong>
                    )}
                  </div>
                </section>
              )}
              {screen !== 'overview' &&
                screen !== 'fleet-import' &&
                screen !== 'tracking' &&
                screen !== 'field' &&
                screen !== 'analytics' &&
                screen !== 'reports' && (
                  <section className="content-panel">
                    <div className="section-header">
                      <div>
                        <h2>
                          {screen === 'inventory'
                            ? 'Posição atual de estoque'
                            : screen === 'reports'
                              ? 'Emissões registradas'
                              : screen === 'settings'
                                ? 'Cópias de segurança'
                                : 'Registros'}
                        </h2>
                        <p>
                          {paged.total} registro{paged.total === 1 ? '' : 's'} {search ? '· filtrados' : ''}
                        </p>
                      </div>
                      <div className="panel-actions">
                        {(allRows.length > 0 || search) && (
                          <label className="search-label">
                            <span className="sr-only">Buscar registros</span>
                            <Icon name="search" size={16} />
                            <input
                              type="search"
                              placeholder="Pesquisar nesta lista…"
                              value={search}
                              onChange={(e) => {
                                setSearch(e.target.value);
                                setChosen(null);
                              }}
                            />
                          </label>
                        )}
                        {actions
                          .filter(
                            (a) =>
                              !selected || ['create', 'addExpense', 'backup', 'csv', 'issue', 'receive'].includes(a),
                          )
                          .filter((a) => !(a === primaryAction && !filtered.length && !search && !selected))
                          .slice(0, 2)
                          .map((a) => (
                            <button
                              className={a === 'save' || a === 'create' || a === 'addExpense' ? 'primary' : 'secondary'}
                              key={a}
                              onClick={() => openAction(a)}
                              type="button"
                            >
                              {buttonLabel(a)}
                            </button>
                          ))}
                      </div>
                    </div>
                    {screen === 'settings' && (
                      <p className="help-banner">
                        As cópias do navegador ficam no armazenamento local deste dispositivo. Para não perder dados ao
                        limpar o navegador, mantenha uma cópia externa conforme sua política de backup.
                      </p>
                    )}
                    {!filtered.length ? (
                      <div className="empty-view">
                        <span className="empty-symbol">
                          <Icon
                            name={
                              screen === 'settings'
                                ? 'shield'
                                : screen === 'reports'
                                  ? 'reports'
                                  : screen === 'work-orders'
                                    ? 'work-orders'
                                    : screen === 'inventory'
                                      ? 'inventory'
                                      : 'fleet'
                            }
                            size={25}
                          />
                        </span>
                        <h3>
                          {search
                            ? 'Nenhum resultado para sua pesquisa'
                            : Object.values(financialScope ?? {}).some(Boolean) &&
                                ['finance', 'payables', 'analytics'].includes(screen)
                              ? 'Nenhum registro para os filtros escolhidos'
                              : (EMPTY_COPY[screen]?.[0] ?? 'Nenhum registro em ' + title)}
                        </h3>
                        <p>
                          {search
                            ? 'Tente outro termo ou limpe a busca para ver todos os registros.'
                            : (EMPTY_COPY[screen]?.[1] ?? 'Quando houver registros, eles aparecem aqui.')}
                        </p>
                        {search ? (
                          <button className="secondary empty-action" type="button" onClick={() => setSearch('')}>
                            Limpar pesquisa
                          </button>
                        ) : (
                          <div className="empty-actions">
                            {primaryAction && screen !== 'readings' && (
                              <button
                                className="primary empty-action"
                                type="button"
                                onClick={() => openAction(primaryAction)}
                              >
                                {buttonLabel(primaryAction)}
                              </button>
                            )}
                            {['fleet', 'fuelings', 'work-orders'].includes(screen) && (
                              <button
                                className="secondary empty-action"
                                type="button"
                                onClick={() => navigate('fleet-import')}
                              >
                                Importar planilhas <Icon name="arrow" size={16} />
                              </button>
                            )}
                            {screen === 'readings' && (
                              <button
                                className="secondary empty-action"
                                type="button"
                                onClick={() => navigate('fleet')}
                              >
                                Ir para Frota e Máquinas <Icon name="arrow" size={16} />
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="table-scroll">
                        <table>
                          <caption className="sr-only">
                            {title} — {filtered.length} registros
                          </caption>
                          <thead>
                            <tr>
                              {(columns[screen] ?? []).map(([key, label]) => (
                                <th scope="col" key={key}>
                                  {label}
                                </th>
                              ))}
                              <th scope="col">Detalhes</th>
                            </tr>
                          </thead>
                          <tbody>
                            {paged.rows.map((row) => (
                              <tr
                                key={recordId(row)}
                                data-critical={criticalRow(unwrap(row), row.due) || undefined}
                                className={chosen === recordId(row) ? 'selected-row' : ''}
                              >
                                <React.Fragment>
                                  {(columns[screen] ?? []).map(([key]) => (
                                    <td key={key}>
                                      <span
                                        className={isStateKey(key) ? 'status-pill semantic-pill' : 'semantic-value'}
                                        data-tone={cellTone(key, columnValue(row, key), unwrap(row), screen)}
                                      >
                                        {moneySign(key, columnValue(row, key), unwrap(row), screen)}
                                        {moneySign(key, columnValue(row, key), unwrap(row), screen) ? ' ' : ''}
                                        {key === 'customerId' && customerNames[columnValue(row, key)]
                                          ? customerNames[columnValue(row, key)]
                                          : ['assetId', 'vehicleAssetId'].includes(key) &&
                                              screen !== 'fleet' &&
                                              plateById.has(columnValue(row, key))
                                            ? plateById.get(columnValue(row, key)) + ' · ' + columnValue(row, key)
                                            : formatValue(columnValue(row, key), key)}
                                      </span>
                                    </td>
                                  ))}
                                </React.Fragment>
                                <td>
                                  <button
                                    className="row-action"
                                    disabled={loading || busy}
                                    onClick={() => {
                                      setChosen(chosen === recordId(row) ? null : recordId(row));
                                      setPanel(null);
                                      setMessage(null);
                                    }}
                                    aria-label={'Ver detalhes de ' + recordId(row)}
                                    type="button"
                                  >
                                    {chosen === recordId(row) ? 'Ocultar' : 'Ver detalhes'}{' '}
                                    <Icon name="chevron" size={15} />
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                    {paged.total > 0 && (
                      <div className="pagination-bar" aria-label="Paginação de registros">
                        <span role="status">
                          Página {paged.page} de {paged.pages} · {paged.total} registros
                        </span>
                        <label>
                          Por página
                          <select
                            aria-label="Registros por página"
                            value={pageSize}
                            onChange={(e) => {
                              setPageSize(Number(e.target.value));
                              setPage(1);
                              setChosen(null);
                            }}
                          >
                            {[25, 50, 100].map((n) => (
                              <option key={n} value={n}>
                                {n}
                              </option>
                            ))}
                          </select>
                        </label>
                        <div className="page-actions">
                          <button
                            className="secondary"
                            disabled={paged.page <= 1 || loading}
                            onClick={() => {
                              setPage(paged.page - 1);
                              setChosen(null);
                            }}
                          >
                            Anterior
                          </button>
                          <button
                            className="secondary"
                            disabled={paged.page >= paged.pages || loading}
                            onClick={() => {
                              setPage(paged.page + 1);
                              setChosen(null);
                            }}
                          >
                            Próxima
                          </button>
                        </div>
                      </div>
                    )}
                    {screen === 'fuelings' && selected && permitted.correct && (
                      <form
                        key={selected.id}
                        className="content-panel"
                        onSubmit={async (e) => {
                          e.preventDefault();
                          const form = new FormData(e.currentTarget);
                          setBusy(true);
                          try {
                            await backend.action({
                              auth,
                              screenId: screen,
                              action: 'correct',
                              input: {
                                id: selected.id,
                                expectedVersion: selected.version,
                                odometer: Number(form.get('km')),
                                reason: form.get('reason'),
                              },
                            });
                            setChosen(null);
                            setRefresh((n) => n + 1);
                          } catch (e) {
                            setError(e.message);
                          } finally {
                            setBusy(false);
                          }
                        }}
                      >
                        <label>
                          Quilometragem corrigida
                          <input
                            required
                            type="number"
                            min="0"
                            step="any"
                            name="km"
                            defaultValue={unwrap(selected).odometer}
                          />
                        </label>
                        <label>
                          Justificativa
                          <input required name="reason" maxLength="300" />
                        </label>
                        <button disabled={busy}>Corrigir leitura</button>
                      </form>
                    )}
                    {screen === 'fleet' && selected && (
                      <VehicleSheet
                        key={recordId(selected)}
                        vehicle={unwrap(selected)}
                        backend={backend}
                        auth={auth}
                        meta={meta}
                        profile={profile}
                        navigate={navigate}
                        refresh={refresh}
                      />
                    )}
                    {selected && (
                      <div className="record-detail">
                        <div>
                          <p className="eyebrow">REGISTRO SELECIONADO</p>
                          <h3>
                            {unwrap(selected)?.title ??
                              unwrap(selected)?.name ??
                              unwrap(selected)?.plate ??
                              recordId(selected)}
                          </h3>
                          <p>
                            Identificador: {recordId(selected)}
                            {selected.version != null ? ' · Revisão ' + selected.version : ''}
                          </p>
                        </div>
                        <div className="detail-actions">
                          {actions
                            .filter((a) => !(a === 'create') && !(a === 'save' && screen === 'fleet'))
                            .map((a) => (
                              <button
                                key={a}
                                type="button"
                                className={isDestructive(screen, a) ? 'danger-action' : 'secondary'}
                                onClick={() => openAction(a)}
                              >
                                {screen === 'tires' && a === 'remove' ? 'Retirar pneu' : (ACTION_LABELS[a] ?? a)}
                              </button>
                            ))}
                          {screen === 'fleet' && actions.includes('save') && (
                            <button className="secondary" onClick={() => openAction('save')}>
                              Editar veículo
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                    {screen === 'freights' && selected && (
                      <section className="freight-detail" aria-label="Detalhamento do frete">
                        <h3>Resumo da viagem</h3>
                        <div className="freight-detail-grid">
                          <div>
                            <small>Cliente</small>
                            <strong>{unwrap(selected).customerPartyId}</strong>
                          </div>
                          <div>
                            <small>Carga</small>
                            <strong>{unwrap(selected).cargoDescription}</strong>
                          </div>
                          <div>
                            <small>Veículo</small>
                            <strong>{unwrap(selected).vehicleAssetId || 'Aguardando despacho'}</strong>
                          </div>
                          <div>
                            <small>Motorista</small>
                            <strong>{unwrap(selected).driverPartyId || 'Aguardando despacho'}</strong>
                          </div>
                          <div>
                            <small>Saída / chegada</small>
                            <strong>
                              {unwrap(selected).odometerStart ?? '—'} / {unwrap(selected).odometerEnd ?? '—'} km
                            </strong>
                          </div>
                          <div>
                            <small>Distância percorrida</small>
                            <strong>{unwrap(selected).distanceKm ?? '—'} km</strong>
                          </div>
                          <div>
                            <small>Receita prevista</small>
                            <strong>{brl(unwrap(selected).priceMinor)}</strong>
                          </div>
                          <div>
                            <small>Despesas</small>
                            <strong>{brl(unwrap(selected).expenseMinor)}</strong>
                          </div>
                          <div>
                            <small>Resultado estimado</small>
                            <strong>{brl(unwrap(selected).marginMinor)}</strong>
                          </div>
                        </div>
                        <div className="freight-detail-history">
                          <div>
                            <h4>Andamento</h4>
                            {(unwrap(selected).statusEvents ?? []).length ? (
                              <ol>
                                {unwrap(selected).statusEvents.map((x, i) => (
                                  <li key={i}>
                                    <strong>{formatValue(x.status, 'status')}</strong> ·{' '}
                                    {new Date(x.occurredAt).toLocaleString('pt-BR')}{' '}
                                    {x.location ? ' · ' + x.location : ''} {x.notes ? ' — ' + x.notes : ''}
                                  </li>
                                ))}
                              </ol>
                            ) : (
                              <p>Nenhum evento informado.</p>
                            )}
                          </div>
                          <div>
                            <h4>Ocorrências</h4>
                            {(unwrap(selected).incidents ?? []).length ? (
                              <ol>
                                {unwrap(selected).incidents.map((x) => (
                                  <li key={x.id}>
                                    <strong>{x.type}</strong> · {x.description} · Custo estimado {brl(x.costMinor)}
                                  </li>
                                ))}
                              </ol>
                            ) : (
                              <p>Nenhuma ocorrência registrada.</p>
                            )}
                          </div>
                          <div>
                            <h4>Despesas lançadas</h4>
                            {(unwrap(selected).expenses ?? []).length ? (
                              <ol>
                                {unwrap(selected).expenses.map((x) => (
                                  <li key={x.id}>
                                    {x.description} — {brl(x.amountMinor)} ({x.category})
                                  </li>
                                ))}
                              </ol>
                            ) : (
                              <p>Nenhuma despesa lançada.</p>
                            )}
                          </div>
                        </div>
                      </section>
                    )}
                    {screen === 'equipment' && selected && (
                      <section className="freight-detail">
                        <h3>Histórico de inspeções</h3>
                        {(unwrap(selected).inspections ?? []).length ? (
                          <ol>
                            {unwrap(selected).inspections.map((i) => (
                              <li key={i.id}>
                                {shortDate(i.performedAt)} · {formatValue(i.result, 'inspectionStatus')} · {i.inspector}{' '}
                                — {i.notes}
                              </li>
                            ))}
                          </ol>
                        ) : (
                          <p>Nenhuma inspeção registrada.</p>
                        )}
                      </section>
                    )}
                    {screen === 'equipment-plans' && selected && (
                      <section className="freight-detail">
                        <h3>Histórico de manutenção</h3>
                        {(unwrap(selected).history ?? []).length ? (
                          <ol>
                            {unwrap(selected).history.map((i) => (
                              <li key={i.id}>
                                {shortDate(i.occurredAt)} · {i.hourmeter} h · {i.notes} · {brl(i.costMinor)}
                              </li>
                            ))}
                          </ol>
                        ) : (
                          <p>Nenhum serviço registrado.</p>
                        )}
                      </section>
                    )}
                    {screen === 'service-orders' && selected && (
                      <CommercialEvidence
                        key={recordId(selected)}
                        backend={backend}
                        auth={auth}
                        record={selected}
                        company={data?.company}
                        onChanged={async () => {
                          setData(await backend.load({ screenId: screen, auth }));
                          setRefresh((n) => n + 1);
                        }}
                      />
                    )}
                    {screen === 'work-orders' && selected && (
                      <p className="help-banner">
                        As ações disponíveis seguem a etapa atual da OS. Para avançar, autorize, inicie e conclua a
                        ordem conforme seu estado.
                      </p>
                    )}
                    {screen === 'freights' && (
                      <p className="help-banner">
                        Use veículos e motoristas cadastrados. Despesas entram no financeiro canônico. O resultado é
                        estimado sobre o valor contratado, não o recebido.
                      </p>
                    )}
                    {screen === 'inventory' && (
                      <div className="footer-actions">
                        {['receive', 'consume', 'reserve', 'release']
                          .filter((a) => actions.includes(a))
                          .map((a) => (
                            <button key={a} type="button" className="secondary" onClick={() => openAction(a)}>
                              {ACTION_LABELS[a]}
                            </button>
                          ))}
                      </div>
                    )}
                  </section>
                )}
            </>
          )}
        </main>
      </div>
      <nav className="p4-quick-nav" aria-label="Atalhos móveis">
        {[
          ['overview', 'Início'],
          ['fleet', 'Frota'],
          ['field', 'Campo'],
          ['schedule', 'Agenda'],
        ]
          .filter(([id]) => meta.navigation.some((n) => n.id === id))
          .map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-current={screen === id ? 'page' : undefined}
              onClick={() => navigate(id)}
            >
              <Icon name={id} size={20} />
              {label}
            </button>
          ))}
      </nav>
      {panel && (
        <div
          className={'overlay ' + (isDestructive(screen, panel) ? 'critical-overlay' : 'drawer-overlay')}
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) closePanel();
          }}
        >
          <section className="form-panel" role="dialog" aria-modal="true" aria-labelledby="form-heading">
            <div className="form-head">
              <div>
                <span className="eyebrow">{title.toLocaleUpperCase('pt-BR')}</span>
                <h2 id="form-heading">{actionTitle(screen, panel, selected)}</h2>
                <p>{selected ? 'Registro: ' + recordId(selected) : 'Preencha os campos e confirme a ação.'}</p>
              </div>
              <button
                className="close"
                aria-label="Fechar formulário"
                type="button"
                disabled={busy}
                onClick={closePanel}
              >
                <Icon name="close" size={19} />
              </button>
            </div>
            <form onSubmit={submitAction}>
              <div className="field-grid">
                {actionFields.length ? (
                  actionFields
                    .filter((field) => !field.showIf || field.showIf(draft))
                    .map((field) => (
                      <label key={field.key} className={field.type === 'textarea' ? 'wide-field' : ''}>
                        <span>
                          {field.label}
                          {field.required ? ' *' : ''}
                          {field.help && <HelpTip text={field.help} />}
                        </span>
                        {field.type === 'textarea' ? (
                          <textarea
                            rows={4}
                            value={draft[field.key] ?? ''}
                            onChange={(e) => setDraft((d) => ({ ...d, [field.key]: e.target.value }))}
                          />
                        ) : field.type === 'select' ? (
                          <select
                            data-testid={'field-' + field.key.replaceAll('.', '-')}
                            value={draft[field.key] ?? ''}
                            required={field.required}
                            onChange={(e) =>
                              setDraft((d) => ({
                                ...d,
                                [field.key]: e.target.value,
                                ...(field.key === 'trigger.metric' ? { 'trigger.baseline': '' } : {}),
                                ...(field.key === 'billingMode' && e.target.value === 'fixed'
                                  ? { estimatedUnits: '1' }
                                  : {}),
                              }))
                            }
                          >
                            {!field.options?.length && <option value="">Nenhuma opção disponível</option>}
                            {(field.options ?? []).map((o) => (
                              <option key={o.value} value={o.value}>
                                {o.label}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <input
                            data-testid={'field-' + field.key.replaceAll('.', '-')}
                            type={
                              field.type === 'baseline'
                                ? draft['trigger.metric'] === 'calendar-days'
                                  ? 'date'
                                  : 'number'
                                : field.type === 'money' || field.type === 'number'
                                  ? 'number'
                                  : field.type === 'date'
                                    ? 'date'
                                    : field.type === 'datetime-local'
                                      ? 'datetime-local'
                                      : 'text'
                            }
                            step={
                              field.type === 'money'
                                ? '0.01'
                                : field.type === 'number' || field.type === 'baseline'
                                  ? 'any'
                                  : undefined
                            }
                            min={field.min}
                            required={field.required}
                            readOnly={field.readOnly}
                            placeholder={field.placeholder}
                            value={draft[field.key] ?? ''}
                            onChange={(e) => setDraft((d) => ({ ...d, [field.key]: e.target.value }))}
                          />
                        )}
                      </label>
                    ))
                ) : (
                  <p className="wide-field">Esta operação não exige informações adicionais.</p>
                )}
              </div>
              {billing && (
                <div className="live-total" aria-live="polite">
                  <span>Orçamento</span>
                  <strong>
                    {Number.isFinite(estimate) && estimate > 0
                      ? estimate.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
                      : '—'}
                  </strong>
                  <small>
                    {draft.billingMode === 'fixed'
                      ? 'Valor fechado'
                      : Number.isFinite(estimate) && estimate > 0
                        ? draft.estimatedUnits +
                          ' × ' +
                          Number(String(draft.rateMinor).replace(',', '.')).toLocaleString('pt-BR', {
                            style: 'currency',
                            currency: 'BRL',
                          })
                        : 'Informe valor e quantidade'}
                  </small>
                </div>
              )}
              {isDestructive(screen, panel) && (
                <p className="destructive-note">
                  A operação pode alterar dados existentes. Haverá uma confirmação antes de executar.
                </p>
              )}
              {error && (
                <p className="error-text" role="alert">
                  {error}
                </p>
              )}
              <div className="form-actions">
                <button className="secondary" type="button" disabled={busy} onClick={closePanel}>
                  Voltar
                </button>
                <button
                  className={isDestructive(screen, panel) ? 'danger-button' : 'primary'}
                  type="submit"
                  disabled={busy || actionFields.some((f) => f.required && f.type === 'select' && !f.options?.length)}
                >
                  {busy ? 'Salvando…' : actionSubmitLabel(screen, panel, selected)}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}
if (globalThis.__ARTISYS_REMOTE__ && 'serviceWorker' in navigator)
  navigator.serviceWorker.register('/sw.js').catch(() => {});
createRoot(document.getElementById('root')).render(
  <>
    <App />
    <UpdaterPanel />
  </>,
);
