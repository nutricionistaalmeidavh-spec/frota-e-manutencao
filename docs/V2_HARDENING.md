# Evolução V2 P0/P1

- Arquivar e reativar preservam registros e histórico. Exclusão física (cadastro e histórico de alterações) só com administrador, código exato e nenhum vínculo existente. Backups anteriores podem manter dados; não é apagamento forense.
- Backup SQLite novo com SHA-256, verificação de integridade, produto e migrations. Backups antigos sem sidecar permanecem restauráveis após validação estrutural. Restauração cria cópia de segurança e usa arquivo temporário validado.
- Operador não pode arquivar/excluir nem concluir ou revisar valores comerciais. Ações críticas verificadas no servidor. Limite de cinco tentativas de login por usuário a cada cinco minutos, em memória.
- Rastreamento opcional: Traccar, PostgreSQL, MapLibre e PMTiles. QR local e segredo visível por até dois minutos. Revogação é necessária para invalidar identificador. Não exige SaaS; acesso externo depende de rede/infraestrutura configurada.
- Homologar conjuntamente CI, instalador, serviços reais e dispositivos físicos antes de publicar.
