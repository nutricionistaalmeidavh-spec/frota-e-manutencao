# Provisionamento de identidade do cliente (P16)

A Central ArtiSys, o instalador, a licença e o login permanecem comuns. Um perfil JSON define exclusivamente a identidade visual da empresa; não é uma licença nem contém senhas, tokens ou usuários.

Em Configurações > Identidade da empresa, o administrador pode habilitar a identidade visual, exportar o perfil e importar outro perfil (salvar explicitamente). O nome e o logo aparecem na área autenticada; relatórios usam a mesma identidade.

Antes de inicializar uma nova pasta de dados, prepare o perfil usando Node e o código do produto ou pacote de servidor:

```sh
node tooling/provision-client.mjs "<perfil.json>" "<pasta-de-dados-vazia>"
```

Exemplo:

```json
{"schema":1,"product":"fleet-maintenance","company":{"name":"Empresa Exemplo","email":"contato@example.invalid"}}
```

O perfil se aplica na primeira inicialização do banco. A conta administrativa deve ser criada normalmente e a licença comercial deve ser ativada pela Central. Para instalações existentes utilize Configurações; o provisionador recusa pastas não vazias.
