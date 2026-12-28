# HANDOFF — Norma do Produto

> Documento-resumo do projeto completo. Feito para servir de contexto em novas sessões
> ou ao migrar o trabalho para outro projeto. Última atualização: 28/12/2026.
>
> 🌐 **Produção**: https://norma-produto.onrender.com (Cliente: `/` · Admin: `/admin`)

## 1. O que é o projeto

Sistema **"Norma do Produto"** para verificação de normas de produtos:

- Usuários terceiros (clientes) acessam uma página simples e veem os **números de carga** dos itens que estão sem norma.
- O administrador acessa a página de verificação, carrega dois arquivos `.txt`, faz a verificação e salva as normas de um banco central.
- Todos compartilham os mesmos dados via servidor central com SQLite (**Cenário B** — multiusuário).

**Idioma de toda a UI e comunicação: português (Brasil).**
**Sem imagens em nenhuma página. Zero dependências npm (apenas módulos nativos do Node).**

## 2. Estado atual

| Item | Situação |
|---|---|
| Código | ✅ Completo, testado localmente |
| Git | ✅ Pushado em `https://github.com/fcbmaciel-collab/norma_produto.git` (branch `main`, até `0a498ff` — opção (a) no ar, verificado em produção em 26/12/2026) |
| Deploy Render | ✅ No ar em https://norma-produto.onrender.com (25/12/2026) — páginas e API verificadas |
| Teste ponta-a-ponta | ⏳ Aguardando usuário carregar os `.txt` reais no `/admin` (admin → sync servidor → página cliente → salvar norma) |

## 3. Arquitetura

- **Servidor**: `server.js` — Node.js **>= 22.13.0** (usa `node:http` + `node:sqlite`, nativos). Roda com `node server.js`, porta 3000 (ou `PORT` do ambiente).
- **Banco**: SQLite nativo em `normas.db` (fora do git; criado automaticamente).
- **Front-end**: arquivos estáticos em `public/` (sem framework).

### Rotas de página
| URL | Página | Usuário |
|---|---|---|
| `/` | "Norma do Produto" (`public/cliente.html` + `cliente.js`) | Clientes — caixa de seleção com os números de carga; mostra "Sem cargas no momento" se vazio; atualiza via polling a cada 15 s |
| `/admin` | "Verificação de norma" (`public/index.html` + `script.js`) | Administrador — todo o fluxo de verificação |

### API (definida em server.js)
| Rota | Método | Função |
|---|---|---|
| `/api/verificacao` | POST | Recebe `{produtos:[{seqproduto, descricao, carga, fornecedor}]}` e **substitui** a tabela `produtos_sem_norma` (o admin sincroniza automaticamente após cada verificação) |
| `/api/cargas` | GET | Cargas distintas (DISTINCT, ordenadas) |
| `/api/fornecedores` | GET | Fornecedores distintos (endpoint pronto, reservado para futura 2ª caixa da página do cliente) |
| `/api/normas` | POST | Grava norma no banco (e marca solicitações pendentes do produto como "atendida") |
| `/api/normas` | GET | Lista últimas 500 normas |
| `/api/solicitacoes` | POST | Cria solicitação de alteração de norma `{seqproduto, descricao, normaSolicitada, motivo}` |
| `/api/solicitacoes` | GET | Lista solicitações (últimas 300) |
| `/api/solicitacoes/cancelar` | POST | Cancela solicitação pendente `{id}` |
| `/api/produtos?carga=X` | GET | Produtos sem norma da carga X, com a norma mais recente salva (tabela da página do cliente) |
| `/api/backup` | GET | Baixa o arquivo `normas.db` |

