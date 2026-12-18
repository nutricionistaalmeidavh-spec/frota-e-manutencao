# Rastreamento ArtiSys

## Arquitetura
- SQLite guarda vínculos, cercas, associação de OS e histórico de alertas. A auditoria de partida usa um arquivo separado.
- Traccar 6.18.1 + Temurin Java 21 + PostgreSQL 17 (porta 55432), serviço Windows separado. Instalação opcional, exige elevação do Windows. O software continua funcionando sem os serviços.
- Por padrão, OsmAnd HTTP (5055, loopback), API REST (8082, loopback), PostgreSQL (55432, loopback). Nenhuma porta de entrada aberta no firewall. Nenhum geocoder pago.
- MapLibre + arquivo PMTiles Protomaps local selecionado pelo usuário. Sem mapa-base não há ruas: coordenadas/traçado em fundo neutro. Obtenha um recorte de sua região com a ferramenta open-source PMTiles/Protomaps, conserve a atribuição OpenStreetMap e a licença ODbL. Nenhum mapa é baixado silenciosamente.
- Identificador aleatório de 128 bits é um segredo compartilhado, não autenticação forte. Revogação troca o identificador e desabilita o dispositivo. Não publicar coordenadas ou segredos em logs, prints ou chamados.
- Integração REST consultada a cada 5 s. Não altera odômetro nem horímetro. Posições em atraso são indicadas.

## Instalação Windows
1. Instale o aplicativo base. Para usar GPS, confira o SHA-256 de ArtiSys-GPS.zip e extraia a pasta tracking em resources do aplicativo, na versão correspondente. Em Rastreamento, escolha Instalar serviços GPS e confirme a elevação do Windows com a mesma conta.
2. Na primeira instalação, o script configura contas locais, fecha o registro público e restringe comandos. O token da conta de operação é protegido pelo Windows e expira em um ano. Em servidores existentes, use uma conta dedicada sem administração, com comandos restritos e acesso aos dispositivos. Renove o token antes de vencer. Nunca publique a porta 8082.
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

O serviço continua opcional. Faça os backups SQLite e GPS antes de mudar o serviço. No computador Windows principal, entre como administrador em Rastreamento → Configuração do rastreamento. Ative GT06 e Teltonika e confirme a mudança de protocolo. A opção de retorno ao modo celular desliga os dois protocolos físicos sem excluir vínculos. O instalador mantém OsmAnd.

| Perfil | Destino local TCP | Identificador |
| --- | --- | --- |
| GT06 | 127.0.0.1:5023 | IMEI de 15 dígitos |
| Teltonika | 127.0.0.1:5027 | IMEI de 15 dígitos |

