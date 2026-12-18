import { companyIdentity } from './refinements.js';

export function clientProfile(value) {
  if (
    !value ||
    value.schema !== 1 ||
    value.product !== 'fleet-maintenance' ||
    typeof value.company !== 'object' ||
    value.company === null
  )
    throw Error('Perfil de cliente inválido.');
  if (
    Object.keys(value).some((k) => !['schema', 'product', 'company'].includes(k)) ||
    Object.keys(value.company).some(
      (k) => !['name', 'taxId', 'address', 'phone', 'email', 'logo', 'whiteLabel'].includes(k),
    )
  )
    throw Error('Perfil contém campos não permitidos. Não inclua licenças, usuários ou tokens.');
  return { schema: 1, product: 'fleet-maintenance', company: companyIdentity({ ...value.company, whiteLabel: true }) };
}
