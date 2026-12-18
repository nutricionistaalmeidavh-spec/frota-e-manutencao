// Only used by the opt-in film on an isolated, disposable database.
// Seed via the same authenticated domain actions used by the application.
export async function seedExtendedFilm(backend, auth) {
  const call = (screenId, action, input) => backend.action({ screenId, action, input, auth });
  const day = (offset = 0) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
  for (const [assetId, plate] of [
    ['CAM-04', 'QAF4A04'],
    ['CAM-05', 'QAF5A05'],
  ]) {
    await call('fleet', 'save', { assetId, plate, manufacturer: 'Mercedes-Benz', model: 'Atego', odometer: 1000 });
  }
  await call('suppliers', 'save', { partyId: 'POSTO-FILM', name: 'Posto Horizonte', categories: ['fuel'] });
  await call('tires', 'save', { id: 'PNEU-FILM', serialNumber: 'PN-001' });
  await call('tires', 'install', { id: 'PNEU-FILM', assetId: 'CAM-04', position: 'DD', odometer: 1000 });
  await call('service-team', 'save', {
    id: 'OP-FILM',
    name: 'Marcos Ferreira',
    role: 'operator',
    qualification: 'Operador de guindaste',
    qualificationExpiresAt: day(180),
  });
  await call('equipment-plans', 'save', {
    id: 'PREV-EQ-FILM',
    equipmentId: 'EQ-MUNCK-01',
    name: 'Inspeção hidráulica',
    metric: 'hourmeter',
    interval: 250,
    warningLead: 30,
  });
  await call('field', 'saveTemplate', {
    id: 'CHK-FILM',
    title: 'Inspeção de saída',
    items: [
      { id: 'brakes', label: 'Freios', critical: true },
      { id: 'lights', label: 'Luzes', critical: false },
    ],
  });
  await call('field', 'submit', {
    id: 'FIELD-FILM',
    assetId: 'MUNCK-02',
    templateId: 'CHK-FILM',
    templateVersion: 1,
    answers: { brakes: 'pass', lights: 'pass' },
    notes: 'Inspeção antes da operação',
    capturedAt: new Date().toISOString(),
  });
  await call('fleet-administration', 'obligation', {
    id: 'IPVA-FILM',
    assetId: 'MUNCK-01',
    type: 'ipva',
    reference: 'IPVA-DEMO',
    description: 'IPVA demonstração',
    amountMinor: 240000,
    occurredAt: day(),
    dueDate: day(30),
  });
  await call('fleet-administration', 'rental', {
    id: 'LOC-FILM',
    assetId: 'MUNCK-03',
    customerId: 'CLI-2',
    from: day(-2),
    to: day(7),
    rateMinor: 180000,
    unit: 'dia',
  });
  await call('fleet-administration', 'measurement', {
    id: 'MED-FILM',
    rentalId: 'LOC-FILM',
    from: day(-2),
    to: day(-1),
    quantity: 2,
    dueDate: day(15),
  });
  for (const [id, name] of [
    ['MOT-FILM', 'André Santos'],
    ['MOT-FILM-2', 'José Silva'],
  ]) {
    await call('drivers', 'save', {
      partyId: id,
      name,
      licenseNumber: 'DEMO-' + id,
      licenseCategory: 'E',
      licenseExpiresAt: day(365),
    });
  }
  await call('freight-routes', 'save', {
    id: 'ROTA-FILM',
    origin: 'Ribeirão Preto',
    destination: 'Uberaba',
    distanceKm: 180,
    tollEstimateMinor: 8000,
  });
  await call('freight-contracts', 'save', {
    id: 'CONT-FILM',
    customerPartyId: 'CLI-0',
    rateType: 'fixed',
    rateMinor: 220000,
  });
  for (const [id, assetId, driverPartyId, cargoDescription] of [
    ['FRETE-ABERTO', 'CAM-04', 'MOT-FILM', 'Peças para obra'],
    ['FRETE-FINALIZADO', 'CAM-05', 'MOT-FILM-2', 'Materiais de construção'],
  ]) {
    await call('freights', 'create', {
      id,
      customerPartyId: 'CLI-0',
      origin: 'Ribeirão Preto',
      destination: 'Uberaba',
      cargoDescription,
      routeId: 'ROTA-FILM',
      contractId: 'CONT-FILM',
    });
    await call('freights', 'dispatch', { id, vehicleAssetId: assetId, driverPartyId, odometerStart: 1000 });
    await call('freights', 'tripExpense', {
      id,
      expenseId: 'EXP-' + id,
      description: 'Pedágio',
      category: 'toll',
      amountMinor: 8000,
    });
    if (id === 'FRETE-FINALIZADO') await call('freights', 'complete', { id, odometerEnd: 1180, dueDate: day(30) });
  }
  await call('settings', 'account', {
    op: 'create',
    username: 'motorista-demo',
    role: 'driver',
    password: 'film-driver-2026!',
  });
  const settings = await backend.load({ screenId: 'settings', auth });
  await call('settings', 'assignDriver', {
    userId: settings.accounts.find((u) => u.username === 'motorista-demo').id,
    driverPartyId: 'MOT-FILM',
  });
}

// Evidence is a visible business record or a functional workspace label, not the navigation title.
export const filmScreenCatalog = [
  ['schedule', 'Agenda de serviços e manutenções', 'Atendimento GPS em andamento'],
  ['readings', 'Controle de quilometragem e horímetro', 'MUNCK-01'],
  ['fuelings', 'Abastecimentos, litros e custo por caminhão', 'MUNCK-01'],
  ['tires', 'Pneus por veículo e posição de instalação', 'PNEU-FILM'],
  ['documents', 'Controle de licenciamento e vencimentos', 'CRLV-MUNCK-01'],
  ['equipment', 'Equipamentos, capacidade e inspeções', 'Guindaste articulado 32 t.m'],
  ['equipment-plans', 'Planos de manutenção dos equipamentos', 'Inspeção hidráulica'],
  ['work-orders', 'Ordens de manutenção e acompanhamento de custos', 'Inspeção do sistema hidráulico'],
  ['checklists', 'Checklists pré-operacionais e inspeções', 'Inspeção pré-operacional'],
  ['field', 'Operação em campo e disponibilidade da frota', 'Disponibilidade da frota'],
  ['inventory', 'Estoque, peças e reservas', 'FILTRO-HID-32'],
  ['customers', 'Cadastro de clientes e histórico comercial', 'Construtora Vale Verde'],
  ['service-team', 'Equipe, operadores e qualificações', 'Marcos Ferreira'],
  ['freights', 'Fretes em andamento, despesas e resultado previsto', 'FRETE-ABERTO'],
  ['drivers', 'Motoristas e controle de validade da CNH', 'MOT-FILM'],
  ['freight-routes', 'Rotas, distância e custo de pedágio', 'ROTA-FILM'],
  ['freight-contracts', 'Contratos e tarifas de transporte', 'CONT-FILM'],
  ['freight-receivables', 'Recebimentos de fretes concluídos', 'FRETE-FINALIZADO'],
  ['finance', 'Receitas, despesas e resultado integrado', 'Seguro mensal da frota'],
  ['payables', 'Contas a pagar e vencimentos', 'IPVA demonstração'],
  ['suppliers', 'Cadastro e categorias dos fornecedores', 'Posto Horizonte'],
  ['settings', 'Identidade, permissões e cópias de segurança', 'Nome da empresa'],
];
