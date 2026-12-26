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
4. O salvamento da janela "Nova norma do Produto" (admin) grava na tabela `normas` do servidor

## API

| Rota | Método | Descrição |
|---|---|---|
| `/api/verificacao` | POST | Substitui a lista de produtos sem norma `{produtos:[{seqproduto, descricao, carga, fornecedor}]}` |
| `/api/cargas` | GET | Lista de números de carga distintos |
| `/api/fornecedores` | GET | Lista de fornecedores distintos (reservado para a futura 2ª caixa) |
| `/api/normas` | POST | Grava uma norma informada |
| `/api/normas` | GET | Lista as normas gravadas (últimas 500) |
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
    └── styles.css
```