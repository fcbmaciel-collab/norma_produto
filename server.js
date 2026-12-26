// =========================================================
// Servidor "Norma do Produto" — Cenário B (multiusuário)
// Zero dependências: node:http + node:sqlite (Node >= 22.13)
//
// Rodar:  node server.js
//   Cliente:  http://localhost:3000/        → página "Norma do Produto"
//   Admin:    http://localhost:3000/admin  → ferramenta de verificação
// =========================================================

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const PORTA = process.env.PORT || 3000;
const DIR_PUBLIC = path.join(__dirname, 'public');
const ARQUIVO_DB = process.env.DB_PATH || path.join(__dirname, 'normas.db');
const MAX_REGISTROS = 10000;

// ===== Banco de dados =====
const db = new DatabaseSync(ARQUIVO_DB);
db.exec(`
  PRAGMA journal_mode = WAL;

  CREATE TABLE IF NOT EXISTS produtos_sem_norma (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    seqproduto TEXT NOT NULL,
    descricao TEXT,
    carga TEXT,
    fornecedor TEXT,
    atualizado_em TEXT DEFAULT (datetime('now', 'localtime'))
  );

  CREATE TABLE IF NOT EXISTS normas (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    seqproduto TEXT NOT NULL,
    descricao TEXT,
    norma TEXT,
    altura TEXT,
    largura TEXT,
    profundidade TEXT,
    peso TEXT,
    data_fabricacao TEXT,
    data_validade TEXT,
    criado_em TEXT DEFAULT (datetime('now', 'localtime'))
  );

  -- Módulo: Solicitações de alteração de norma (criado pelo admin a qualquer hora)
  CREATE TABLE IF NOT EXISTS solicitacoes_norma (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    seqproduto TEXT NOT NULL,
    descricao TEXT,
    norma_solicitada TEXT,
    motivo TEXT,
    status TEXT NOT NULL DEFAULT 'pendente', -- 'pendente' | 'atendida'
    criado_em TEXT DEFAULT (datetime('now', 'localtime')),
    resolvido_em TEXT
  );
`);

// Migração defensiva: bancos criados antes de 26/12/2026 não têm as colunas
// completas do produto — adiciona as que faltarem (erro = coluna já existe)
const colunasSolicitacoes = [
  'norma TEXT',
  'altura TEXT',
  'largura TEXT',
  'profundidade TEXT',
  'peso TEXT',
  'data_fabricacao TEXT',
  'data_validade TEXT',
];
for (const coluna of colunasSolicitacoes) {
  try { db.exec(`ALTER TABLE solicitacoes_norma ADD COLUMN ${coluna}`); } catch (e) { /* já existe */ }
}

