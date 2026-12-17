import React, { useEffect, useState } from 'react';
import { Icon } from './icons.jsx';

/* Ajuda contextual: explicação curta atrás de um (?) em vez de texto fixo na tela.
   É um span com role=button (e não <button>) para não roubar a associação do <label> que envolve o campo. */
export function HelpTip({ text }) {
  const [open, setOpen] = useState(false);
  if (!text) return null;
  return (
    <span className="help-tip-wrap">
      <span
        role="button"
        tabIndex={0}
        className="help-tip"
        aria-label="Mais informações"
        aria-expanded={open}
        title={text}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            e.stopPropagation();
            setOpen((v) => !v);
          }
          if (e.key === 'Escape') setOpen(false);
        }}
        onBlur={() => setOpen(false)}
      >
        ?
      </span>
      <span className="help-pop" role="tooltip" hidden={!open}>
        {text}
      </span>
    </span>
  );
}

/* Perfil de operação: esconde do menu o que o tipo de empresa não usa. Os dados continuam intactos. */
export const PROFILES = [
  { id: 'completo', label: 'Completo' },
  { id: 'munck', label: 'Locação de munck' },
  { id: 'frete', label: 'Transporte e fretes' },
];
const HIDDEN = {
  completo: [],
  munck: ['freights', 'drivers', 'freight-routes', 'freight-contracts', 'freight-receivables', 'tires'],
  frete: ['customers', 'service-team', 'equipment', 'equipment-plans', 'service-orders', 'receivables'],
};
export const NAV_SECTIONS = [
  { name: 'HOJE', items: ['overview', 'schedule', 'tracking'] },
  {
    name: 'FROTA',
    items: ['fleet', 'fuelings', 'readings', 'tires', 'documents', 'fleet-administration', 'equipment'],
  },
  {
    name: 'MANUTENÇÃO',
    items: ['preventive-plans', 'equipment-plans', 'work-orders', 'checklists', 'field', 'inventory'],
  },
  { name: 'SERVIÇOS A CLIENTES', items: ['service-orders', 'customers', 'service-team', 'receivables'] },
  {
    name: 'FRETES',
    items: ['freights', 'drivers', 'driver-workspace', 'freight-routes', 'freight-contracts', 'freight-receivables'],
  },
  { name: 'GESTÃO', items: ['finance', 'payables', 'analytics', 'reports'] },
  { name: 'AJUSTES', items: ['suppliers', 'fleet-import', 'settings'] },
];
const KEY = 'artisys.frota.perfil';
export function isHidden(profile, id) {
  return (HIDDEN[profile] ?? []).includes(id);
}
export function navSectionsFor(profile, available) {
  return NAV_SECTIONS.map((s) => ({
    ...s,
    items: s.items.filter((id) => !isHidden(profile, id) && available(id)),
  })).filter((s) => s.items.length);
}
export function useProfile() {
  const [profile, setProfile] = useState(() => {
    try {
      return localStorage.getItem(KEY) || 'completo';
    } catch {
      return 'completo';
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(KEY, profile);
    } catch {}
  }, [profile]);
  return [HIDDEN[profile] ? profile : 'completo', setProfile];
}
export function ProfileSwitch({ profile, onChange }) {
  return (
    <label className="profile-switch">
      <span>
        Perfil da operação{' '}
        <HelpTip text="Mostra só os módulos que a sua empresa usa. Trocar o perfil não apaga nenhum dado." />
      </span>
      <select data-testid="profile-switch" value={profile} onChange={(e) => onChange(e.target.value)}>
        {PROFILES.map((p) => (
          <option key={p.id} value={p.id}>
            {p.label}
          </option>
        ))}
      </select>
    </label>
  );
}

