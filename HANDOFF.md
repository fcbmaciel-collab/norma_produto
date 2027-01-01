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

## 4.4 Auditoria e finalização do importador (29/12/2026 — LOCAL, aguardando autorização de push)

### Correções da auditoria (revisão independente das 7 auditorias)

- **Seleção manual de codificação**: `parseArquivo(dados, nome, { codificacao })` aceita `'auto'|'UTF-8'|'CP850'|'WINDOWS-1252'|'UTF-16LE'|'UTF-16BE'`. Valor desconhecido → erro claro (nunca inventa codificação). Seleção manual tem prioridade total sobre a detecção. UI: `<select id="selCodBanco">` / `selCodProdutos` em cada área de arquivo.
- **Duplicidades**: o parser devolve apenas o **primeiro registro** de cada código (`linhasUnicas`); duplicados são contabilizados (`relatorio.codigosDuplicados`) e listados (`codigosDuplicadosLista`, cap 100). Problema do `Map.set` last-wins eliminado na origem.
- **.gitignore restaurado**: `node_modules/`, `normas.db*`, `normas_smoke.db*` (verificado com `git check-ignore`).
- **Teste 8c honesto**: usa a opção `{ skip }` do `node:test` — arquivo real ausente aparece como "skipped / teste NÃO executado", nunca como aprovado. O teste fixa o estado ATUAL do arquivo real do usuário (UTF-8 BOM, `;`, `CODIGO`): se for re-exportado em outro formato, o teste deve ser revisado.

### Finalização (lote atual — ainda não commitado)

- **Prévia da codificação**: `#previaBanco` / `#previaProdutos` mostram codificação usada + delimitador + amostra curta (160 chars, controles removidos) do conteúdo decodificado. Refeita automaticamente quando o usuário muda a codificação (bytes ficam em memória: `bytesBanco`/`bytesProdutos`). Renderizada **somente via `textContent`** (nunca innerHTML com conteúdo importado). Helper testável: `Importacao.previaAmostra(texto, maxChars)`.
- **UTF-16BE**: opção adicionada aos dois selects (backend já suportava; detecção automática por BOM `FE FF` mantida; sem BOM, usa-se a seleção manual).
- **Compatibilidade CSV/TXT — mesmo mecanismo**: novo `dividirRegistros(texto)` faz a divisão em **registros lógicos** respeitando aspas multilinha (campos CSV com quebras de linha dentro de aspas não quebram mais o parser — antes, `texto.split(/\r?\n/)` os quebrava). `parseArquivo` e `detectarDelimitador` passam a usar registros lógicos. Inputs aceitam `.txt,.csv`; CRLF normalizado.
- **Testes**: `tests/importacao.test.js` agora tem **30 testes** (node:test nativo): 12 cenários obrigatórios + seleção manual (14) + UTF-16LE BOM (15) + suíte CSV 16a–16g (`;`, `,`, campos entre aspas com vírgula E `;`, quebras de linha entre aspas + CRLF, `dividirRegistros`, Excel UTF-16LE, regressão tab) + prévia (17) + aspas malformadas 18a/18b/18c/19/20 (ver 4.5). Todos passando; 8c com arquivo real executado e aprovado (3.275 registros).

## 4.5 Correção: reprocessamento na troca de codificação (29/12/2026 — LOCAL, aguardando autorização de push)

**Problema**: os eventos `change` de `selCodBanco`/`selCodProdutos` chamavam apenas `atualizarPrevia()`. A prévia visual mudava, mas os dados em memória (mapas da verificação, relatório, status do arquivo) continuavam com a importação anterior — o usuário via uma codificação correta na prévia enquanto a aplicação usava dados desatualizados.

