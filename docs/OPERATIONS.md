# Operação e segurança

## Primeiro uso

Instale a versão publicada conforme o [README](../README.md). Abra Configurações com perfil administrativo, configure identidade da empresa e usuários; conceda apenas permissões necessárias. Cadastre veículos, equipamentos, motoristas/equipe, fornecedores e clientes. Registre as leituras iniciais e planos preventivos antes de utilizar alertas de vencimento.

## Fluxos e dados

- Veículo → leituras/abastecimentos → preventivas → OS → custos e estoque. OS concluída é a origem dos custos e da baixa de peças; não relance manualmente os mesmos fatos.
- Frete/serviço comercial → autorização → execução → conclusão → recebimentos. Não duplique combustível e despesas já registradas. Revise valores e prazos antes da conclusão.
- Operação em campo: checklists críticos reprovados bloqueiam serviço externo/frete até nova inspeção aprovada do mesmo modelo. A fila offline aceita apenas relatos textuais e checklists; fotos e assinaturas exigem conexão ao host. Não limpe dados do navegador com pendências.
- Arquive cadastros antes de considerar exclusão. A exclusão física exige administrador, confirmação por código e ausência de vínculos; backups antigos ainda podem conter o registro.
- Relatórios dependem da qualidade das leituras e datas. Ausência de distância válida não equivale a zero km; competência não é vencimento.

## Importação CSV/XLSX

1. Gere um backup antes de importar. Preserve a planilha original.
2. Escolha o tipo (veículos, abastecimentos, manutenções históricas ou despesas), carregue a planilha e revise cabeçalhos, mapeamento, veículos associados e erros na prévia.
3. CSV: UTF-8, delimitador vírgula ou ponto e vírgula detectado pelo cabeçalho, até 100 mil caracteres; até 1.000 linhas de dados por lote. XLSX: até 5 MiB, 50 colunas por aba, 1.000 linhas somadas nas abas. Abas preenchidas precisam ter os mesmos cabeçalhos; abas vazias são ignoradas. Fórmulas precisam de resultado salvo; não são executadas pelo importador. O cabeçalho é procurado nas primeiras 15 linhas.
4. Confirme o lote somente após revisar. Não presuma deduplicação entre módulos diferentes. Importação de histórico de manutenção não movimenta estoque. Forma de pagamento não significa quitação; abastecimento sem leitura não é registrado como zero.
5. Confira totais e cadastros após a gravação. Veja [refinamentos P6](P6-REFINEMENTS.md).

## Backup, restauração e atualização

O banco operacional fica em userData/data, fora do diretório do executável. Use Configurações → backup para criar cópia verificável. Mantenha uma cópia externa protegida; teste restauração em instalação descartável. O restore administrativo valida integridade, produto e migrations e cria cópia de segurança. Backups anteriores sem checksum passam por validação estrutural.

Se GPS estiver ativo, faça também backup GPS (PostgreSQL) na mesma janela, com coleta pausada. Os vínculos SQLite precisam corresponder aos IDs restaurados. Consulte [rastreamento](TRACKING.md). Não copie somente o arquivo SQLite de um processo ativo com WAL nem apague arquivos para solucionar falha de login.

O atualizador solicita autorização e cria backup antes de instalar. Clientes antigos sem metadados de updater precisam de instalação manual por cima, preservando userData; veja [atualizações](AUTO_UPDATE.md).

## Diagnóstico rápido

| Sintoma | Verificação segura |
| --- | --- |
| Celular não abre gestão | Desktop aberto, mesma LAN privada, firewall TCP 8787, certificado e pareamento; [guia](MOBILE_ACCESS.md) |
| GPS sem posição | Serviços ativos, HTTPS alcançável, identificador vinculado, permissões de localização e bateria, internet móvel; [guia](TRACKING.md) |
| Mapa sem ruas | Selecionar PMTiles local compatível, com atribuição; sem mapa-base o fundo é neutro |
| GPS indisponível | Verificar Traccar, PostgreSQL e túnel separadamente; gestão local deve continuar |
| Importação rejeitada | Cabeçalhos, limites, fórmulas salvas, tipo de registro e vínculo do veículo |
| Indicador sem valor | Conferir datas e medidores canônicos; não inventar dados ausentes |
| Update não disponível | Release publicada, versão empacotada com updater e conexão ao GitHub |
| Restore rejeitado | Não sobrescrever manualmente; verificar origem, integridade, migrations e cópia de segurança |

## Privacidade

Use rastreamento com finalidade definida, informação aos motoristas, acesso restrito e retenção proporcional; não colete localização fora do contexto autorizado. Não compartilhe dados reais, tokens, QR, certificados privados ou backups em chamados. Relate falhas com versão, módulo, passos de reprodução, mensagem de erro e evidências anonimizadas.

## Relatórios e dossiê do veículo

Na central de relatórios, revise filtros e prévia antes de emitir PDF, CSV ou XLSX; favoritos preservam configurações de consulta. Na ficha do veículo, o dossiê 360° reúne fotos cadastradas, indicadores, lacunas, alertas, patrimônio, custo econômico estimado, histórico e comparação com veículos comparáveis. Exporte por veículo ou seleção conforme a interface. Não presuma valores onde faltam dados; TCO econômico e resultado registrado são conceitos distintos. O acesso a dados financeiros segue as permissões do backend.