### Esquema do banco (SQLite)
- **`produtos_sem_norma`**: id, seqproduto, descricao, carga, fornecedor, atualizado_em — resultado atual da verificação (substituído a cada sync).
- **`normas`**: id, seqproduto, descricao, norma, altura, largura, profundidade, peso, data_fabricacao, data_validade, criado_em — normas salvas.
- **`solicitacoes_norma`** (módulo 26/12/2026): id, seqproduto, descricao, norma_solicitada, motivo, status ('pendente'/'atendida'), criado_em, resolvido_em — solicitações de alteração de norma feitas pelo admin.

## 4. Regras de negócio (decididas pelo usuário)

### Arquivos de entrada (formato .txt)
- Parser em **`public/importacao.js`** (módulo UMD, usado pelo navegador e pelos testes Node): detecta codificação (UTF-8, CP850, Windows-1252), delimitador (`;` `,` tab `|`), respeita campos entre aspas e reconhece o cabeçalho pelos identificadores `SEQPRODUTO` **ou** `CODIGO` — nunca assume que a primeira coluna é o identificador. Ver seção 4.3.
- **Arquivo 1 — "banco de dados" (`CadastroLogístico.txt`)**: usado para checar normas. Colunas usadas: identificador (`SEQPRODUTO` ou `CODIGO`) e `NORMA`.
- **Arquivo 2 — arquivo de pesquisa (`BaseCritica.txt`)**: coluna do código = `SEQPRODUTO` (ou `CODIGO`).

### Lógica da verificação
Para cada `SEQPRODUTO` do arquivo de pesquisa: entra na tabela de "sem norma" se **não existir** no banco de dados **ou** se existir com o campo `NORMA` vazio.

### Tabela de resultados
- Colunas (admin e cliente): COD PRODUTO, DESC PRODUTO, NORMA, ALTURA, LARGURA, PROFUNDIDADE, PESO, DATA FABRICAÇÃO, DATA VALIDADE.
- `DESC PRODUTO` vem da coluna **`DESCRICAO_1`** do arquivo de pesquisa (⚠️ cuidado: não confundir com `DESCRICAO`, usada no fornecedor).
- Altura máxima com rolagem **interna** (não rolar a página).
- **A tabela do admin é apenas informativa** (desde 26/12/2026, por pedido do usuário): clicar em uma linha **não abre mais nada**. O modal "Nova norma do Produto" (7 campos com legendas laterais) existe apenas na **página do cliente**:
  1. Norma do produto (placeholder "9x10") — obrigatório
  2. Altura ("medidas em cm") — obrigatório
  3. Largura ("medidas em cm") — obrigatório
  4. Profundidade ("medidas em cm") — obrigatório
  5. Peso — obrigatório
  6. Data de Fabricação ("01/01/26") — **NÃO obrigatória**
  7. Data de Validade ("01/01/26") — obrigatório
- Botões: **Salvar** (só habilita/grava com todos os obrigatórios preenchidos; grava no servidor via POST `/api/normas`) e **Cancelar** (fecha a janela). A janela só abre ao clicar em uma linha da tabela do **cliente**.

### Filtros (caixas de seleção no admin)
- **"Numero da Carga"** e **"Fornecedor"**, legendas na lateral das caixas. Primeira opção de cada uma = "Todos" (filtra com lógica AND).
- O fornecedor usa a coluna **`DESCRICAO`** do banco de dados (⚠️ não `DESCRICAO_1`).
- Deduplicação das opções (não inserir repetido).
- Caixas de carregamento de arquivo ficam **acima** do título "Verificação de norma".