**Solução — `public/script.js` (sem duplicação de código)**:
- Corpos da importação extraídos para funções nomeadas `processarBanco(bytes, nomeArquivo)` e `processarProdutos(bytes, nomeArquivo)` (retornam `ok`). O carregamento inicial e o `change` chamam as mesmas funções — nada duplicado.
- Ao mudar a codificação de um arquivo já carregado: prévia → reprocessa os bytes originais (`bytesBanco`/`bytesProdutos`) → reconstrói mapas → atualiza relatório e status. **Não** reexecuta `executarVerificacao()` automaticamente (regra do usuário); o fluxo normal de verificação continua sob controle do usuário.
- Comportamento inicial preservado: banco carregado só verifica se `ok`; produtos sempre verifica.
- `mostrarRelatorio` exibe agora `registrosMalformadosAspas` quando > 0.

**Aspas malformadas — `public/importacao.js`**:
- `motivoAspasInvalidas(bruto, delim)` (exportada na API): detecta (1) aspas em posição inválida (conteúdo antes da aspa no campo), (2) **caracteres indevidos após o fechamento** de campo entre aspas (novo) e (3) aspa aberta sem fechamento no fim do arquivo (motivo agora informa que o conteúdo restante foi absorvido pela aspa).
- **Decisão final (protocolo "REJEIÇÃO SEGURA", 29/12/2026)**: registros com aspas estruturalmente inválidas são **REJEITADOS** — contabilizados uma única vez em `registrosMalformadosAspas` (+ `exemplosMalformadosAspas`, cap 100), **não entram em `linhas`** e não alimentam os mapas da aplicação. Sem dupla contagem em `registrosRejeitados` (`continue` antes das demais validações). Linhas absorvidas por aspa aberta não viram produtos independentes.

**Testes**: 18a (aspa aberta no fim: registro REJEITADO, linhas absorvidas não viram produtos, sem dupla contagem), 18b (aspas escapadas `""` balanceadas aceitas), 18c (caracteres após fechamento rejeitados), 19 (aspas em posição inválida REJEITADAS), 20 (CSV malformado entre válidos: só o malformado é rejeitado). `npm test`: **30/30 passando, 0 falhas** (8c com arquivo real EXECUTADO e aprovado: 3.275 registros).

**Demo de reprocessamento**: `C:\Users\Maciel\.lmstudio\scratchpads\k4\demo-reprocessamento.js` (stub mínimo de DOM em Node, carrega o `script.js` real) comprova: CP850 → forçar UTF-8 gera erro claro de validação → voltar CP850 restaura os dados; `change` em produtos atualiza status sem re-verificar; 3 eventos `banco-carregado` despachados.

### Codificações suportadas (resumo)

| Codificação | Auto | Manual | Observação |
|---|---|---|---|
| UTF-8 (com/sem BOM) | ✅ | ✅ (fatal: erro se não for) | BOM removido do texto |
| UTF-16 LE | ✅ (BOM FF FE) | ✅ | formato "Texto Unicode" do Excel |
| UTF-16 BE | ✅ (BOM FE FF) | ✅ (obrigatório sem BOM) | sem BOM, auto não detecta (ambiguidade) |
| CP850 | ✅ (pontuação PT) | ✅ | decodificadores single-byte nunca falham: "sem erro" ≠ "correto" — conferir pela prévia |
| Windows-1252 | ✅ (pontuação PT) | ✅ | idem CP850 |

### Delimitadores suportados: tabulação, ponto e vírgula, pipe, vírgula (detecção por consistência × média de campos, sobre registros lógicos). Identificadores reconhecidos no cabeçalho: `SEQPRODUTO` e `CODIGO` (exact match, depois "contém").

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
├── .gitignore              ← exclui normas.db, -wal, -shm, node_modules/, normas_smoke.db*
├── tests/
│   └── importacao.test.js  ← 30 testes do módulo de importação (node:test)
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

### 4.5. Validações finais do importador

