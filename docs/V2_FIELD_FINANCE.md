# V2 P2/P3 — operação de campo e financeiro

## Operação em campo
- A tela Operação em Campo mostra disponibilidade de veículos, atividades autorizadas/em andamento, modelos e relatos. Gestor/admin configura modelos; operador registra checklist e horas. Uma inspeção crítica reprovada impede início de serviço externo/frete até nova inspeção aprovada do mesmo modelo; manutenção permanece permitida.
- A fila local contém apenas checklists e relatos textuais, separados por usuário e origem do navegador. A confirmação do servidor usa identificador e hash do conteúdo, de modo que reenvios não duplicam registros. Se o modelo mudou, a fila conserva a pendência e exige revisão; não altera respostas silenciosamente. A fila não sincroniza em segundo plano com aplicativo fechado e não guarda senha/token. Não limpar dados do navegador enquanto houver pendências.
- Relatos incluem horário informado, horário de recebimento e identidade autenticada. Não fecham ordens automaticamente nem substituem horas faturáveis aprovadas. O painel não pressupõe vínculo entre conta de acesso e cadastro de motorista/operador.
- Novas fotos e assinaturas ficam em registros próprios de conteúdo, com SHA-256 e referência na OS; só são hidratadas ao abrir a documentação. Backups do banco incluem os conteúdos. Evidência legada continua legível; não há migração destrutiva de históricos existentes. Não são arquivos externos ao banco, para preservar atomicidade do backup. Anexos não entram na fila offline.

## Financeiro
- Frete concluído gera receita derivada única, com recebimentos parciais e vencimento opcional. OS comercial e frete continuam fontes canônicas. Contas a pagar registram baixas parciais sem alterar fatos de combustível, manutenção ou serviço.
- Indicadores por data usam competência, com data de ocorrência e, para legado quando disponível, data da gravação. Registros sem data não entram em filtros. KM observado = diferença entre primeira e última leitura consistente no período; não é distância total quando falta cobertura. Consumo utiliza ciclo de tanque cheio incluindo parciais; sem ciclo válido, não estima consumo.
- Resultado de equipamento inclui somente receitas/custos diretamente vinculados. Ocupação usa união de intervalos registrados e calendário, não jornada de trabalho. Precificação usa custo informado / (1 - margem alvo). Não é orçamento automático.
- Núcleo local, SQLite/IndexedDB, nenhuma API paga. Homologar em Windows e celular real, inclusive reconexão, permissões, restauração e atualização antes de liberar.