const stmts = {
  limparProdutos: db.prepare('DELETE FROM produtos_sem_norma'),
  inserirProduto: db.prepare(
    'INSERT INTO produtos_sem_norma (seqproduto, descricao, carga, fornecedor) VALUES (?, ?, ?, ?)'
  ),
  cargas: db.prepare(`
    SELECT DISTINCT carga FROM produtos_sem_norma
    WHERE carga IS NOT NULL AND TRIM(carga) <> ''
    ORDER BY carga
  `),
  fornecedores: db.prepare(`
    SELECT DISTINCT fornecedor FROM produtos_sem_norma
    WHERE fornecedor IS NOT NULL AND TRIM(fornecedor) <> ''
    ORDER BY fornecedor
  `),
  inserirNorma: db.prepare(`
    INSERT INTO normas
      (seqproduto, descricao, norma, altura, largura, profundidade, peso, data_fabricacao, data_validade)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `),
  listarNormas: db.prepare('SELECT * FROM normas ORDER BY id DESC LIMIT 500'),
  // ===== Módulo: Solicitações de alteração de norma =====
  criarSolicitacao: db.prepare(`
    INSERT INTO solicitacoes_norma
      (seqproduto, descricao, norma_solicitada, motivo,
       norma, altura, largura, profundidade, peso, data_fabricacao, data_validade)
    VALUES (?, ?, '', '', ?, ?, ?, ?, ?, ?, ?)
  `),
  listarSolicitacoes: db.prepare(`
    SELECT * FROM solicitacoes_norma ORDER BY id DESC LIMIT 300
  `),
  cancelarSolicitacao: db.prepare(`
    DELETE FROM solicitacoes_norma WHERE id = ? AND status = 'pendente'
  `),
  // Opção (a): produtos com solicitação pendente aparecem na tabela do cliente
  solicitacoesPendentes: db.prepare(`
    SELECT seqproduto, descricao, norma, altura, largura, profundidade, peso,
           data_fabricacao, data_validade
    FROM solicitacoes_norma
    WHERE status = 'pendente'
    ORDER BY seqproduto
  `),
  // Ao salvar uma norma, as solicitações pendentes do produto são marcadas como atendidas
  resolverSolicitacoes: db.prepare(`
    UPDATE solicitacoes_norma
    SET status = 'atendida', resolvido_em = datetime('now', 'localtime')
    WHERE seqproduto = ? AND status = 'pendente'
  `),
  // Produtos sem norma de uma carga, com a norma mais recente salva (se houver)
  produtosPorCarga: db.prepare(`
    SELECT p.seqproduto, p.descricao, p.carga, p.fornecedor,
           n.norma, n.altura, n.largura, n.profundidade, n.peso,
           n.data_fabricacao, n.data_validade
    FROM produtos_sem_norma p
    LEFT JOIN normas n ON n.id = (
      SELECT MAX(id) FROM normas WHERE normas.seqproduto = p.seqproduto
    )
    WHERE p.carga = ?
    ORDER BY p.seqproduto
  `),
  // Todos os produtos sem norma, com a norma mais recente salva (se houver)
  produtosTodos: db.prepare(`
    SELECT p.seqproduto, p.descricao, p.carga, p.fornecedor,
           n.norma, n.altura, n.largura, n.profundidade, n.peso,
           n.data_fabricacao, n.data_validade
    FROM produtos_sem_norma p
    LEFT JOIN normas n ON n.id = (
      SELECT MAX(id) FROM normas WHERE normas.seqproduto = p.seqproduto
    )
    ORDER BY p.seqproduto
  `),
};

// ===== Utilitários =====
function enviarJSON(res, status, objeto) {
  const corpo = JSON.stringify(objeto);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(corpo),
  });
  res.end(corpo);
}

function lerCorpo(req, limite = 5e6) {
  return new Promise((resolve, reject) => {
    let corpo = '';
    req.on('data', (pedaco) => {
      corpo += pedaco;
      if (corpo.length > limite) {
        reject(new Error('payload muito grande'));
        req.destroy();
      }
    });
    req.on('end', () => resolve(corpo));
    req.on('error', reject);
  });
}

const TIPOS = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.ico': 'image/x-icon',
};