- O diagnóstico CSV usa estados explícitos de campo (início, sem aspas, entre aspas e fechado). Uma nova aspa depois do fechamento é rejeitada, inclusive quando há espaços entre as aspas; espaços antes do delimitador/fim continuam tolerados. Aspas escapadas (`""`) dentro de campos entre aspas continuam válidas.
- O cabeçalho é validado estruturalmente antes de ser dividido e interpretado. Cabeçalho com aspas malformadas interrompe a importação com erro claro.
- UTF-16LE e UTF-16BE são decodificados com `TextDecoder` em modo fatal, rejeitando sequências inválidas e bytes finais incompletos.
- Ao alterar a codificação de um arquivo já carregado, os bytes originais são reprocessados, mas o resultado de verificação anterior é apagado e marcado como desatualizado. O usuário deve clicar em **Executar verificação** para recalcular; não há execução automática nessa alteração.
- Exemplos de rejeição e duplicidade usam o termo **registro** porque CSV pode conter quebras de linha dentro de campos entre aspas; o número exibido é ordinal do registro lógico, não necessariamente linha física.
- O script de testes aponta diretamente para `tests/importacao.test.js`, evitando diferenças de resolução de diretório entre ambientes Node/Windows/Linux.


## 4.6 Cabeçalho variável e Programação de Entregas (30/12/2026 — LOCAL)

- `public/importacao.js` agora procura o cabeçalho nas primeiras 20 linhas lógicas, ignorando títulos e linhas de preenchimento anteriores. O cabeçalho é reconhecido pela presença de um identificador aceito; não basta uma linha ter delimitadores.
- Identificadores reconhecidos: `SEQPRODUTO`, `CODIGO` e `COD. PRODUTO`. A comparação remove acentos, espaços e pontuação (`COD. PRODUTO` → `CODPRODUTO`), preservando o nome original normalizado em maiúsculas no relatório.
- O relatório informa `linhaCabecalho` (linha física original) e `registroCabecalho` (posição lógica). `public/script.js` exibe a linha do cabeçalho no relatório visual.
- Testes adicionados para cabeçalho após título/linhas de preenchimento, normalização do identificador, cabeçalho inexistente e arquivo real `Programação de Entregas.csv`.
- Não houve alteração em autenticação, sessões, CSRF, servidor ou banco de dados.
- Resultado do arquivo real deve ser registrado após executar `PROGRAMACAO_ENTREGAS=... npm test` (PowerShell: `$env:PROGRAMACAO_ENTREGAS=...; npm test`).


### Implementação do cruzamento da primeira tabela do Admin

- A primeira tabela cruza a Programação de Entregas (`COD. PRODUTO`) com o CadastroLogistico (`SEQPRODUTO`), preservando a ordem e todos os registros da programação.
- A leitura continua usando `Importacao.parseArquivo`, com opções locais para preservar duplicidades e, na programação, manter registros com código vazio para que não sejam descartados.
- `public/cruzamento.js` contém a lógica pura do cruzamento. Códigos são convertidos para texto e aparados, sem conversão numérica, preservando zeros à esquerda.
- O cadastro usa `DESCCOMPLETA`, `PALETELASTRO`, `PALETEALTURA`, `ALTURA`, `LARGURA`, `PROFUND` e `PESOBRUTO` (origem confirmada pelo usuário para a coluna PESO).
- Duplicidades no CadastroLogistico são relatadas; a primeira ocorrência é usada para preencher a tabela.
- Conteúdo da tabela é inserido com `textContent`; autenticação, sessão, CSRF, cookies e rotas do servidor não foram alterados.
- Testes adicionais em `tests/cruzamento.test.js` e `tests/cruzamento-arquivos.test.js`.

## Filtros da tabela no padrão Excel
- Os campos de texto em linha foram substituídos por botões de menu nos cabeçalhos das 10 colunas.
- Cada menu oferece pesquisa de valores distintos, seleção múltipla por checkbox, selecionar todos, limpar seleção e aplicar/cancelar.
- Há ordenação crescente e decrescente por coluna; a ordenação atua sobre uma cópia dos resultados filtrados e não altera a ordem base dos registros.
- Filtros entre colunas são combinados por E; valores selecionados dentro de uma coluna são combinados por OU.
- O botão global Limpar filtros remove filtros de coluna, carga, fornecedor e ordenação.
- Menus fecham por clique fora ou tecla Escape.


