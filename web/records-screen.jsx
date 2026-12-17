import React from 'react';
import { ACTION_LABELS } from './action-model.mjs';
import { CommercialEvidence } from './commercial-evidence.jsx';
import { Icon } from './icons.jsx';
import {
  EquipmentHistory,
  EquipmentInspections,
  FreightDetail,
  FuelCorrection,
  SelectedRecord,
} from './record-details.jsx';
import { columnValue, columns, formatValue, recordId, unwrap, buttonLabel } from './record-format.js';
import { cellTone, criticalRow, isStateKey, moneySign } from './ui-semantics.mjs';
import { EMPTY_COPY } from './ux.jsx';
import { VehicleSheet } from './vehicle-sheet.jsx';

function EmptyRecords({
  screen,
  selected,
  search,
  financialScope,
  title,
  setSearch,
  primaryAction,
  openAction,
  navigate,
}) {
  return (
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
          : Object.values(financialScope ?? {}).some(Boolean) && ['finance', 'payables', 'analytics'].includes(screen)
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
            <button className="primary empty-action" type="button" onClick={() => openAction(primaryAction)}>
              {buttonLabel(screen, primaryAction, selected)}
            </button>
          )}
          {['fleet', 'fuelings', 'work-orders'].includes(screen) && (
            <button className="secondary empty-action" type="button" onClick={() => navigate('fleet-import')}>
              Importar planilhas <Icon name="arrow" size={16} />
            </button>
          )}
          {screen === 'readings' && (
            <button className="secondary empty-action" type="button" onClick={() => navigate('fleet')}>
              Ir para Frota e Máquinas <Icon name="arrow" size={16} />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
function RecordsTable({
  screen,
  title,
  filtered,
  paged,
  chosen,
  customerNames,
  plateById,
  loading,
  busy,
  setChosen,
  setPanel,
  setMessage,
}) {
  return (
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
                  {chosen === recordId(row) ? 'Ocultar' : 'Ver detalhes'} <Icon name="chevron" size={15} />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
function RecordsPagination({ paged, pageSize, setPageSize, setPage, setChosen, loading }) {
  return (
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
  );
}
/** Lista padrão de registros: busca, tabela, paginação, detalhes e ações. */
export function RecordsScreen({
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
}) {
  return (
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
            .filter((a) => !selected || ['create', 'addExpense', 'backup', 'csv', 'issue', 'receive'].includes(a))
            .filter((a) => !(a === primaryAction && !filtered.length && !search && !selected))
            .slice(0, 2)
            .map((a) => (
              <button
                className={a === 'save' || a === 'create' || a === 'addExpense' ? 'primary' : 'secondary'}
                key={a}
                onClick={() => openAction(a)}
                type="button"
              >
                {buttonLabel(screen, a, selected)}
              </button>
            ))}
        </div>
      </div>
      {screen === 'settings' && (
        <p className="help-banner">
          As cópias do navegador ficam no armazenamento local deste dispositivo. Para não perder dados ao limpar o
          navegador, mantenha uma cópia externa conforme sua política de backup.
        </p>
      )}
      {!filtered.length ? (
        <EmptyRecords
          {...{ screen, selected, search, financialScope, title, setSearch, primaryAction, openAction, navigate }}
        />
      ) : (
        <RecordsTable
          {...{
            screen,
            title,
            filtered,
            paged,
            chosen,
            customerNames,
            plateById,
            loading,
            busy,
            setChosen,
            setPanel,
            setMessage,
          }}
        />
      )}
      {paged.total > 0 && <RecordsPagination {...{ paged, pageSize, setPageSize, setPage, setChosen, loading }} />}
      {screen === 'fuelings' && selected && permitted.correct && (
        <FuelCorrection {...{ screen, selected, setBusy, backend, auth, setChosen, setRefresh, setError, busy }} />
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
      {selected && <SelectedRecord {...{ screen, selected, actions, openAction }} />}
      {screen === 'freights' && selected && <FreightDetail {...{ selected }} />}
      {screen === 'equipment' && selected && <EquipmentInspections {...{ selected }} />}
      {screen === 'equipment-plans' && selected && <EquipmentHistory {...{ selected }} />}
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
          As ações disponíveis seguem a etapa atual da OS. Para avançar, autorize, inicie e conclua a ordem conforme seu
          estado.
        </p>
      )}
      {screen === 'freights' && (
        <p className="help-banner">
          Use veículos e motoristas cadastrados. Despesas entram no financeiro canônico. O resultado é estimado sobre o
          valor contratado, não o recebido.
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
  );
}
