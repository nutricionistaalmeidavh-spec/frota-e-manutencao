import { Activation } from './activation.jsx';
import { ReadingHistory } from './reading-history.jsx';
import { Accounts, SignedDocuments } from './accounts.jsx';
import { DriverWorkspace } from './driver-workspace.jsx';
import { FleetAdministration } from './fleet-administration.jsx';
import { BackupSettings } from './backup-settings.jsx';
import { CompanySettings } from './company-settings.jsx';
import './p6.css';
import {
  PAGED_COLLECTIONS,
  PAGED_LEDGERS,
  paginateRows,
  searchRows,
  lookupDependencies,
} from '../src/ux-performance.js';
import './p4.css';

import React, { useEffect, useMemo, useRef, useState, lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import {
  ACTION_LABELS,
  allowedActions,
  buildActionInput,
  defaultDraft,
  getActionFields,
  isDestructive,
} from './action-model.mjs';
import { ActionDrawer } from './action-drawer.jsx';
import { LoginScreen, PairingScreen } from './auth-screens.jsx';
import { FleetImportScreen, useFleetImport } from './fleet-import-screen.jsx';
import { LedgerFilters } from './ledger-filters.jsx';
import { OverviewScreen } from './overview-screen.jsx';
import { columns, getRows, recordId, screenHelp, unwrap } from './record-format.js';
import { RecordsScreen } from './records-screen.jsx';
import { Icon } from './icons.jsx';
import { ProfileSwitch, useProfile, navSectionsFor, isHidden } from './ux.jsx';
import './ux.css';
import { trackingSummary, TRACKING_POLL_MS } from '../src/dashboard.js';
import './styles.css';
import './premium.css';
import './ui-polish.css';
import { DesktopNavigation, useNavigationPreferences, LoadingSkeleton } from './ui-polish.jsx';
import { useSession } from './use-session.js';
import { UpdaterPanel } from './updater.jsx';
import { MobileAccess } from './mobile-access.jsx';

const FieldWorkspace = lazy(() => import('./field-workspace.jsx').then((m) => ({ default: m.FieldWorkspace })));
const ReportsWorkspace = lazy(() => import('./reports-workspace.jsx').then((m) => ({ default: m.ReportsWorkspace })));
const AnalyticsWorkspace = lazy(() =>
  import('./analytics-workspace.jsx').then((m) => ({ default: m.AnalyticsWorkspace })),
);
const TrackingWorkspace = lazy(() => import('./tracking.jsx').then((m) => ({ default: m.TrackingWorkspace })));
function alertCounts(overview, meta) {
  const counts = {};
  for (const a of overview.alerts ?? [])
    if (meta.navigation.some((n) => n.id === a.screen))
      counts[a.screen] = (counts[a.screen] ?? 0) + Number(a.count ?? 0);
  return counts;
}
function App() {
  const [profile, setProfile] = useProfile();
  const { compact, setCompact, closedGroups, toggleGroup } = useNavigationPreferences();
  const [trackingData, setTrackingData] = useState(null),
    [navAlerts, setNavAlerts] = useState({});
  const [financialScope, setFinancialScope] = useState({ assetId: '', from: '', to: '' });
  const [meta, setMeta] = useState(null),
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
  const session = useSession({
    busy,
    setBusy,
    setError,
    onLogout: () => {
      setMeta(null);
      setData(null);
      setChosen(null);
      setPanel(null);
    },
  });
  const { backend, auth, hasUsers, needsPairing, logout } = session;
  const fleetImport = useFleetImport({
    backend,
    auth,
    busy,
    setBusy,
    setError,
    onImported: () => setRefresh((n) => n + 1),
  });
  const isLedger = PAGED_LEDGERS.includes(screen),
    serverPaged = isLedger || Object.hasOwn(PAGED_COLLECTIONS, screen);
  const screenContext = () => ({
    ...(isLedger && financialScope),
    ...(serverPaged && { page: { limit: pageSize, offset: (page - 1) * pageSize, search: query } }),
  });
  const screenRef = useRef(screen);
  screenRef.current = screen;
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
        context: screenContext(),
      })
      .then((d) => {
        if (!active) return;
        setData(d);
        if (screen === 'overview') setNavAlerts(alertCounts(d, meta));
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
    // No painel, a própria tela já traz os alertas; não repete a consulta.
    if (screenRef.current === 'overview') return;
    let live = true;
    backend
      .load({ screenId: 'overview', auth })
      .then((d) => {
        if (live) setNavAlerts(alertCounts(d, meta));
      })
      .catch(() => {
        if (live) setNavAlerts({});
      });
    return () => {
      live = false;
    };
  }, [backend, auth, meta, refresh]);
  const primaryAction = actions.find((a) => ['create', 'save', 'addExpense'].includes(a));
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
      if (screen === 'readings' && action === 'save') {
        prepared.odometer = '';
        prepared.hourmeter = '';
      }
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
      if (screen === 'readings' && action === 'save') {
        if (input.odometer == null && input.hourmeter == null) throw Error('Informe ao menos uma leitura.');
        input.confirmMeasurement = true;
      }
      if ((screen === 'fuelings' && action === 'create') || (screen === 'readings' && action === 'save')) {
        const km =
          screen === 'readings'
            ? selected?.payload?.odometer
            : vehicles.find((v) => v.assetId === input.assetId)?.odometer;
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
        context: screenContext(),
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
  if (needsPairing) return <PairingScreen {...session} busy={busy} error={error} />;
  if (!auth) return <LoginScreen {...session} busy={busy} error={error} setBusy={setBusy} setError={setError} />;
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
            <strong>{meta.clientBrand?.name ?? meta.brand.productName}</strong>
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
                  onSaved={async () => {
                    setMeta(await backend.describe({ auth }));
                    setRefresh((n) => n + 1);
                  }}
                />
              )}
              <MobileAccess auth={auth} />
              <BackupSettings auth={auth} />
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
                <OverviewScreen
                  {...{ tour, tourForced, data, meta, navigate, setTour, auth, setTourForced, profile, trackingData }}
                />
              )}
              {screen === 'fleet-import' && (
                <FleetImportScreen wizard={fleetImport} {...{ busy, vehicles, setError }} />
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
              {screen === 'driver-workspace' && (
                <DriverWorkspace {...{ backend, auth, data }} reload={() => setRefresh((n) => n + 1)} />
              )}
              {screen === 'fleet-administration' && (
                <FleetAdministration {...{ backend, auth, data, permitted }} reload={() => setRefresh((n) => n + 1)} />
              )}
              {screen === 'tracking' && (
                <Suspense fallback={<p role="status">Carregando rastreamento…</p>}>
                  <TrackingWorkspace backend={backend} auth={auth} initial={data} />
                </Suspense>
              )}
              {screen === 'readings' && (
                <ReadingHistory
                  backend={backend}
                  auth={auth}
                  rows={data.rows ?? []}
                  canCorrect={Object.hasOwn(permitted, 'correct')}
                  reload={() => setRefresh((n) => n + 1)}
                  revision={refresh}
                />
              )}
              {isLedger && (
                <LedgerFilters {...{ screen, financialScope, setChosen, setPage, setFinancialScope, vehicles, data }} />
              )}
              {screen !== 'overview' &&
                screen !== 'fleet-import' &&
                screen !== 'fleet-administration' &&
                screen !== 'driver-workspace' &&
                screen !== 'tracking' &&
                screen !== 'field' &&
                screen !== 'analytics' &&
                screen !== 'reports' && (
                  <RecordsScreen
                    {...{
                      screen,
                      paged,
                      search,
                      allRows,
                      setSearch,
                      setChosen,
                      actions,
                      selected,
                      primaryAction,
                      filtered,
                      openAction,
                      financialScope,
                      title,
                      navigate,
                      chosen,
                      customerNames,
                      plateById,
                      loading,
                      busy,
                      setPanel,
                      setMessage,
                      pageSize,
                      setPageSize,
                      setPage,
                      permitted,
                      setBusy,
                      backend,
                      auth,
                      setRefresh,
                      setError,
                      meta,
                      profile,
                      refresh,
                      data,
                      setData,
                    }}
                  />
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
        <ActionDrawer
          {...{ screen, actionFields, draft, panel, closePanel, title, selected, busy, submitAction, setDraft, error }}
        />
      )}
    </div>
  );
}
if (globalThis.__ARTISYS_REMOTE__ && 'serviceWorker' in navigator)
  navigator.serviceWorker.register('/sw.js').catch(() => {});
createRoot(document.getElementById('root')).render(
  <>
    <Activation>
      <App />
    </Activation>
    <UpdaterPanel />
  </>,
);
