import { isFinancialReport } from '../src/reporting-policy.js';
export function createRpcBackend({ presentation, runAs = (_actor, fn) => fn() }) {
  const s = presentation.services.security,
    perm = (id, m, a = null) => s.permissionFor?.({ screenId: id, mode: m, action: a }) ?? null,
    session = (auth, p = null) => (p ? s.authorize({ ...auth, permission: p }) : s.authenticateSession(auth));
  return Object.freeze({
    async describe({ auth } = {}) {
      const actor = auth ? (await session(auth)).user : null,
        can = (id, mode, action) => !actor || s.canAccess(actor.roles, perm(id, mode, action));
      const company = actor ? await presentation.services.getCompany?.() : null;
      return {
        productId: s.productId,
        brand: presentation.shell.brand,
        ...(company?.whiteLabel ? { clientBrand: { name: company.name, logo: company.logo } } : {}),
        navigation: presentation.shell.navigation.filter((n) => can(n.id, 'read')),
        screens: presentation
          .screenIds()
          .filter((id) => can(id, 'read'))
          .map((id) => {
            const x = presentation.screen(id);
            return {
              id: x.id,
              title: x.title,
              kind: x.kind,
              actionDefinitions: Object.fromEntries(
                Object.entries(x.actionDefinitions).filter(([a]) => can(id, 'write', a)),
              ),
            };
          }),
      };
    },
    async authState() {
      return { hasUsers: await s.hasUsers() };
    },
    bootstrap: ({ username, password }) =>
      s.bootstrapUser({ id: crypto.randomUUID(), username, password, roles: ['admin'] }),
    recover: (i) => s.recover(i),
    login: (i, origin = 'local') => s.authenticate(i, origin),
    validate: (a) => session(a),
    logout: (a) => s.revoke(a),
    async load({ screenId, auth, context = {} }) {
      const actor = (await session(auth, perm(screenId, 'read'))).user;
      const data = await presentation.load(screenId, { ...context, actor });
      if (!actor?.roles?.some((r) => ['admin', 'fleet-manager'].includes(r)) && screenId === 'overview') {
        const cards = { ...data.cards };
        for (const k of [
          'commercialRevenueMinor',
          'commercialBalanceMinor',
          'commercialMarginMinor',
          'expenseMinor',
          'fuelCostMinor',
        ])
          delete cards[k];
        const operational = { ...data.operational };
        delete operational.fuelCostMinor;
        return { ...data, cards, operational };
      }
      return data;
    },
    async action({ screenId, action, input = {}, auth, context = {} }, origin = 'local') {
      const actor = (await session(auth, perm(screenId, 'write', action))).user;
      if (screenId === 'fleet-import' && input.kind === 'expenses')
        await session(auth, action === 'preview' ? 'finance:read' : 'finance:write');
      if (screenId === 'reports' && isFinancialReport(input.type)) await session(auth, 'finance:read');
      return runAs({ id: actor.id, username: actor.username, roles: [...actor.roles], origin }, () =>
        presentation.action(screenId, action, input, { ...context, actor, origin }),
      );
    },
  });
}
