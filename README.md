# Norma do Produto — Verificação de Normas (Cenário B: multiusuário)

Ferramenta de verificação de normas de produtos com **servidor central** (Node.js + SQLite). Vários usuários acessam pela internet e compartilham os mesmos dados.

## Requisitos

- **Node.js 22.13 ou superior** (usa o SQLite nativo do Node — zero dependências npm)

## Como rodar localmente

```bash
node server.js
```

| Página | URL | Para quem |
|---|---|---|
| Norma do Produto | `http://localhost:3000/` | Clientes (caixa de seleção com os números de carga) |
| Verificação de norma | `http://localhost:3000/admin` | Administrador (carrega os `.txt`, faz a verificação e sincroniza) |

## Como funciona

1. O administrador acessa `/admin`, carrega o banco de dados `.txt` e o arquivo de produtos `.txt`
2. A verificação gera a lista de produtos sem norma e **sincroniza automaticamente com o servidor** (tabela `produtos_sem_norma`)
3. A página do cliente (`/`) lê `GET /api/cargas` e preenche a caixa "Numero da Carga" (atualiza a cada 15 s). Sem dados, mostra **"Sem cargas no momento"**
4. O salvamento da janela "Nova norma do Produto" (página do cliente) grava na tabela `normas` do servidor
5. **Solicitações de alteração de norma**: na seção do admin, o admin digita o "Código do produto" — o sistema busca no banco de dados (`CadastroLogistico.txt`) pela coluna `SEQPRODUTO` e exibe a linha na tabela da seção (COD PRODUTO, DESC PRODUTO, NORMA, ALTURA, LARGURA, PROFUNDIDADE, PESO, DATA DE FABRICAÇÃO, DATA DE VALIDADE). O botão abaixo da tabela envia a solicitação; ela é marcada automaticamente como "atendida" quando uma norma do produto é salva no servidor. **Produtos com solicitação pendente aparecem automaticamente na tabela da página do cliente** (opção (a)); quando o cliente salva a norma do produto, a solicitação é resolvida e o produto sai da tabela

## API

| Rota | Método | Descrição |
|---|---|---|
| `/api/verificacao` | POST | Substitui a lista de produtos sem norma `{produtos:[{seqproduto, descricao, carga, fornecedor}]}` |
| `/api/cargas` | GET | Lista de números de carga distintos |
| `/api/fornecedores` | GET | Lista de fornecedores distintos (reservado para a futura 2ª caixa) |
| `/api/normas` | POST | Grava uma norma informada |
| `/api/normas` | GET | Lista as normas gravadas (últimas 500) |
| `/api/solicitacoes` | POST | Cria solicitação de alteração de norma `{seqproduto, descricao, norma, altura, largura, profundidade, peso, dataFabricacao, dataValidade}` (módulo do admin) |
| `/api/solicitacoes` | GET | Lista as solicitações (últimas 300, mais recentes primeiro) |
| `/api/solicitacoes/cancelar` | POST | Cancela uma solicitação pendente `{id}` |
| `/api/backup` | GET | Baixa o arquivo `normas.db` (backup do banco) |

## Deploy no Render

1. Faça push deste repositório para o GitHub (já feito)
2. No [Render](https://render.com), crie uma conta → **New → Web Service** → conecte o repositório `norma_produto`
3. O Render lê o `package.json` (build command vazio, start: `node server.js`) e a versão do Node vem de `engines`
4. Plano grátis: o serviço "dorme" após 15 min sem acesso (a primeira requisição leva ~30 s) e o **disco é efêmero** — o `normas.db` é recriado a cada deploy/reinício. Use `GET /api/backup` periodicamente para guardar o banco, ou contrate um **Disk** pago (~US$ 1/mês) para persistência

## Estrutura

```
pagina-produtos/
├── server.js            ← servidor (node:http + node:sqlite)
├── package.json
├── normas.db            ← banco de dados (criado automaticamente, fora do git)
└── public/
    ├── cliente.html     ← página do cliente (/)
    ├── cliente.js
    ├── index.html       ← área administrativa (/admin)
    ├── script.js
    ├── solicitacoes.js  ← módulo de solicitações de alteração de norma (admin)
    └── styles.css
```
## Segurança (26/12/2026)

- **Senha administrativa**: variável de ambiente `ADMIN_PASSWORD` (nunca vai para o git nem para o disco).
  - Local (Git Bash): `ADMIN_PASSWORD=sua-senha node server.js`
  - Local (cmd): `set ADMIN_PASSWORD=sua-senha&& node server.js`
  - Render: Dashboard → seu serviço → Environment → add `ADMIN_PASSWORD`
  - **Sem a variável definida, `/admin` e as rotas administrativas ficam BLOQUEADAS (fail-closed).**
- **Rotas protegidas** (exigem sessão de administrador; as de escrita também exigem token CSRF no header `x-csrf-token`):
  - `POST /api/verificacao`, `POST /api/solicitacoes`, `GET /api/solicitacoes`, `POST /api/solicitacoes/cancelar`, `GET /api/backup`, `GET /api/auditoria`
  - A página `/admin` sem sessão válida mostra a página de login (`/login-admin`).
- **Rotas públicas** (clientes não fazem login): `/` (cliente), `/api/produtos`, `/api/cargas`, `/api/fornecedores`, `POST /api/normas`, `/api/auth/status`.
- **Sessões**: cookie `norma_sessao` HttpOnly + SameSite=Strict (+ Secure quando atrás de HTTPS), validade 12 h com renovação deslizante; token da sessão guardado no banco apenas como hash SHA-256.
- **Rate limiting** (memória, por IP): login 10 tentativas/15 min (429); escritas na API 120/min (429).
- **Validação de entradas**: sanitização (remove caracteres de controle) e limites de tamanho por campo no servidor.
- **Auditoria**: tabela `auditoria` registra login_ok, login_falha, login_bloqueado, logout, sincronizacao, solicitacao_criada, solicitacao_cancelada e backup. Consulta: `GET /api/auditoria` (admin autenticado).
- **Botão "Sair"** no cabeçalho do `/admin` encerra a sessão.
