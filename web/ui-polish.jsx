import React, { useEffect, useRef, useState } from 'react';
import { Icon } from './icons.jsx';
import { ProfileSwitch } from './ux.jsx';
const PREF = 'artisys.frota.sidebar.v1';
function readPreferences() {
  try {
    const p = JSON.parse(localStorage.getItem(PREF) || '{}');
    return {
      compact: typeof p.compact === 'boolean' ? p.compact : null,
      closed: Array.isArray(p.closed) ? p.closed.filter((s) => typeof s === 'string') : [],
    };
  } catch {
    return { compact: null, closed: [] };
  }
}
export function useNavigationPreferences() {
  const [pref, setPref] = useState(readPreferences);
  const [narrow, setNarrow] = useState(() => window.matchMedia('(max-width:1279px)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(max-width:1279px)'),
      sync = () => setNarrow(mq.matches);
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);
  const compact = pref.compact ?? narrow;
  useEffect(() => {
    try {
      localStorage.setItem(PREF, JSON.stringify(pref));
    } catch {}
  }, [pref]);
  return {
    compact,
    closedGroups: pref.closed,
    setCompact: (v) => setPref((p) => ({ ...p, compact: typeof v === 'function' ? v(p.compact ?? narrow) : v })),
    toggleGroup: (name) =>
      setPref((p) => ({
        ...p,
        closed: p.closed.includes(name) ? p.closed.filter((x) => x !== name) : [...p.closed, name],
      })),
  };
}
export function DesktopNavigation({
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
  alerts = {},
}) {
  const [isMobile, setIsMobile] = useState(() => window.matchMedia('(max-width:800px)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(max-width:800px)'),
      sync = () => setIsMobile(mq.matches);
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);
  const mini = compact && !isMobile;
  useEffect(() => {
    const onKey = (e) => {
      if (
        e.key !== '[' ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        e.repeat ||
        isMobile ||
        document.querySelector('[aria-modal="true"]') ||
        e.target?.closest?.('input,textarea,select,[contenteditable=true]')
      )
        return;
      e.preventDefault();
      setCompact((v) => !v);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isMobile, setCompact]);
  return (
    <aside
      id="primary-navigation"
      aria-label="Navegação principal"
      inert={isMobile && !mobileNav ? true : undefined}
      className={'sidebar ' + (mobileNav ? 'sidebar-open ' : '') + (mini ? 'sidebar-compact' : '')}
    >
      <div className="sidebar-brand">
        <span className="brand-glyph">
          {meta.clientBrand?.logo ? (
            <img src={meta.clientBrand.logo} alt="" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
          ) : (
            (meta.clientBrand?.name?.[0] ?? 'A')
          )}
        </span>
        <div className="nav-brand-copy">
          <strong title={meta.clientBrand?.name}>{meta.clientBrand?.name ?? 'ArtiSys'}</strong>
          <small>FROTA & MANUTENÇÃO</small>
        </div>
      </div>
      <button
        className="sidebar-toggle"
        data-testid="sidebar-toggle"
        type="button"
        aria-label={mini ? 'Expandir menu' : 'Recolher menu'}
        aria-expanded={!mini}
        aria-controls="sidebar-links"
        onClick={() => setCompact((v) => !v)}
        title={mini ? 'Expandir menu' : 'Recolher menu'}
      >
        <Icon name={mini ? 'panel-open' : 'panel-close'} size={18} />
        <span>{mini ? 'Expandir menu' : 'Recolher menu'}</span>
      </button>
      <div id="sidebar-links">
        {sections
          .filter((s) => s.items.length)
          .map((section) => {
            const closed = !mini && closedGroups.includes(section.name);
            const gid = 'nav-items-' + section.name.replaceAll(' ', '-');
            return (
              <div className="nav-group" key={section.name}>
                <button
                  type="button"
                  className="nav-group-toggle"
                  data-testid={'nav-group-' + section.name}
                  aria-expanded={!closed}
                  aria-controls={gid}
                  onClick={() => toggleGroup(section.name)}
                >
                  {section.name}
                  <Icon name="chevron" size={12} className={closed ? '' : 'group-open'} />
                </button>
                <div id={gid} hidden={closed}>
                  {section.items.map((id) => {
                    const label = meta.navigation.find((x) => x.id === id)?.label ?? id;
                    return (
                      <button
                        key={id}
                        data-testid={'nav-' + id}
                        type="button"
                        onClick={() => navigate(id)}
                        className={'nav-link ' + (id === screen ? 'on' : '')}
                        aria-current={id === screen ? 'page' : undefined}
                        aria-label={label}
                        title={mini ? label + (alerts[id] > 0 ? ' · ' + alerts[id] + ' pendências' : '') : undefined}
                      >
                        <span className="nav-icon">
                          <Icon name={id} size={18} />
                        </span>
                        <span className="nav-label">{label}</span>
                        {alerts[id] > 0 && (
                          <span className="nav-alert" aria-label={alerts[id] + ' pendências'}>
                            {mini ? '' : alerts[id]}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
      </div>
      <div className="nav-profile">
        <ProfileSwitch profile={profile} onChange={setProfile} />
      </div>
      {mini && (
        <button
          className="nav-link nav-profile-expand"
          title="Expandir para mudar o perfil"
          aria-label="Expandir para mudar o perfil"
          onClick={() => setCompact(false)}
        >
          <Icon name="settings" size={18} />
        </button>
      )}
      <div className="sidebar-footer">
        <span className="status-light" />
        <span className="nav-label">Armazenamento neste dispositivo</span>
      </div>
    </aside>
  );
}
const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
export function AnimatedMoney({ value, sign = '' }) {
  const n = Number(value ?? 0),
    [shown, setShown] = useState(n),
    first = useRef(true);
  useEffect(() => {
    if (!first.current) {
      setShown(n);
      return;
    }
    first.current = false;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || !n) {
      setShown(n);
      return;
    }
    let frame, start;
    const tick = (t) => {
      start ??= t;
      const p = Math.min(1, (t - start) / 200);
      setShown(Math.round(n * (1 - (1 - p) ** 3)));
      if (p < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [n]);
  return (
    <span aria-label={sign + ' ' + brl.format(n / 100)}>
      <span aria-hidden="true">
        {sign}
        {sign ? ' ' : ''}
        {brl.format(shown / 100)}
      </span>
    </span>
  );
}

export function LoadingSkeleton() {
  return (
    <div className="loading-surface" role="status" aria-label="Carregando informações">
      <span className="sr-only">Carregando informações…</span>
      <div className="skeleton-grid" aria-hidden="true">
        {[0, 1, 2].map((i) => (
          <span key={i} />
        ))}
      </div>
      <div className="skeleton-table" aria-hidden="true">
        {[0, 1, 2, 3].map((i) => (
          <span key={i} />
        ))}
      </div>
    </div>
  );
}