## Implementação: coluna SENHA e integridade da seleção (31/12/2026)

- A coluna **SENHA** da tabela principal vem exclusivamente da coluna `SENHA` da Programação de Entregas. A busca é feita pelo nome do cabeçalho, sem depender da posição da coluna.
- O valor é mantido como texto (`String`), preservando zeros à esquerda. Também é exibido quando o código do produto não é encontrado no CadastroLogistico.
- A coluna foi inserida após **DESC PRODUTO**. Os índices dos filtros Excel foram deslocados e atualizados para as 11 colunas filtráveis (COD PRODUTO até DATA RECEBIMENTO).
- A seleção para envio deixou de usar índices numéricos da lista e passou a guardar referências dos próprios objetos de produto em um `Set`. Filtrar e ordenar a tabela não muda a identidade dos itens selecionados.
- A seleção é limpa quando a verificação é executada novamente ou quando o resultado é invalidado por troca de codificação, evitando que uma seleção antiga seja aplicada a uma nova importação.
- O payload de envio para o cliente permanece inalterado: a SENHA é exibida e filtrável na tabela principal, mas não é enviada nem persistida na API do cliente, pois esse comportamento não foi solicitado.
- Testes acrescentados em `tests/cruzamento.test.js`: preservação de zeros à esquerda, SENHA em produto não encontrado e ocorrências repetidas.
- **Validação pendente:** executar `npm test` no checkout atualizado da branch e fazer teste manual da tabela/filtros/envio. A alteração foi gravada na branch `implementacao-cruzamento-filtros`; não houve merge, alteração da `main` nem deploy.

## 4.7 Funcionalidades administrativas e página do cliente (01/01/2027 — IMPLEMENTAÇÃO NA BRANCH)

### Deduplicação por COD PRODUTO
- A identidade do registro é exclusivamente o **COD PRODUTO**. A função cruzarProdutos() preserva a primeira ocorrência da Programação de Entregas e descarta ocorrências posteriores com o mesmo código, mesmo que a SENHA, carga ou fornecedor sejam diferentes.
- A primeira ocorrência preserva sua SENHA como texto, inclusive zeros à esquerda.
- O envio incremental ao servidor também verifica existência apenas por seqproduto; carga, fornecedor e senha não criam uma segunda identidade.
- As consultas públicas do banco retornam apenas a primeira linha legada de cada código, sem apagar automaticamente duplicidades antigas do SQLite.
- O endpoint legado /api/verificacao também evita inserir códigos repetidos durante a sincronização.

### SENHA e filtros do cliente
- O payload de envio inclui senha, armazenada na coluna produtos_sem_norma.senha (migração defensiva para bancos existentes).
- GET /api/produtos retorna a SENHA junto aos dados do produto. A SENHA é metadado/filtro, não chave de identidade.
- Página cliente agora tem filtro adicional por SENHA, combinado com carga e fornecedor. Valores são preservados como texto.

### Visibilidade pública sem apagar dados
- Estado cliente_visivel persistido na tabela configuracoes, inicializado como visível.
- Admin pode ocultar/restaurar a tabela pública por POST /api/admin/cliente/visibilidade (sessão + CSRF).
- GET /api/produtos informa cliente_visivel; a página do cliente oculta a lista quando a flag está desligada. Os registros continuam no SQLite.

### Limpeza definitiva do histórico
- Botão administrativo separado, com confirmação no navegador e solicitação de senha administrativa.
- POST /api/admin/limpar-historico exige sessão, CSRF e senha correta (limite de tamanho validado no servidor).
- Em transação SQLite, apaga produtos_sem_norma, normas e solicitacoes_norma; preserva auditoria, sessões e configurações.
- A linha de auditoria é inserida dentro da mesma transação. Se a auditoria falhar, a limpeza sofre rollback.
- A senha não é incluída em detalhes de auditoria nem armazenada.