Confira o [catálogo do Traccar](https://www.traccar.org/devices/) e o manual do firmware. Equipamentos que transmitem número de série ou IMEI truncado precisam de outro perfil. As portas aceitam tráfego local. Para uso em campo, a rede privada do cliente precisa encaminhar TCP ao destino correspondente no host. Por exemplo, use um proxy TCP autogerenciado nessa rede. O IMEI identifica o equipamento e pode ser falsificado. Não exponha o protocolo em rede pública, nem o painel ou o banco. O túnel HTTP do celular não encaminha esses protocolos.

Selecione o veículo e abra **Configurar rastreador físico**. Escolha o protocolo, confirme o destino e informe fabricante, modelo e IMEI. O Traccar recebe o identificador completo. A lista mostra o sufixo. Confira no veículo o primeiro ponto, a hora, a placa e os estados de ignição e movimento antes de aceitar a instalação. Dados não reportados aparecem como traço. Volts e percentual de carga são grandezas diferentes.

A central registra alertas enquanto o processo está ativo, inclusive com a janela fechada na bandeja do Windows. Ao sair pelo menu da bandeja ou desligar a máquina, as notificações param. Na retomada, eventos preservados pelo Traccar são consultados com sobreposição e deduplicação. A tolerância de perda de sinal é escolhida ao ativar a vigilância.

### Rede privada opcional

Use uma VPN própria, por exemplo WireGuard. Em Entrada TCP, informe o IPv4 privado da interface deste computador e o IPv4 privado de um único encaminhador autorizado. O encaminhador deve repassar os fluxos TCP nas portas 5023 e 5027, usando seu próprio IP no túnel. Libere apenas o remetente autorizado no firewall. O sistema não abre firewall nem configura roteador, SIM ou APN. Em CGNAT, é necessário um ponto de entrada alcançável ou uma APN privada. O HTTPS do celular não transporta GT06 nem Teltonika.

Verifique a primeira posição pelo horário e pelo protocolo. A troca de aparelho preserva os intervalos de vínculo anteriores registrados a partir desta versão. O comando Usar somente celulares desativa a entrada privada.

## Partida

Os comandos remotos estão desativados no desktop, inclusive com arquivos antigos de aprovação. Não use arquivo local como autorização de partida.
Se houver inibição anterior, solicite verificação presencial por técnico habilitado. Após a liberação física, o administrador registra placa, técnico e identificação do laudo com sua senha no histórico. Essa ação não opera o veículo. Confira a baixa antes de revogar o rastreador. Preserve starter-audit.sqlite junto dos backups. O histórico tem encadeamento de hashes e fica fora da restauração operacional.

## Cópias e atualização

A aplicação verifica diariamente a cópia SQLite e conserva 14 cópias automáticas locais. O instalador novo agenda o backup GPS às 3h. Para cópia adicional, defina ARTISYS_FROTA_BACKUP_DIR em nível de máquina, com destino existente e acessível à conta do usuário e ao SYSTEM. Confira separadamente as permissões e a restauração dos dois bancos. Uma cópia não substitui a outra.

O instalador base leva os termos em docs/USO.txt. Para publicar uma versão com atualização verificada, configure FROTA_PUBLIC_KEY como variável e FROTA_SIGNING_KEY como segredo do CI, em PEM Ed25519. Mantenha a chave privada fora do aplicativo. A assinatura vincula versão e bytes do executável. Não há instalação automática sem confirmação. A publicação continua manual.

## Serviço permanente Windows (pacote opcional)

O arquivo ArtiSys-Frota-Server.zip é separado do instalador base, inclui Node e WinSW e não exige instalação de Node no cliente. O build comercial contém a mesma edição e versão do desktop, e a Central ArtiSys é validada pelo backend, inclusive no acesso móvel. A edição livre pode ser construída explicitamente com `scripts/package-backend.ps1 -Edition free`. Não é necessário contratar VPS ou serviço pago para uso local.

1. Confira a origem e o SHA-256 do pacote publicado. Extraia em pasta local. Inicialize o administrador no desktop, confirme a licença quando comercial e faça backup. Encerre o aplicativo também na bandeja.
2. Como administrador Windows, execute `install-backend-service.ps1 -Action install -DataDir "CAMINHO DA PASTA data"`. Acrescente `-Lan` somente se for liberar acesso móvel na rede privada. Informe a credencial da mesma conta Windows proprietária do banco e dos dados DPAPI. O SCM guarda a credencial. Se a política do Windows não conceder logon como serviço, ajuste-a antes de repetir. Não use a conta SYSTEM nem coloque credenciais na linha de comando.
3. Abra a mesma versão do desktop. O canal autenticado fica exclusivamente em loopback; o serviço possui o único SQLite. Se o serviço parar, o desktop não cria um segundo banco nem ignora a licença. A recuperação automática é configurada no SCM. Na tela Configurações, habilite o acesso móvel e gere um código; a preferência é preservada após reinício, os códigos não.
4. Para parar/iniciar, use `-Action stop` ou `-Action start`. Para voltar ao modo local, `-Action uninstall -DataDir ...` remove apenas a inscrição do serviço e os marcadores. Para atualizar, faça backup, pare/desinstale o serviço, preserve a pasta anterior de programa com outro nome e instale o pacote da mesma versão do desktop. O atualizador do desktop não instala sozinho enquanto houver serviço permanente.

O instalador e a migração devem ser homologados em Windows limpo antes de distribuição. O pacote não habilita comandos de partida, não configura firewall nem expõe portas administrativas.

## Operação sem janela

Com Node 22.13+ ou 24, execute `npm ci` e `npm run build:web`. Inicialize o administrador no desktop e feche o aplicativo. Defina `FROTA_DATA_DIR` como a pasta que contém artisys-frota-manutencao.sqlite e execute `npm run serve`. Use um supervisor do sistema operacional para reinício automático. Só um processo pode usar a pasta; o desktop da mesma versão conecta ao canal local do serviço. A edição comercial exige a Central de Licenças. O serviço atende HTTPS em 127.0.0.1 na porta 8787. Para uma rede privada use `npm run serve -- --lan`, restrinja o firewall, confira a impressão digital do certificado e digite `parear` no terminal interativo. Comandos físicos ficam indisponíveis.

No Windows, execute com o usuário que instalou o GPS para ler o token via DPAPI. Em instalação própria, indique em `FROTA_TOKEN_FILE` um arquivo legível somente pela conta do serviço. No desktop, use o diagnóstico para conferir portas locais e a renovação para o token gerenciado. Confira a primeira posição enviada pelo aparelho para validar o caminho externo. O WebSocket solicita atualização e a consulta periódica continua após quedas. Reconhecer o alerta registra o operador e preserva o histórico.

Para reunir as cópias, configure `ARTISYS_FROTA_BACKUP_DIR` e mantenha ali o dump tracking-*.dump das últimas 24 horas. Confira os hashes do manifesto antes de restaurar o SQLite, seu diário e o PostgreSQL. São cópias em momentos distintos. Confira as posições entre os horários das cópias.

## Documentos offline

Configure a chave pública Ed25519 PEM de laudos na variável de build `FROTA_INSPECTION_PUBLIC_KEY`. O emissor guarda a chave privada fora do aplicativo e executa `node tooling/sign-document.mjs entrada.json privada.pem documento.json`. Importe o resultado como administrador nas configurações.

O JSON contém product (fleet-maintenance), kind (inspection), installation (ID exibido), issuer, id e issuedAt em ISO 8601. Inclua expiresAt, technician, vehicleId, deviceId, imeiSha256, linkedAt, model (FMB920) e firmware conforme o dispositivo. Em tests, registre identity, stationary, ignition, wiring, response, powerLoss, signalLoss e manualRelease como verdadeiros somente após aprovação em bancada. Troca de vínculo ou firmware invalida a correspondência. A assinatura não libera comandos físicos.

## Licenciamento comercial

O build livre (npm run build:win) e o servidor autônomo permanecem independentes da Central. O workflow de entrega usa npm run build:win:commercial, com a edição gravada no pacote. Antes de distribuir, publique o relay /welcome-frota e o Worker da Central com FROTA habilitado. No painel habitual, selecione ArtiSys Frota, informe e-mail e validade (em branco para vitalícia). Para clientes existentes que migrarem para a edição comercial, emita o código antes da atualização. A ativação preserva dados e contas locais.

A primeira ativação requer internet no computador principal. O código de seis dígitos vale 48 horas e é de uso único. O comprovante fica protegido pelo Windows fora do banco. O aplicativo consulta o status ao iniciar e a cada 15 minutos durante o uso. Falhas de rede preservam a última licença ativa até o vencimento e geram nova tentativa após um minuto. Uma suspensão passa a valer ao ser confirmada online. Em caso de formatação, reemita o código na licença existente. A Central não recebe dados operacionais da frota.

### Backup coordenado do servidor (P10)

Na instalação ou renovação GPS, é criada uma conta PostgreSQL de leitura exclusiva para o dump. A senha é protegida por DPAPI na mesma conta Windows que executa o Frota/serviço. Em instalações existentes, execute a ação Renew do pacote GPS atualizado com essa conta. O backup diário cria o SQLite/journal e o dump GPS na mesma execução, com manifesto SHA-256 e cópia externa opcional em ARTISYS_FROTA_BACKUP_DIR. Sem GPS instalado, mantém backup apenas do núcleo; se GPS estiver instalado mas falhar, não marca o conjunto como coordenado. Os snapshots não são uma transação distribuída e podem ter alguns segundos/minutos de diferença. A rotina não apaga os backups externos. Para recuperação, valide o manifesto antes de importar os bancos separadamente; a recuperação em máquina limpa exige reconfiguração das credenciais locais e homologação presencial.


## VPN privada com WireGuard (opcional, sem custo de licença)

Instale o WireGuard oficial no Windows, gere a chave do gateway remoto no próprio gateway e use o assistente de VPN em Rastreamento. Informe dois IPs privados utilizáveis da mesma rede /30, o endpoint do servidor, a porta UDP e apenas a chave pública do gateway. Após confirmar e aceitar o UAC, o assistente cria um túnel dedicado, limita o relay GPS ao peer e fornece a configuração do gateway (preencha a chave privada no gateway). Remover desativa o túnel e as regras próprias. Não altera VPNs externas nem abre o painel Traccar ou PostgreSQL. O roteador deve encaminhar a porta UDP escolhida se necessário; sob CGNAT é necessário endpoint acessível, por exemplo infraestrutura própria. Não baixa WireGuard silenciosamente.

## Benchmark descartável de longa duração

Com Node, dependências instaladas (`npm ci`) e Docker Compose local, sem Traccar real nas portas 8082/5055/5027:

```sh
node tooling/run-tracking-soak.mjs --confirm-disposable --minutes 4320 --devices 1000 --interval 30
```

Cria projeto Docker isolado, gera telemetria OsmAnd e Teltonika exclusivamente simulada, registra amostras e resultado em `qa-artifacts/frota-soak-*/`, remove os contêineres e volumes próprios ao terminar. Aprovação exige duração integral, todos os dispositivos posicionados, ingestão mínima de 80%, falhas até 1%, p95 de consultas até 2 segundos, posições recentes, ausência de erros de supervisão e RSS até 2 GB. O CI executa smoke reduzido; não equivale a 72 horas.