### Página do cliente
- Título: **"Norma do Produto"**. Tem duas caixas de seleção com legenda lateral: **"Numero da Carga"** e **"Fornecedor"** (a 2ª caixa foi adicionada em 26/12/2026, carregada igual às do admin: primeira opção "Todos", deduplicação via Set, filtro combinado carga AND fornecedor).
- Mostra **"Sem cargas no momento"** quando não há dados.
- Tabela com 9 colunas: COD PRODUTO, DESC PRODUTO, NORMA, ALTURA, LARGURA, PROFUNDIDADE, PESO, DATA FABRICAÇÃO, DATA VALIDADE. COD PRODUTO = `SEQPRODUTO` e DESC PRODUTO = `DESCRICAO_1` (vindos do sync do admin); colunas de norma vêm da tabela `normas` (norma mais recente por produto) e são preenchidas pelo cliente.
- **A tabela do admin tem as MESMAS 9 colunas** (desde o commit `ab2f331`): as 7 primeiras colunas de norma são carregadas do servidor via `GET /api/produtos` (sem parâmetro = todos) após cada sincronização; ao salvar no modal do admin, a linha é atualizada localmente. `/api/produtos?carga=X` filtra por carga; sem parâmetro retorna todos.
- Linha clicável → janela "Nova norma do Produto" (7 campos, validação acima); salvar → POST `/api/normas` → recarrega tabela. Responsiva (regras em styles.css @media 640px).
- Polling de 15 s: cargas, fornecedores e produtos (`/api/produtos` sem parâmetro = todos, filtrados client-side por carga AND fornecedor).

## 4.1 Identidade visual — DARK PREMIUM (desde 26/12/2026)

- Paleta em CSS Custom Properties (`:root` em styles.css): fundo `#0B0F19`, superfícies `#161E2E`/`#1C2738`, primária `#6366F1`, secundária `#8B5CF6`, sucesso `#22C55E`, atenção `#F59E0B`, erro `#EF4444`, bordas `#263244`.
- Referências: Linear/Vercel/Stripe. Header com blur, logo em gradiente, cards com borda+sombra, tabelas com thead elevado e sticky, modal com animações, scrollbars finas, focos com anel indigo.
- O redesign foi feito SOMENTE em styles.css (nenhum HTML/JS alterado) — todas as classes originais foram preservadas. Regra do usuário: preservar funcionalidade antes de estética; não recriar o sistema sem necessidade.

## 4.2 Camada de segurança (26/12/2026)