/* Visão geral orientada a ação: o que precisa de atenção hoje, cada card leva à lista certa. */
const brl = (v) => (Number(v || 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const n = (v) => Number(v || 0);
export function greeting(date = new Date()) {
  const h = date.getHours();
  return h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';
}
export function overviewActions(cards = {}, profile = 'completo', tracking = null) {
  const list = [
    {
      key: 'maintenanceDue',
      go: 'preventive-plans',
      label: 'Manutenções vencidas',
      value: n(cards.maintenanceDue),
      tone: n(cards.maintenanceDue) > 0 ? 'danger' : n(cards.maintenanceUpcoming) > 0 ? 'warn' : 'good',
      help: 'Planos preventivos cujo km, horímetro ou prazo já passou do limite.',
      text:
        n(cards.maintenanceDue) > 0
          ? 'Abra os planos e gere a ordem de serviço.'
          : n(cards.maintenanceUpcoming) > 0
            ? n(cards.maintenanceUpcoming) +
              (n(cards.maintenanceUpcoming) === 1 ? ' revisão próxima' : ' revisões próximas') +
              ' do vencimento.'
            : 'Nenhuma revisão vencida.',
      cta: 'Ver planos',
    },
    {
      key: 'openWorkOrders',
      go: 'work-orders',
      label: 'Manutenções em aberto',
      value: n(cards.openWorkOrders),
      tone: n(cards.openWorkOrders) > 0 ? 'warn' : 'good',
      help: 'Ordens de manutenção abertas, autorizadas ou em execução.',
      text:
        n(cards.openWorkOrders) > 0 ? 'Acompanhe até a conclusão para lançar o custo.' : 'Nenhuma manutenção pendente.',
      cta: 'Ver manutenções',
    },
    {
      key: 'commercialBalanceMinor',
      go: 'receivables',
      label: 'A receber de clientes',
      value: brl(cards.commercialBalanceMinor),
      tone: n(cards.commercialBalanceMinor) > 0 ? 'info' : 'good',
      help: 'Serviços concluídos ainda não pagos, já descontadas as baixas parciais.',
      text: n(cards.commercialBalanceMinor) > 0 ? 'Registre os recebimentos conforme forem pagos.' : 'Nada em aberto.',
      cta: 'Ver recebíveis',
    },
    {
      key: 'expiredDocuments',
      go: 'documents',
      label: 'Documentos vencidos',
      value: n(cards.expiredDocuments),
      tone: n(cards.expiredDocuments) > 0 ? 'danger' : 'good',
      help: 'Licenciamento, seguro e outros documentos com validade já expirada.',
      text:
        n(cards.expiringDocuments) > 0
          ? n(cards.expiringDocuments) + ' a vencer em breve.'
          : 'Nenhum vencimento próximo.',
      cta: 'Ver documentos',
    },
  ];
  if (tracking)
    list.push({
      key: 'trackingOffline',
      go: 'tracking',
      label: 'Caminhões sem sinal',
      value: tracking.count ?? '—',
      tone: tracking.count == null ? 'info' : tracking.count > 0 ? 'danger' : 'good',
      help: 'Dispositivos vinculados ativos sem GPS recente ou ausentes. Servidor indisponível não equivale a zero.',
      text: tracking.label,
      cta: 'Ver rastreamento',
    });
  return list.filter((c) => !isHidden(profile, c.go));
}
export function OverviewActions({ cards, profile, navigate, tracking }) {
  return (
    <div className="action-grid">
      {overviewActions(cards, profile, tracking).map((c) => (
        <article key={c.key} className={'action-card tone-' + c.tone} data-testid={'action-' + c.key}>
          <div className="action-top">
            <span>{c.label}</span>
            <HelpTip text={c.help} />
          </div>
          <strong>{c.value}</strong>
          <p>{c.text}</p>
          <button type="button" onClick={() => navigate(c.go)}>
            {c.cta} <Icon name="arrow" size={15} />
          </button>
        </article>
      ))}
    </div>
  );
}

/* Textos de tela vazia específicos, com a ação que inicia o fluxo. */
export const EMPTY_COPY = {
  fleet: [
    'Sua frota começa aqui',
    'Cadastre o primeiro caminhão ou traga todos de uma vez pela importação de planilhas.',
  ],
  fuelings: [
    'Nenhum abastecimento ainda',
    'Registre o primeiro ou importe as planilhas de combustível que você já tem.',
  ],
  readings: [
    'Nenhuma leitura registrada',
    'Registre as leituras de km e horas. O GPS não modifica o hodômetro cadastrado.',
  ],
  'preventive-plans': [
    'Nenhum plano de revisão',
    'Crie um plano por km, horímetro ou prazo e o sistema avisa quando estiver vencendo.',
  ],
  'work-orders': [
    'Nenhuma manutenção registrada',
    'Abra uma manutenção para registrar peças, serviços e o custo de cada caminhão.',
  ],
  'service-orders': [
    'Nenhum serviço para cliente ainda',
    'Crie o primeiro serviço: o orçamento é calculado na hora e vira PDF para o cliente.',
  ],
  customers: ['Nenhum cliente cadastrado', 'Cadastre os clientes para usar nos orçamentos e ordens de serviço.'],
  receivables: ['Nada a receber', 'Os serviços concluídos aparecem aqui até serem pagos.'],
  equipment: [
    'Nenhum equipamento cadastrado',
    'Cadastre o munck de cada caminhão para controlar inspeções e horímetro do equipamento.',
  ],
  documents: [
    'Nenhum documento cadastrado',
    'Cadastre licenciamento, seguro e laudos para receber aviso antes do vencimento.',
  ],
  settings: [
    'Nenhuma cópia de segurança criada',
    'Crie uma cópia para poder recuperar os dados salvos neste dispositivo.',
  ],
};
export const PRIMARY_LABELS = {
  'service-orders': 'Novo serviço',
  customers: 'Novo cliente',
  equipment: 'Novo equipamento',
  'service-team': 'Novo operador',
  'equipment-plans': 'Nova preventiva do equipamento',
  checklists: 'Novo checklist',
  finance: 'Registrar despesa',
};

/* Assistente de importação: passos visíveis em vez de um bloco de texto técnico. */
export function ImportSteps({ hasFile, hasPreview, imported }) {
  const steps = [
    ['Tipo e caminhão', true],
    ['Arquivo', hasFile],
    ['Conferir e importar', imported],
  ];
  const current = !hasFile ? 1 : !imported ? 2 : 3;
  return (
    <ol className="import-steps" aria-label="Etapas da importação">
      {steps.map(([label, done], i) => (
        <li
          key={label}
          className={(done && i + 1 < current) || imported ? 'done' : i + 1 === current ? 'on' : ''}
          aria-current={i + 1 === current ? 'step' : undefined}
        >
          <span>{(done && i + 1 < current) || imported ? '✓' : i + 1}</span>
          {label}
          {i === 2 && hasPreview && !imported ? ' · conferido' : ''}
        </li>
      ))}
    </ol>
  );
}
export function summarizeImport(rows) {
  if (!rows?.length) return null;
  const header = rows[0].map((h) => String(h).trim()),
    body = rows.slice(1);
  const sheetCol = header.findIndex((h) => h.toLowerCase() === 'aba');
  const sheets = sheetCol >= 0 ? [...new Set(body.map((r) => r[sheetCol]).filter(Boolean))] : [];
  return { columns: header.filter((_, i) => i !== sheetCol), lines: body.length, sheets };
}