// ===== Servidor =====
const servidor = http.createServer(async (req, res) => {
  const caminho = new URL(req.url, `http://${req.headers.host}`).pathname;

  try {
    // --- API: sincronizar resultado da verificação (vindo do /admin) ---
    if (caminho === '/api/verificacao' && req.method === 'POST') {
      const dados = JSON.parse((await lerCorpo(req)) || '{}');
      const produtos = Array.isArray(dados.produtos) ? dados.produtos.slice(0, MAX_REGISTROS) : [];

      db.exec('BEGIN');
      try {
        stmts.limparProdutos.run();
        for (const p of produtos) {
          const seq = String(p.seqproduto || '').trim();
          if (!seq) continue;
          stmts.inserirProduto.run(
            seq,
            String(p.descricao || '').trim(),
            String(p.carga || '').trim(),
            String(p.fornecedor || '').trim()
          );
        }
        db.exec('COMMIT');
      } catch (erro) {
        db.exec('ROLLBACK');
        throw erro;
      }

      return enviarJSON(res, 200, { ok: true, recebidos: produtos.length });
    }

    // --- API: cargas (para a caixa de seleção do cliente) ---
    if (caminho === '/api/cargas' && req.method === 'GET') {
      const linhas = stmts.cargas.all();
      return enviarJSON(res, 200, { ok: true, cargas: linhas.map((l) => l.carga) });
    }

    // --- API: fornecedores (para a futura segunda caixa) ---
    if (caminho === '/api/fornecedores' && req.method === 'GET') {
      const linhas = stmts.fornecedores.all();
      return enviarJSON(res, 200, { ok: true, fornecedores: linhas.map((l) => l.fornecedor) });
    }

    // --- API: produtos sem norma de uma carga (tabela da página do cliente) ---
    if (caminho === '/api/produtos' && req.method === 'GET') {
      const url = new URL(req.url, `http://${req.headers.host}`);
      const carga = (url.searchParams.get('carga') || '').trim();
      // Com carga: filtra pela carga; sem carga: todos os produtos.
      // Opção (a): solicitações pendentes do admin também aparecem aqui
      // (produtos sem norma solicitados), desde que ainda não estejam na
      // base da verificação (sem duplicar a mesma linha).
      let linhas = carga ? stmts.produtosPorCarga.all(carga) : stmts.produtosTodos.all();
      if (!carga) {
        const vistos = new Set(linhas.map((p) => p.seqproduto));
        for (const s of stmts.solicitacoesPendentes.all()) {
          if (vistos.has(s.seqproduto)) continue;
          vistos.add(s.seqproduto);
          linhas.push({
            seqproduto: s.seqproduto,
            descricao: s.descricao || '',
            carga: '',
            fornecedor: '',
            norma: s.norma || '',
            altura: s.altura || '',
            largura: s.largura || '',
            profundidade: s.profundidade || '',
            peso: s.peso || '',
            data_fabricacao: s.data_fabricacao || '',
            data_validade: s.data_validade || '',
          });
        }
      }
      return enviarJSON(res, 200, { ok: true, produtos: linhas });
    }

    // --- API: salvar norma informada no admin ---
    if (caminho === '/api/normas' && req.method === 'POST') {
      const dados = JSON.parse((await lerCorpo(req)) || '{}');
      const seq = String(dados.seqproduto || '').trim();
      if (!seq) return enviarJSON(res, 400, { ok: false, erro: 'Informe o código do produto.' });

      const resultado = stmts.inserirNorma.run(
        seq,
        String(dados.descricao || '').trim(),
        String(dados.norma || '').trim(),
        String(dados.altura || '').trim(),
        String(dados.largura || '').trim(),
        String(dados.profundidade || '').trim(),
        String(dados.peso || '').trim(),
        String(dados.dataFabricacao || '').trim(),
        String(dados.dataValidade || '').trim()
      );
      // Módulo solicitações: norma salva => solicitações pendentes do produto viram "atendida"
      try { stmts.resolverSolicitacoes.run(seq); } catch (e) { /* não bloqueia o fluxo */ }

      return enviarJSON(res, 200, { ok: true, id: Number(resultado.lastInsertRowid) });
    }

    // --- API: listar normas salvas ---
    if (caminho === '/api/normas' && req.method === 'GET') {
      return enviarJSON(res, 200, { ok: true, dados: stmts.listarNormas.all() });
    }

    // ===== Módulo: Solicitações de alteração de norma (admin) =====

    // Criar solicitação (o admin pode solicitar a qualquer hora)
    // Carga aceita (novo formato): {seqproduto, descricao, norma, altura, largura,
    // profundidade, peso, dataFabricacao, dataValidade} — dados da linha do Cad_log.txt
    if (caminho === '/api/solicitacoes' && req.method === 'POST') {
      const dados = JSON.parse((await lerCorpo(req)) || '{}');
      const seq = String(dados.seqproduto || '').trim();
      if (!seq) return enviarJSON(res, 400, { ok: false, erro: 'Informe o código do produto.' });

      const resultado = stmts.criarSolicitacao.run(
        seq,
        String(dados.descricao || '').trim(),
        String(dados.norma || '').trim(),
        String(dados.altura || '').trim(),
        String(dados.largura || '').trim(),
        String(dados.profundidade || '').trim(),
        String(dados.peso || '').trim(),
        String(dados.dataFabricacao || '').trim(),
        String(dados.dataValidade || '').trim()
      );
      return enviarJSON(res, 200, { ok: true, id: Number(resultado.lastInsertRowid) });
    }

    // Listar solicitações (mais recentes primeiro)
    if (caminho === '/api/solicitacoes' && req.method === 'GET') {
      const linhas = stmts.listarSolicitacoes.all();
      return enviarJSON(res, 200, { ok: true, solicitacoes: linhas });
    }

    // Cancelar solicitação pendente (não cancela as já atendidas)
    if (caminho === '/api/solicitacoes/cancelar' && req.method === 'POST') {
      const dados = JSON.parse((await lerCorpo(req)) || '{}');
      const id = Number(dados.id);
      if (!Number.isInteger(id) || id <= 0) {
        return enviarJSON(res, 400, { ok: false, erro: 'Solicitação inválida.' });
      }
      const resultado = stmts.cancelarSolicitacao.run(id);
      if (Number(resultado.changes) === 0) {
        return enviarJSON(res, 404, { ok: false, erro: 'Solicitação não encontrada ou já atendida.' });
      }
      return enviarJSON(res, 200, { ok: true });
    }

    // --- Backup do banco de dados ---
    if (caminho === '/api/backup' && req.method === 'GET') {
      // Grava o WAL no arquivo principal antes de copiar, senão o backup
      // vem vazio/incompleto (dados ficam no arquivo -wal até o checkpoint)
      try { db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); } catch (e) { /* ignora */ }

      if (!fs.existsSync(ARQUIVO_DB)) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('Banco de dados ainda não criado');
      }
      const conteudo = fs.readFileSync(ARQUIVO_DB);
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': 'attachment; filename="normas.db"',
        'Content-Length': conteudo.length,
      });
      return res.end(conteudo);
    }

    // --- Páginas ---
    if (req.method === 'GET' && (caminho === '/' || caminho === '/index.html')) {
      return servirArquivo(res, 'cliente.html');
    }
    if (req.method === 'GET' && (caminho === '/admin' || caminho === '/admin/')) {
      return servirArquivo(res, 'index.html');
    }

    // --- Arquivos estáticos ---
    servirArquivo(res, caminho.replace(/^\//, ''));
  } catch (erro) {
    enviarJSON(res, 500, { ok: false, erro: 'Erro interno do servidor.' });
  }
});

