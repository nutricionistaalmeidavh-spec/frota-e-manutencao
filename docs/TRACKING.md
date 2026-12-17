# Rastreamento ArtiSys (P3/P4)

## Arquitetura
- Banco operacional SQLite inalterado; apenas vínculo canônico veículo/dispositivo, cercas e associação de OS.
- Traccar 6.18.1 + Temurin Java 21 + PostgreSQL 17 (porta 55432), serviço Windows separado. Instalação opcional, exige elevação do Windows. O software continua funcionando sem os serviços.
- Por padrão, OsmAnd HTTP (5055, loopback), API REST (8082, loopback), PostgreSQL (55432, loopback). Nenhuma porta de entrada aberta no firewall. Nenhum geocoder pago.
- MapLibre + arquivo PMTiles Protomaps local selecionado pelo usuário. Sem mapa-base não há ruas: coordenadas/traçado em fundo neutro. Obtenha um recorte de sua região com a ferramenta open-source PMTiles/Protomaps, conserve a atribuição OpenStreetMap e a licença ODbL. Nenhum mapa é baixado silenciosamente.
- Identificador aleatório de 128 bits é um segredo compartilhado, não autenticação forte. Revogação troca o identificador e desabilita o dispositivo. Não publicar coordenadas ou segredos em logs, prints ou chamados.
- Integração REST consultada a cada 5 s. Não altera odômetro nem horímetro. Posições em atraso são indicadas.