### Impressão
- Botão na página cliente consulta GET /api/normas/relatorio.
- Relatório inclui todos os produtos com norma salva, uma linha por COD PRODUTO com a norma mais recente, inclusive primeiro cadastro, sem o limite de 500 linhas da listagem administrativa.
- A impressão ignora os filtros atuais da tabela. Células são preenchidas com textContent; CSS de impressão oculta o restante da página.

### Apresentação
- Fonte e espaçamento compactados somente em #tabelaResultado (admin) e .tabela-cliente-compacta (cliente).
- Não foram alterados padding e tipografia globais das demais tabelas.

### Validação e estado
- Teste unitário de cruzamento atualizado para exigir deduplicação por código mesmo quando a SENHA difere e preservar os metadados da primeira ocorrência.
- **Ainda não executar testes nesta etapa**: aguardar aviso ao usuário quando a implementação e a revisão estática estiverem concluídas. A validação com npm test e testes manuais será solicitada depois.
- Alterações gravadas na branch implementacao-cruzamento-filtros; nenhuma alteração na main, nenhum merge e nenhum deploy.

## 4.8 Ajustes de fluxo: impressão administrativa e filtros (01/01/2027)

- O botão **Imprimir normas cadastradas** foi transferido da página do cliente para a página administrativa. A página cliente não contém mais botão, área de relatório nem lógica de impressão.
- A impressão administrativa consulta GET /api/normas/relatorio e inclui todos os produtos com norma salva, sem depender dos filtros da tabela.
- O filtro **Número da Carga** foi removido da interface e da lógica de filtragem tanto na página cliente quanto na administração. O dado carga permanece armazenado no banco e no payload legado, sem ser critério de filtragem dessas páginas.
- O filtro **Fornecedor** passa a ser alimentado exclusivamente pela coluna FORNECEDOR do arquivo Programação de Entregas.csv. A leitura do cabeçalho é feita pelo nome exato da coluna; não usa mais DESCRICAO/DESCRICAO_1 como fallback para fornecedor.
- A página cliente mantém os filtros Fornecedor e SENHA; o filtro SENHA continua vindo da coluna SENHA da Programação de Entregas.
- Alterações feitas na branch implementacao-cruzamento-filtros. Aguardando revisão visual e testes funcionais do usuário; não houve merge na main nem deploy.

## 4.9 Fornecedor como coluna da tabela administrativa (01/01/2027)

- Removido o seletor geral de Fornecedor da página administrativa.
- Adicionada a coluna **FORNECEDOR** à tabela principal, posicionada após SENHA.
- A coluna usa exatamente o valor extraído da coluna FORNECEDOR de Programação de Entregas.csv (propriedade descricaoFornecedor no objeto de cruzamento).
- A coluna FORNECEDOR possui filtro e ordenação no menu de coluna, integrado ao mecanismo de filtros múltiplos da tabela. Os índices das colunas seguintes foram atualizados.
- A página do cliente mantém o filtro geral Fornecedor, alimentado pelos valores enviados ao servidor.
- Alterações na branch implementacao-cruzamento-filtros. Ainda pendente execução dos testes e validação visual pelo usuário.

## 4.10 Ordem das colunas administrativas (01/01/2027)

- A tabela principal da administração agora apresenta, após a coluna de seleção, SENHA, FORNECEDOR, COD PRODUTO e DESC PRODUTO, nessa ordem.
- Os filtros e a ordenação das colunas foram reindexados para refletir a nova posição; NORMA e os campos seguintes mantêm a ordem e seus índices atualizados.
- As células são renderizadas na mesma ordem dos cabeçalhos. A SENHA continua como texto, preservando zeros à esquerda.