function servirArquivo(res, nomeArquivo) {
  const seguro = path.normalize(nomeArquivo).replace(/^(\.\.[/\\])+/, '');
  const caminhoCompleto = path.join(DIR_PUBLIC, seguro);

  if (
    !caminhoCompleto.startsWith(DIR_PUBLIC) ||
    !fs.existsSync(caminhoCompleto) ||
    fs.statSync(caminhoCompleto).isDirectory()
  ) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Não encontrado');
  }

  const extensao = path.extname(caminhoCompleto).toLowerCase();
  const tipo = TIPOS[extensao] || 'application/octet-stream';
  const conteudo = fs.readFileSync(caminhoCompleto);

  res.writeHead(200, {
    'Content-Type': tipo,
    'Content-Length': conteudo.length,
    // Evita que o navegador sirva versões antigas de HTML/CSS/JS
    'Cache-Control': 'no-cache',
  });
  res.end(conteudo);
}

servidor.listen(PORTA, '0.0.0.0', () => {
  console.log('='.repeat(52));
  console.log('  Norma do Produto — servidor multiusuário');
  console.log('='.repeat(52));
  console.log(`  Cliente:  http://localhost:${PORTA}/`);
  console.log(`  Admin:    http://localhost:${PORTA}/admin`);
  console.log(`  Banco:    ${ARQUIVO_DB}`);
  console.log('='.repeat(52));
});