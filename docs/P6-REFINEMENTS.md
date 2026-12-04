# P6 — Refinamentos operacionais

## Importação
- Abastecimento histórico sem leitura é salvo com odometer = null; não é interpretado como zero. O cálculo de consumo não inventa distância quando há uma lacuna ou leitura regressiva.
- Quando há valor total na origem, ele prevalece sobre o arredondamento do preço unitário. Preço por litro pode ter precisão fracionária de centavo. O valor financeiro permanece inteiro em centavos.
- Registros anteriores não são alterados automaticamente: um zero antigo pode ser real ou uma lacuna. A planilha original é necessária para reconciliar diferenças.
- Despesas gerais (não OS) aceitam descrição, data, valor, vencimento, data de pagamento, forma de pagamento, categoria e veículo. Informar forma de pagamento não é suficiente para presumir quitação. Importação repetida não sobrescreve registros.
- Não importar a mesma despesa em dois módulos diferentes. A deduplicação usa o identificador do registro dentro de cada origem; conferência com a planilha original continua necessária.

## Relatórios e alertas
- Filtros por veículo e datas inclusivas; a competência é a data do fato, não o vencimento. Receitas de OS são reconhecidas na conclusão.
- Registros financeiros anteriores sem competência são exibidos sem filtro de data, sem atribuição automática de uma data presumida. Valores a receber são saldos atuais dos registros selecionados.
- Custo/km por período fica indisponível quando não existe distância de período validada; não divide despesas mensais pelo hodômetro acumulado.
- Preventivas de veículos e equipamentos têm antecedência configurável na unidade do intervalo; padrão limitado a 10% do intervalo e ao teto de 15 dias, 20 horas ou 500 km.
- Relatórios monetários e importação de despesas exigem autorização financeira, além da permissão da tela. Consolidação financeira não é exibida no painel inicial de perfis operacionais. Os custos e preços inerentes às operações continuam visíveis nos módulos operacionais autorizados.
- Identificadores reservados a projeções financeiras são bloqueados em despesas manuais. CSV protege campos textuais de fórmulas de planilha.

## Identidade visual
Em Configurações → Identidade da empresa, informe razão social/nome, CPF/CNPJ, telefone, endereço, e-mail e logotipo. Orçamentos e OS comerciais em PDF passam a utilizar esses dados. O logo é reduzido localmente; sem cadastro, permanece o cabeçalho padrão ArtiSys. Não se trata de documento fiscal.

## Validação
Executar npm run check, npm run qa:surface, npm run qa:web e npm run build:win. Homologação das planilhas reais e reconciliação financeira pertencem ao P7. Nenhuma nova dependência paga ou serviço remoto obrigatório.
