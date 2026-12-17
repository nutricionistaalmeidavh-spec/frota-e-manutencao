# ArtiSys Frota + Manutenção

Gestão de veículos, manutenção preventiva e corretiva, fretes, equipamentos Munck, serviços de campo e financeiro operacional em um único aplicativo Windows, com acesso móvel local e rastreamento GPS opcional.

[Baixar instalador Windows](https://github.com/nutricionistaalmeidavh-spec/frota-e-manutencao/releases/latest) · [Documentação](docs/README.md) · [Status do produto](PRODUCT_STATUS.md) · [Site ArtiSys](https://artisys.dev)

![GitHub Release](https://img.shields.io/github/v/release/nutricionistaalmeidavh-spec/frota-e-manutencao)
![QA](https://github.com/nutricionistaalmeidavh-spec/frota-e-manutencao/actions/workflows/ci-frota-main.yml/badge.svg?branch=main)

## O que o sistema faz

| Área | Recursos |
| --- | --- |
| Frota | Veículos, motoristas, leituras de km/horímetro, abastecimentos, pneus, documentos e fornecedores |
| Manutenção | Planos preventivos, ordens de serviço, agenda, checklists, estoque e custos |
| Transporte | Viagens, fretes, rotas, contratos, despesas, ocorrências e recebimentos |
| Munck e locação | Equipamentos, inspeções, operadores, ajudantes, clientes, orçamento e OS comercial, controle de disponibilidade |
| Campo | Checklists, relatos, horas, fotos e assinaturas; fila offline limitada a checklists e relatos |
| Financeiro | Contas a pagar/receber, baixas parciais, custos por veículo, margens e indicadores |
| Documentos | Central de relatórios, favoritos, PDF/CSV/XLSX, importação CSV/XLSX e dossiê 360° na ficha do veículo |
| Rastreamento | Traccar opcional, celular por QR ou GT06 e Teltonika por IMEI, vigilância, posições, histórico, cercas e mapa offline |
| Administração | Usuários, permissões, auditoria, identidade da empresa, backup/restauração e atualização |

O contrato automatizado está em [qa/product-contract.json](qa/product-contract.json); veja a [matriz funcional](docs/FUNCTIONALITY_MATRIX.md) para os identificadores das telas e ações. Recursos comerciais não substituem emissão fiscal nem homologações externas.

## Instalar e começar

1. Abra a [release mais recente](https://github.com/nutricionistaalmeidavh-spec/frota-e-manutencao/releases/latest) e baixe o arquivo `ArtiSys-Frota-Setup-*.exe` (Windows x64).
2. Execute o instalador e abra o aplicativo. Configure o acesso administrativo local na primeira utilização, caso ainda não exista.
3. Cadastre a identidade da empresa, veículos, equipe e fornecedores. Importe planilhas se necessário, sempre revisando a prévia.
4. Cadastre leituras, abastecimentos, planos preventivos, fretes e ordens de serviço. Configure backups e teste uma restauração em ambiente separado.
5. Se desejar, configure o acesso pelo celular ou instale os serviços GPS conforme os guias abaixo.

Para conferir a integridade do instalador, compare seu SHA-256 com o arquivo `SHA256SUMS.txt` da mesma release:

```powershell
Get-FileHash -Algorithm SHA256 .\ArtiSys-Frota-Setup-X.Y.Z.exe
```

Substitua X.Y.Z pela versão baixada. Não instale arquivos de origem desconhecida. Versão do código em main e versão distribuída podem ser diferentes: consulte a release publicada.

## Arquitetura local-first

```mermaid
flowchart LR
  UI["Desktop Electron / React"] --> Host["Host e backend local"]
  Mobile["Celular / PWA na LAN"] -->|"HTTPS + pareamento"| Host
  Host --> SQLite[("SQLite operacional")]
  Host -->|"API REST local"| GPS["Traccar opcional"]
  GPS --> PG[("PostgreSQL GPS")]
  Client["Traccar Client"] -->|"HTTPS de ingestão"| Proxy["Proxy ou túnel opcional"]
  Proxy --> GPS
  UI --> Tiles["MapLibre / PMTiles local"]
```

- Desktop: Electron, React, Vite e SQLite; a interface web também tem adaptador IndexedDB para uso no navegador. O acesso móvel pareado usa o mesmo host/banco do desktop, não uma segunda cópia.
- Dados operacionais: `artisys-frota-manutencao.sqlite`, preservando os namespaces de migração frota e manutencao. No Windows, fica em `app.getPath('userData')/data`, fora da instalação.
- GPS: serviço independente; PostgreSQL guarda telemetria. Localização nunca altera o hodômetro operacional. Sem GPS, os demais módulos continuam disponíveis.
- Política: **core R$ 0, self-hosted e sem API paga obrigatória**. Cloudflare Tunnel, GitHub Releases e Google Drive são caminhos opcionais sujeitos a conta, conectividade e limites do provedor; infraestrutura, domínio, internet e dispositivos podem ter custos próprios. Isso não declara uma licença open source para o produto comercial inteiro.

## Celular: duas funcionalidades diferentes

| Função | Como funciona | Guia |
| --- | --- | --- |
| Acessar a gestão no celular | HTTPS local, computador aberto na mesma rede, código de pareamento e login | [Acesso móvel](docs/MOBILE_ACCESS.md) |
| Rastrear um veículo pelo celular | Traccar Client transmite GPS ao servidor configurado; rede móvel exige endpoint HTTPS alcançável | [Rastreamento](docs/TRACKING.md) |

Não exponha a porta 8787 do acesso móvel, a API administrativa 8082 ou o PostgreSQL 55432 na internet. O túnel opcional para GPS deve encaminhar apenas a ingestão 5055. Não há Worker/D1 obrigatório nem configuração Wrangler versionada neste repositório.

## Desenvolver localmente

Pré-requisitos: Git, Node.js 22 ou superior, npm; Windows x64 para o instalador e PowerShell para os scripts Windows. Docker é necessário somente para a integração GPS descartável no Linux.

```bash
git clone https://github.com/nutricionistaalmeidavh-spec/frota-e-manutencao.git
cd frota-e-manutencao
npm ci
npm run build:web
npm start
```

Para inspecionar a interface no Chromium:

```bash
npm run build:web
npm run preview:web
```

Abra http://127.0.0.1:4173. O preview não substitui os testes do host Electron, da LAN ou do GPS real.

## Testes e distribuição

```bash
npm run check
npm run qa:surface
npx playwright install chromium
npm run qa:web
```

No Windows, gere o instalador com `npm run build:win` (prepara componentes GPS versionados e compila a interface; não publica automaticamente). A saída fica em `release/`. A publicação é manual: em [Actions → Validar, empacotar e publicar Frota](https://github.com/nutricionistaalmeidavh-spec/frota-e-manutencao/actions/workflows/entrega-frota-standalone.yml), selecione main, marque publish_release e clique em Run workflow. Sem marcar a opção, apenas valida e gera artefatos. Exige QA e gates GPS Linux/Windows; merges não publicam versões. O atualizador consulta releases ao abrir e a cada cinco minutos, solicita autorização para baixar e depois instalar, e cria backup antes da instalação.

A certificação com banco legado real é independente do CI comum. Não confundir build aprovado com homologação física Android/iOS, migração do banco de um cliente ou certificação final F7/F8. Veja [desenvolvimento e release](docs/DEVELOPMENT.md) e [atualização](docs/AUTO_UPDATE.md).

## Organização do código

| Caminho | Responsabilidade |
| --- | --- |
| `src/` | Domínios, regras de negócio, integração Agro, rastreamento e finanças |
| `web/` | Interface React, PWA, importação e mapas |
| `runtime/` | Host, backend, acesso móvel e cliente Traccar |
| `electron/` | Janela desktop, IPC, serviços GPS e atualizador |
| `shared/`, `persistence/` | Infraestrutura compartilhada e persistência |
| `migrations/`, `seeds/` | Esquema e dados iniciais separados por domínio |
| `scripts/`, `tooling/` | Build, release, certificação e QA |
| `tests/`, `qa/` | Testes unitários, E2E e contratos |
| `.github/workflows/` | CI, release e rastreamento isolado |
| `docs/` | Documentação operacional e técnica |

## Segurança e suporte

Faça backups regulares, proteja dados pessoais e credenciais, utilize permissões mínimas e nunca publique tokens, QR de GPS, banco real ou localização de clientes em issues. Arquivamento é preferível à exclusão definitiva; esta exige administrador, código de confirmação e ausência de vínculos. Veja [operação e segurança](docs/OPERATIONS.md).

Projeto comercial ArtiSys. Consulte os termos de distribuição aplicáveis e as licenças dos componentes de terceiros em [rastreamento](docs/TRACKING.md). Este README não concede licença de redistribuição do produto.

**Documentação completa:** [docs/README.md](docs/README.md).
