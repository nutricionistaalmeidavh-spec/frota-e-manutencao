import React from 'react';
import { trackingSummary } from '../src/dashboard.js';
import { Icon } from './icons.jsx';
import { metrics, numeric } from './record-format.js';
import { AnimatedMoney } from './ui-polish.jsx';
import { metricTone, moneySign } from './ui-semantics.mjs';
import { OverviewActions, greeting, isHidden } from './ux.jsx';
import { MonthlyResults } from './vehicle-sheet.jsx';

const tourSteps = [
  ['fleet', '1. Cadastre os veículos', 'Informe placa e leituras iniciais.'],
  ['preventive-plans', '2. Planeje as manutenções', 'Crie os intervalos preventivos.'],
  ['field', '3. Organize a operação', 'Configure checklists e acompanhe a disponibilidade.'],
  ['finance', '4. Acompanhe os custos', 'Registre despesas e consulte os indicadores.'],
];

/** Painel inicial: primeiros passos, ações do dia, resultado do mês, alertas e números. */
export function OverviewScreen({
  tour,
  tourForced,
  data,
  meta,
  navigate,
  setTour,
  auth,
  setTourForced,
  profile,
  trackingData,
}) {
  return (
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
            <h2>{Number(data?.cards?.vehicles) > 0 ? 'Continue seu controle de frota' : 'Por onde começar?'}</h2>
            <p>Do cadastro ao acompanhamento: cada registro alimenta os próximos passos do controle operacional.</p>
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
  );
}