- **Admin auth**: `ADMIN_PASSWORD` (env var; fail-closed — sem ela, `/admin` e rotas de admin bloqueadas com 503/401). Senha hasheada com scrypt apenas em memória (nunca em disco/git).
- **Sessões**: tabela `sessoes` (token_hash SHA-256, csrf_token, expira_em); cookie `norma_sessao` HttpOnly/SameSite=Strict (+Secure sob HTTPS), 12 h deslizante; rotas `/login-admin` e `/login` servem `login.html`; `/admin` sem sessão mostra o login.
- **CSRF**: token por sessão entregue em `GET /api/auth/status` (só para sessão válida); front-end guarda em `window.tokenCSRF` e envia no header `x-csrf-token` nos POSTs de admin (script.js e solicitacoes.js).
- **Rate limiting** (memória por IP): login 10/15min; POST /api/* 120/min → 429.
- **Validação**: função `texto(valor, max)` sanitiza e trunca entradas em verificacao/normas/solicitacoes.
- **Auditoria**: tabela `auditoria` + `GET /api/auditoria` (admin). Botão "Sair" no header do admin.
- **Rotas públicas** (clientes não autenticam): `/`, `/api/produtos`, `/api/cargas`, `/api/fornecedores`, `POST /api/normas`, `/api/auth/status`.
- ⚠️ **Importante para o deploy**: no Render é preciso definir a env var `ADMIN_PASSWORD`, senão o `/admin` fica bloqueado após o deploy.

## 4.3 Correção da importação de arquivos (28/12/2026)

**Problema**: ao importar `CadastroLogístico.txt` (3.275 registros, 19 colunas, CP850, tab), o sistema carregava só ~41-43 registros. Causa: (1) o arquivo é CP850, não UTF-8; (2) o cabeçalho usa `CODIGO`, não `SEQPRODUTO`; (3) o parser antigo usava a primeira coluna (`RUA`, só 43 valores distintos) como identificador, colapsando produtos via `Map`.

**Solução — novo módulo `public/importacao.js`** (UMD: `window.Importacao` no navegador, `module.exports` nos testes):
- `decodificar(bytes)`: tenta UTF-8 com flag fatal; se falhar, pontua CP850 vs Windows-1252 contando acentos do português. Tabela CP850 validada byte a byte contra o iconv do sistema no arquivo real.
- `detectarDelimitador(texto)`: pontua tab/`;`/`|`/`,` nas primeiras 200 linhas com `consistência × média de campos` (evita escolher tab quando o delimitador real é `;` e há linhas incompletas).
- `dividirLinha(linha, delim)`: divisão consciente de aspas (campo entre aspas nunca é dividido; `""` vira aspa literal dentro de campo).
- `acharIndiceIdentificador`: reconhece `SEQPRODUTO`/`CODIGO` (exact match, depois "contém"); cabeçalho não reconhecido → mensagem explicativa pedindo formato compatível.
- `parseArquivo(dados, nome)`: orquestra tudo e produz **relatório de importação**: nome do arquivo, codificação, delimitador, linhas lidas, registros válidos/rejeitados, códigos duplicados, coluna identificadora. O relatório aparece na UI (`#relatorioBanco`, `#relatorioProdutos`).
- `script.js`: ambos os carregadores de arquivo agora usam `Importacao.parseArquivo()` (leitura via ArrayBuffer); nada de lógica duplicada.

**Testes**: `tests/importacao.test.js` (node:test nativo, `npm test`) — 15 testes cobrindo os 12 cenários obrigatórios do protocolo do usuário + detecção de delimitador/codificação. **Todos passando, incluindo o teste 8c com o arquivo real `CadastroLogístico.txt`: 3.275 registros válidos, 0 rejeitados, 0 duplicados, CP850, tab, identificador `CODIGO`.**

## 5. Preferências do usuário (não violar)

- Toda a comunicação e UI em **português brasileiro**.
- **Não usar imagens** nas páginas.
- **Zero dependências npm** — só módulos nativos do Node.
- **Não fazer push no GitHub sem o OK explícito** do usuário.
- Usuários terceiros não devem ter acesso às áreas de arquivos — só informam normas e salvam.
- Usuário pré-feriu: SQLite (banco), Render (hospedagem), Cenário B.
- **Dados de produção são apenas para teste** (confirmado 26/12/2026): não se preocupa se o disco efêmero apagar o banco a cada deploy — pode-se fazer push livremente. Se um dia for uso real, revisituar persistência (disco pago ~US$1/mês ou banco externo).

## 6. Próximos passos

1. ~~Deploy no Render~~ ✅ **Concluído em 25/12/2026** — serviço em https://norma-produto.onrender.com.
2. ⚠️ **Plano grátis do Render tem disco efêmero**: `normas.db` é recriado a cada deploy/restart. Mitigar com backup periódico via `GET /api/backup` ou Disk pago (~US$1/mês).
3. Testar fluxo completo com dados reais: admin carrega .txt → sync → cliente vê cargas → modal salva norma. (Páginas e API já verificadas no ar; falta o teste com os arquivos do usuário.)
4. ~~exibir solicitações pendentes na página do cliente~~ ✅ Implementado como opção (a) em 26/12/2026 (push `0a498ff`, verificado no ar).
5. ~~Futuro (não aprovado ainda): senha no `/admin`~~ ✅ **Implementado em 27/12/2026** (commit `be4dcda`, camada de segurança completa — ver seção 4.2). Falta apenas o push (aguardando OK do usuário) e definir `ADMIN_PASSWORD` no Render. Domínio próprio continua não aprovado.
6. ⚠️ **Após o push do commit `be4dcda`, o `/admin` do Render ficará bloqueado (503) até o usuário definir a env var `ADMIN_PASSWORD` no dashboard do Render** (Environment).

## 6.1 Módulo: Solicitações de alteração de norma (26/12/2026 — formato final pedido pelo usuário)

- **Arquivos reais que o usuário vai usar**: banco de dados de pesquisa = **`CadastroLogistico.txt`**; arquivo dos produtos a analisar = **`BaseCritica.txt`**. O sistema não depende dos nomes (o admin seleciona os arquivos), mas as mensagens da UI citam os nomes.
- **Admin (seção "Solicitações de alteração de norma")**: caixa de texto "Código do produto" → digitar um código busca no banco de dados (CadastroLogistico.txt) pela coluna `SEQPRODUTO` (busca com atraso de 300 ms + Enter). Não encontrado → mensagem "verifique se o banco de dados (CadastroLogistico.txt) está correto". Encontrado → tabela da seção carrega 1 linha com 9 colunas: COD PRODUTO ← `SEQPRODUTO`, DESC PRODUTO ← `DESCCOMPLETA`, NORMA ← `NORMA`, ALTURA, LARGURA, PROFUNDIDADE, PESO, DATA DE FABRICAÇÃO (coluna contendo "FABRIC"), DATA DE VALIDADE (contendo "VALID").
- **Botão abaixo da tabela** ("📝 Fazer solicitação", habilita só com produto encontrado) → `POST /api/solicitacoes` com os dados completos da linha → salva em `solicitacoes_norma` (status 'pendente').
- **Lógica de negócio**: quando uma norma do produto é salva (`POST /api/normas`), as pendentes do produto viram 'atendida' automaticamente.
- **Modularidade**: `public/solicitacoes.js` (IIFE) consome a API global exposta por `script.js`: `window.buscarNoBanco(codigo)` e `window.temBancoCarregado()`, mais o evento `banco-carregado` (dispatch quando o CadastroLogístico é (re)carregado — a busca em andamento é refeita). A coluna AÇÃO da tabela principal e o modal antigo foram **removidos** (pedido do usuário em 26/12/2026).
- **Cliente (opção (a) aprovada em 26/12/2026)**: `GET /api/produtos` (sem parâmetro carga) agora mescla as solicitações **pendentes** do admin na resposta — o produto solicitado aparece automaticamente na tabela existente da página cliente (carga/fornecedor vazios, demais colunas com os dados da solicitação). Sem duplicar produto que já está em `produtos_sem_norma`; quando o cliente salva a norma, a solicitação vira 'atendida' e o produto some da tabela. `cliente.js` não precisou de alteração. Ao filtrar por uma carga específica, solicitações não aparecem (não têm carga).

## 7. Estrutura de arquivos

```
pagina-produtos/            (git: fcbmaciel-collab/norma_produto)
├── server.js               ← servidor HTTP + SQLite (zero deps)
├── package.json            ← engines: node >=22.13.0, start: node server.js, test: node --test tests/
├── README.md               ← instruções de uso e deploy
├── HANDOFF.md              ← este documento
├── .gitignore              ← exclui normas.db, -wal, -shm
├── tests/
│   └── importacao.test.js  ← 15 testes do módulo de importação (node:test)
└── public/
    ├── index.html          ← página /admin (verificação)
    ├── script.js           ← lógica do admin (verificação, filtros, modal, sync)
    ├── importacao.js       ← módulo de importação (codificação, delimitador, aspas, cabeçalho)
    ├── cliente.html        ← página / (cliente)
    ├── cliente.js          ← polling cargas/fornecedores/produtos a cada 15 s
    ├── solicitacoes.js     ← módulo de solicitações de alteração de norma (admin)
    ├── login.html / login.js ← página de login do admin
    └── styles.css          ← estilos compartilhados
```

## 8. Como rodar localmente

```bash
cd pagina-produtos
node server.js        # Admin: http://localhost:3000/admin · Cliente: http://localhost:3000/
npm test              # testes do módulo de importação (node --test)
```