## Instalação Windows
1. Instale o ArtiSys pelo instalador que inclui os arquivos de distribuição verificados. Na tela Rastreamento, escolha Instalar serviços GPS. Confirme o UAC. Se houver conflito com portas ou dados existentes o instalador para sem os substituir. Os serviços são ArtiSysTracking, ArtiSysTrackingPostgres e, quando escolhido, ArtiSysTrackingTunnel.
2. Abra o painel Traccar local (http://127.0.0.1:8082). Crie uma conta administrativa forte, desative registro público, gere token de API em conta dedicada com acesso aos dispositivos da empresa. Nunca publique 8082. Cole o token e URL HTTPS do celular na tela Rastreamento; o token é armazenado via safeStorage/DPAPI, fora do SQLite.
3. Para habilitar acesso móvel, use HTTPS acessível pela rede móvel. Cloudflare Tunnel é opcional (sem VPS, mediante conta/domínio existentes). Em rede própria, use reverse proxy HTTPS com acesso à 5055 e IP público próprio; nunca redirecione a 8082/55432.
4. Cloudflare: crie túnel dedicado e um hostname exclusivo da empresa. Public route HTTP http://127.0.0.1:5055, nenhuma rota adicional e fallback 404. Ative TLS, bypass de cache, regra WAF restrita ao hostname/caminho do protocolo, e rate limit por IP adequado à frequência/reenvios (por exemplo 60 req/min/IP se seu plano permitir). Não use Access interativo ou challenge, porque Traccar Client padrão não envia esses headers. No plano gratuito os limites podem ter janelas/contagens diferentes; valide no painel. Configure token de conector no prompt protegido de Configurar túnel opcional. Não usar token em URL, arquivo do repo, ou comando colado. A ArtiSys não provisiona automaticamente conta DNS do cliente nesta etapa.
5. Cadastre os caminhões. Selecione cada caminhão e Vincular celular. Instale o Traccar Client oficial pelo app store correspondente, informe URL e identificador, habilite localização em segundo plano e armazenamento offline. Intervalo sugerido 30–60 s, ajustável. Faça o teste com internet móvel e confira a posição; a localização acompanha o celular, não necessariamente o veículo. Encerrar o rastreamento fora do expediente.
6. Abra Histórico e deslocamentos para consultar até 31 dias, até 10 mil posições por consulta (reduza o intervalo se truncado). Crie cercas circulares e consulte eventos. OS vinculada consulta o intervalo real de execução; geofence não comprova prestação de serviço sozinha. Configurar retenção no painel local Traccar de acordo com a política da empresa.
7. Parar serviços interrompe recepção; os dados não são apagados. Túnel pode ser desativado isoladamente. O sistema funciona sem ele.

## Backup / restauração
Use Backup GPS para gerar pg_dump em ProgramData/ArtiSys Tracking/backups e o backup SQLite existente para preservar os vínculos. Faça ambos na mesma janela de manutenção, com coleta pausada, e mantenha cópia externa protegida. Restaure os dois de uma mesma data; os IDs de dispositivos precisam corresponder. O script de restauração exige confirmação e produz um backup de segurança. Se a restauração falhar, não force reinicialização até verificar o banco. Proteja credenciais e backups com ACL, não copie tokens para terceiros. O token de API protegido pelo DPAPI pode precisar ser reconfigurado em outro PC. O serviço está fora do diretório atualizado pelo Electron; atualização do Traccar/PostgreSQL exige backup, teste e migração explícita, não substituição silenciosa.

## Componentes / redistribuição
Traccar Apache-2.0, Java Temurin GPLv2 + Classpath Exception, PostgreSQL License, WinSW MIT, cloudflared Apache-2.0, MapLibre BSD-3-Clause, PMTiles BSD-3-Clause. Preserve licenças/avisos upstream e disponibilize fontes correspondentes do runtime Java conforme sua licença. Fontes: https://github.com/traccar/traccar/tree/v6.18.1 ; https://github.com/adoptium/temurin21-binaries/releases/tag/jdk-21.0.13.1%2B2 ; https://github.com/winsw/winsw/tree/v2.14.2 ; https://github.com/cloudflare/cloudflared/tree/2026.11.1 ; https://www.postgresql.org/ftp/source/v17.12/ . Revise licenças redistribuídas antes de publicação comercial. O build verifica SHA256 dos arquivos oficiais; o cliente não precisa baixar Java/Traccar/PG separadamente.

## Homologação
CI unitário, contrato e Playwright. Validação real do servidor e do empacotamento deve ser registrada. Testes físicos Android e iOS, CGNAT/Cloudflare, retorno após falta de internet, reinicialização do Windows e restauração dos dois bancos dependem do ambiente de homologação; não tratar simulação como prova de campo.

## Pareamento por QR
O QR é renderizado localmente com qrcode.react (ISC; gerador MIT) e contém somente a URL HTTPS de ingestão e o identificador do dispositivo, além de intervalo inicial 60 s e buffer offline. Use o leitor dentro do Traccar Client, não a câmera comum. O QR desaparece após dois minutos ou ao ocultar a janela; não é um token expirável e precisa de revogação para invalidar. Sem URL HTTPS, o modo manual continua disponível. Não use o QR em logs, screenshots ou mensagens públicas. Fonte do formato: https://github.com/traccar/traccar-client/blob/master/lib/configuration_service.dart .

## Retenção de telemetria (opcional)
Na configuração do rastreamento, o administrador pode aplicar retenção de 30 a 3650 dias. A ação solicita confirmação explícita no Windows, pausa o Traccar, gera backup PostgreSQL, exclui eventos e posições antigos em transação e preserva a última posição dos dispositivos e posições referenciadas por eventos ainda mantidos. O serviço volta ao estado anterior. Não há limpeza automática ou política padrão imposta. Backups antigos podem continuar contendo dados removidos; defina o prazo de guarda de backups separadamente. A limpeza pode limitar a consulta de OS antigas. Valide em banco de teste antes da produção.

## Demonstração GPS sem dispositivo físico
A rotina `node tooling/qa-tracking-real.mjs` é exclusiva de uma instância Traccar recém-criada e descartável; não execute no serviço de um cliente. O workflow Tracking runtime Windows provisiona o mesmo Traccar e PostgreSQL do instalador. O módulo `tooling/tracking-demo.mjs` cria cinco veículos DEMO-MUNCK com placas de teste, transmite OsmAnd somente ao loopback a cada dois segundos e marca a telemetria como fictícia. Dois veículos se deslocam, dois permanecem parados e um envia apenas uma posição antiga. As coordenadas são ilustrativas na região de Ribeirão Preto e não constituem rotas viárias verificadas. A interface atual consulta a cada cinco segundos. O mapa-base exige PMTiles local (não incluído). A rotina valida histórico, velocidade, bateria, cercas e integridade do odômetro, sem filmar. O SQLite temporário é removido; descarte também o servidor Traccar de QA ao terminar. Não inclui simulador no instalador, não envia GPS à nuvem e não usa serviços pagos.

O painel inicial também mostra dispositivos ativos sem sinal; indisponibilidade do servidor não é interpretada como zero. A consulta de GPS nunca modifica o hodômetro operacional.

### Recorte offline para demonstração
Instale o CLI open source PMTiles (https://github.com/protomaps/go-pmtiles/releases). Escolha um build oficial em https://maps.protomaps.com/builds ou um arquivo local. Execute `node tooling/prepare-demo-map.mjs <arquivo-ou-URL>`. O comando extrai apenas Ribeirão Preto e verifica o arquivo, sem baixar o planeta inteiro. Abra o arquivo local em Rastreamento. Não existe download automático nem uso dos servidores de tiles públicos durante o rastreamento. A produção de vídeo deve receber este arquivo explicitamente; o recorte não comprova que o trajeto sintético siga ruas reais.

## CI isolado por responsabilidade
- **Tracking integration Linux**: Docker Compose descartável, Traccar 6.18.1 e PostgreSQL 17.12; API real, cinco veículos, históricos, cercas, exportação, revogação e hodômetro. Execute localmente com `docker compose -f qa/tracking-compose.yml up -d`, `node tooling/qa-tracking-real.mjs` (Node 22), e `docker compose -f qa/tracking-compose.yml down -v`. Nunca execute contra uma instância produtiva. Portas publicadas exclusivamente no loopback; as credenciais fixas são descartáveis e restritas ao container de teste.
- **Tracking runtime Windows**: valida pacotes versionados, instalação real dos serviços, autenticação e ingestão de uma posição, listeners locais, backup e retenção. O log distingue extração de cada pacote, initdb, registro e início de cada serviço.
- Ambos admitem execução independente pelo workflow_dispatch. Reexecute somente o job que falhou no mesmo commit; após mudar código, execute o check correspondente no novo commit. A publicação em main exige os dois checks de rastreamento, além do QA/empacotamento existente. A instalação do Windows não é necessária para executar os testes de integração no Linux. Não há dependência Docker na aplicação distribuída.

## Rastreador físico e central da frota

O serviço continua opcional. Faça os backups SQLite e GPS antes de mudar o serviço. No computador Windows principal, entre como administrador em Rastreamento → Configuração do rastreamento. Ative GT06 e Teltonika e confirme o reinício do Traccar. A opção de retorno ao modo celular desliga os dois protocolos físicos sem excluir vínculos. O instalador mantém OsmAnd.

| Perfil | Destino local TCP | Identificador |
| --- | --- | --- |
| GT06 | 127.0.0.1:5023 | IMEI de 15 dígitos |
| Teltonika | 127.0.0.1:5027 | IMEI de 15 dígitos |

Confira o [catálogo do Traccar](https://www.traccar.org/devices/) e o manual do firmware. Equipamentos que transmitem número de série ou IMEI truncado precisam de outro perfil. As portas aceitam tráfego local. Para uso em campo, a rede privada do cliente precisa encaminhar TCP ao destino correspondente no host. Por exemplo, use um proxy TCP autogerenciado nessa rede. O IMEI identifica o equipamento e pode ser falsificado. Não exponha o protocolo em rede pública, nem o painel ou o banco. O túnel HTTP do celular não encaminha esses protocolos.

Selecione o veículo e abra **Configurar rastreador físico**. Escolha o protocolo, confirme o destino e informe fabricante, modelo e IMEI. O Traccar recebe o identificador completo. A lista mostra o sufixo. Confira no veículo o primeiro ponto, a hora, a placa e os estados de ignição e movimento antes de aceitar a instalação. Dados não reportados aparecem como traço. Volts e percentual de carga são grandezas diferentes.

A central filtra mapa e lista. Ative a vigilância ao estacionar e desative antes da viagem autorizada. Movimento, ignição, possível reboque, divergência de protocolo e alarmes reconhecidos aparecem na consulta da posição mais recente. A tela retém até 50 ocorrências da sessão, agrupadas por dispositivo e tipo por um minuto. O modo de vigilância persiste no SQLite. Os alertas dependem da tela aberta e podem perder eventos entre consultas. Não há envio externo ou garantia de monitoramento contínuo.

## Partida em homologação

O controle vem desativado até a aprovação técnica local. O único perfil previsto é Teltonika FMB920 com Traccar 6.18.1, saída 1 dedicada exclusivamente à inibição da próxima partida e lógica ativa para inibir. A instalação precisa garantir por hardware que o motor em funcionamento nunca será interrompido. Não utilize em circuitos de combustível, ignição ou alimentação. Rejeite qualquer instalação cuja função, polaridade, comportamento de emergência ou recuperação manual sejam desconhecidos. GT06 e celulares não recebem comandos.

O responsável técnico deve verificar a identificação física e validar com carga de teste em bancada, veículo imobilizado e procedimento de liberação independente. Após essa inspeção, o administrador registra no diretório protegido de dados do serviço, em ProgramData/ArtiSys Tracking, o arquivo starter-ID.json, substituindo ID pelo identificador numérico do dispositivo no Traccar. O documento JSON deve conter os campos seguintes.

| Campo | Conteúdo |
| --- | --- |
| deviceId | Número do dispositivo |
| profile | FMB920-starter-only-v1 |
| imeiSha256 | SHA-256 hexadecimal minúsculo dos 15 dígitos ASCII, sem quebra de linha |

Mantenha o arquivo sob controle administrativo, remova a aprovação na troca de equipamento e revise após restaurar backups. O arquivo registra uma decisão humana. O aplicativo não valida a instalação elétrica. Não conceda a outros usuários permissão para enviar comandos pelo painel Traccar.

No desktop, informe operação, placa e senha administrativa e confirme a elevação no Windows. O serviço verifica o perfil e impõe uma restrição persistente por dispositivo na tabela tc_commands_queue do PostgreSQL local. Se houver comandos pendentes para esse dispositivo, a operação falha sem apagar a fila. A restrição também impede que outros comandos para o mesmo ID sejam enfileirados. O envio exige sessão online, versão e comando compatíveis, GPS e recepção com até 30 segundos, velocidade zero, ausência de movimento e ignição desligada antes e depois da aprovação. A autorização final vale cinco segundos e só pode ser consumida uma vez.

Uma resposta de envio não confirma atuação física. Em caso de dúvida, perda de sinal ou retorno incerto, confira presencialmente e utilize a recuperação local prevista pelo instalador. Evite repetir o pedido. A auditoria operacional fica no SQLite em tracking.starter-log. O painel mostra as últimas 20 solicitações do veículo. Verifique bloqueio e liberação em bancada, perda de conexão durante o envio, fila vazia, reversão e revogação antes de qualquer implantação em produção.
