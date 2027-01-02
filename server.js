// =========================================================
// Servidor "Norma do Produto" — Cenário B (multiusuário)
// Zero dependências: node:http + node:sqlite (Node >= 22.13)
//
// Rodar:  node server.js
//   Cliente:  http://localhost:3000/        → página "Norma do Produto"
//   Admin:    http://localhost:3000/admin  → ferramenta de verificação
// =========================================================

const http = require('node:http');
const net = require('node:net');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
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
    atualizado_em TEXT DEFAULT (datetime('now', 'localtime')),
    senha TEXT
  );

  CREATE TABLE IF NOT EXISTS configuracoes (
    chave TEXT PRIMARY KEY,
    valor TEXT NOT NULL
  );
  INSERT OR IGNORE INTO configuracoes (chave, valor) VALUES ('cliente_visivel', '1');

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

// Migração defensiva: acrescenta campos opcionais a bancos já existentes.
try { db.exec('ALTER TABLE produtos_sem_norma ADD COLUMN senha TEXT'); } catch (e) { /* já existe */ }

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

// =========================================================
// Módulo de segurança (26/12/2026)
// Autenticação de administrador, sessões, CSRF, rate limiting,
// validação de entradas e auditoria — tudo no servidor.
//
// A senha administrativa vem da variável de ambiente ADMIN_PASSWORD
// (definir no Render e/ou no ambiente local). Ela NUNCA é gravada em
// disco nem vai para o git. Sem a variável definida, as rotas e a página
// administrativa ficam BLOQUEADAS (fail-closed).
// =========================================================

const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const ADMIN_ATIVO = ADMIN_PASSWORD.length > 0;
const SENHA_SALT = ADMIN_ATIVO ? crypto.randomBytes(16) : null;
// Hash da senha apenas em memória (comparação em tempo constante)
const SENHA_HASH = ADMIN_ATIVO ? crypto.scryptSync(ADMIN_PASSWORD, SENHA_SALT, 64) : null;
const SESSAO_HORAS = 12;
const COOKIE_SESSAO = 'norma_sessao';
const COOKIE_SESSAO_CLIENTE = 'norma_cliente_sessao';

db.exec(`
  CREATE TABLE IF NOT EXISTS sessoes (
    token_hash TEXT PRIMARY KEY,
    csrf_token TEXT NOT NULL,
    criado_em TEXT DEFAULT (datetime('now', 'localtime')),
    expira_em TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS auditoria (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    quando TEXT DEFAULT (datetime('now', 'localtime')),
    acao TEXT NOT NULL,
    ip TEXT,
    detalhe TEXT
  );

  CREATE TABLE IF NOT EXISTS rate_limits (
    chave TEXT PRIMARY KEY,
    contador INTEGER NOT NULL,
    expira_em INTEGER NOT NULL
  );
`);

db.exec(`CREATE TABLE IF NOT EXISTS usuarios_cliente (id INTEGER PRIMARY KEY AUTOINCREMENT, registro TEXT NOT NULL UNIQUE COLLATE NOCASE, ativo INTEGER NOT NULL DEFAULT 1 CHECK (ativo IN (0,1)), criado_em TEXT DEFAULT (datetime('now','localtime')), atualizado_em TEXT DEFAULT (datetime('now','localtime'))); CREATE TABLE IF NOT EXISTS sessoes_cliente (token_hash TEXT PRIMARY KEY, usuario_id INTEGER NOT NULL REFERENCES usuarios_cliente(id) ON DELETE CASCADE, csrf_token TEXT NOT NULL, criado_em TEXT DEFAULT (datetime('now','localtime')), expira_em TEXT NOT NULL);`);

// SEG-04: migra uma única vez os tokens CSRF existentes para SHA-256.
// A coluna mantém o nome legado csrf_token, mas passa a guardar somente o hash.
const csrfMigracao = db.prepare("SELECT valor FROM configuracoes WHERE chave = 'csrf_hash_migrado'").get();
if (!csrfMigracao) {
  const hashCSRF = (valor) => crypto.createHash('sha256').update(String(valor)).digest('hex');
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const linha of db.prepare('SELECT token_hash, csrf_token FROM sessoes').all()) {
      db.prepare('UPDATE sessoes SET csrf_token = ? WHERE token_hash = ?').run(hashCSRF(linha.csrf_token), linha.token_hash);
    }
    for (const linha of db.prepare('SELECT token_hash, csrf_token FROM sessoes_cliente').all()) {
      db.prepare('UPDATE sessoes_cliente SET csrf_token = ? WHERE token_hash = ?').run(hashCSRF(linha.csrf_token), linha.token_hash);
    }
    db.prepare("INSERT INTO configuracoes (chave, valor) VALUES ('csrf_hash_migrado', '1')").run();
    db.exec('COMMIT');
  } catch (erro) {
    db.exec('ROLLBACK');
    throw erro;
  }
}

const hashTokenCSRF = (valor) => crypto.createHash('sha256').update(String(valor)).digest('hex');

const stmtsSeguranca = {
  criarSessao: db.prepare(
    `INSERT INTO sessoes (token_hash, csrf_token, expira_em)
     VALUES (?, ?, datetime('now', 'localtime', '+${SESSAO_HORAS} hours'))`
  ),
  buscarSessao: db.prepare(`
    SELECT token_hash, csrf_token FROM sessoes
    WHERE token_hash = ? AND expira_em > datetime('now', 'localtime')
  `),
  renovarSessao: db.prepare(
    `UPDATE sessoes SET expira_em = datetime('now', 'localtime', '+${SESSAO_HORAS} hours') WHERE token_hash = ?`
  ),
  deletarSessao: db.prepare('DELETE FROM sessoes WHERE token_hash = ?'),
  limparExpiradas: db.prepare(`DELETE FROM sessoes WHERE expira_em <= datetime('now', 'localtime')`),
  auditoriaInserir: db.prepare('INSERT INTO auditoria (acao, ip, detalhe) VALUES (?, ?, ?)'),
  auditoriaListar: db.prepare('SELECT * FROM auditoria ORDER BY id DESC LIMIT 200'),
};

const stmts = {
  limparProdutos: db.prepare('DELETE FROM produtos_sem_norma'),
  inserirProduto: db.prepare(
    'INSERT INTO produtos_sem_norma (seqproduto, descricao, carga, fornecedor, senha) VALUES (?, ?, ?, ?, ?)'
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
    SELECT p.seqproduto, p.descricao, p.carga, p.fornecedor, p.senha,
           n.norma, n.altura, n.largura, n.profundidade, n.peso,
           n.data_fabricacao, n.data_validade,
           CASE WHEN n.id IS NOT NULL THEN 1 ELSE 0 END AS norma_salva
    FROM produtos_sem_norma p
    LEFT JOIN normas n ON n.id = (
      SELECT MAX(id) FROM normas WHERE normas.seqproduto = p.seqproduto
    )
    WHERE p.carga = ?
      AND p.id = (SELECT MIN(p2.id) FROM produtos_sem_norma p2 WHERE p2.seqproduto = p.seqproduto)
    ORDER BY p.seqproduto
  `),
  // Todos os produtos sem norma, com a norma mais recente salva (se houver)
  produtosTodos: db.prepare(`
    SELECT p.seqproduto, p.descricao, p.carga, p.fornecedor, p.senha,
           n.norma, n.altura, n.largura, n.profundidade, n.peso,
           n.data_fabricacao, n.data_validade,
           CASE WHEN n.id IS NOT NULL THEN 1 ELSE 0 END AS norma_salva
    FROM produtos_sem_norma p
    LEFT JOIN normas n ON n.id = (
      SELECT MAX(id) FROM normas WHERE normas.seqproduto = p.seqproduto
    )
    WHERE p.id = (SELECT MIN(p2.id) FROM produtos_sem_norma p2 WHERE p2.seqproduto = p.seqproduto)
    ORDER BY p.seqproduto
  `),
};

// ===== Utilitários =====
function enviarJSON(res, status, objeto) {
  const corpo = JSON.stringify(objeto);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(corpo),
    // Respostas de API podem conter dados operacionais ou tokens de sessão.
    // Impede armazenamento em cache pelo navegador e caches intermediários.
    'Cache-Control': 'no-store',
  });
  res.end(corpo);
}

class ErroRequisicao extends Error {
  constructor(status, mensagem) {
    super(mensagem);
    this.status = status;
  }
}

function lerCorpoBuffer(req, limite = 100 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const partes = [];
    let bytes = 0;
    let excedeu = false;
    req.on('data', (pedaco) => {
      bytes += pedaco.length;
      if (bytes > limite) {
        excedeu = true;
        partes.length = 0;
        return;
      }
      if (!excedeu) partes.push(Buffer.from(pedaco));
    });
    req.on('end', () => {
      if (excedeu) return reject(new ErroRequisicao(413, 'Arquivo de backup excede o limite de 100 MiB.'));
      resolve(Buffer.concat(partes));
    });
    req.on('aborted', () => reject(new ErroRequisicao(400, 'Envio do backup interrompido.')));
    req.on('error', reject);
  });
}

function lerCorpo(req, limite = 5 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let corpo = '';
    let bytes = 0;
    let excedeu = false;
    req.on('data', (pedaco) => {
      bytes += Buffer.isBuffer(pedaco) ? pedaco.length : Buffer.byteLength(String(pedaco));
      if (bytes > limite) {
        excedeu = true;
        corpo = '';
        return;
      }
      if (!excedeu) corpo += pedaco;
    });
    req.on('end', () => {
      if (excedeu) return reject(new ErroRequisicao(413, 'Corpo da requisição excede o limite permitido.'));
      resolve(corpo);
    });
    req.on('aborted', () => reject(new ErroRequisicao(400, 'Requisição interrompida.')));
    req.on('error', reject);
  });
}

async function lerJSON(req) {
  const corpo = await lerCorpo(req);
  if (!corpo.trim()) return {};
  try {
    const dados = JSON.parse(corpo);
    if (!dados || typeof dados !== 'object' || Array.isArray(dados)) {
      throw new ErroRequisicao(400, 'O corpo da requisição deve ser um objeto JSON.');
    }
    return dados;
  } catch (erro) {
    if (erro instanceof ErroRequisicao) throw erro;
    throw new ErroRequisicao(400, 'JSON inválido.');
  }
}

const TIPOS = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.ico': 'image/x-icon',
};

// ===== Utilitários de segurança =====

// IP de origem para rate limiting e auditoria.
// Por padrão, confia somente na conexão TCP direta. Em hospedagens atrás
// de proxy, habilite CONFIAR_X_FORWARDED_FOR=1 apenas se o proxy de borda
// sobrescrever/anexar o IP real de forma documentada e o origin não puder
// ser acessado contornando esse proxy. Nesse modo, usa o último IP válido
// da cadeia, evitando aceitar um valor arbitrário inserido à esquerda.
function ipCliente(req) {
  const remoto = String(req.socket.remoteAddress || 'desconhecido');
  if (process.env.CONFIAR_X_FORWARDED_FOR !== '1') return remoto.slice(0, 100);

  const cabecalhos = req.headers['x-forwarded-for'];
  if (typeof cabecalhos !== 'string' || cabecalhos.length > 1000) return remoto.slice(0, 100);
  const ips = cabecalhos.split(',').map((ip) => ip.trim()).filter((ip) => net.isIP(ip));
  if (ips.length === 0) return remoto.slice(0, 100);
  return ips[ips.length - 1].slice(0, 100);
}

function cookiesDaReq(req) {
  const mapa = new Map();
  const cab = req.headers.cookie;
  if (!cab) return mapa;
  cab.split(';').forEach((parte) => {
    const idx = parte.indexOf('=');
    if (idx > 0) mapa.set(parte.slice(0, idx).trim(), parte.slice(idx + 1).trim());
  });
  return mapa;
}

// Comparação em tempo constante (evita vazamento por timing)
function comparacaoSegura(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  if (ba.length === 0 || ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

// Rate limiting persistente no SQLite. O UPSERT é atômico e funciona
// também quando mais de uma requisição chega quase simultaneamente.
const stmtRateLimit = db.prepare(`
  INSERT INTO rate_limits (chave, contador, expira_em)
  VALUES (?, 1, unixepoch() + ?)
  ON CONFLICT(chave) DO UPDATE SET
    contador = CASE
      WHEN rate_limits.expira_em <= unixepoch() THEN 1
      ELSE rate_limits.contador + 1
    END,
    expira_em = CASE
      WHEN rate_limits.expira_em <= unixepoch() THEN excluded.expira_em
      ELSE rate_limits.expira_em
    END
  RETURNING contador
`);
function excedeuLimite(chave, maximo, janelaMs) {
  const janelaSegundos = Math.max(1, Math.ceil(janelaMs / 1000));
  const registro = stmtRateLimit.get(String(chave).slice(0, 200), janelaSegundos);
  return Number(registro.contador) > maximo;
}
function limparRateLimitsExpirados() {
  db.prepare('DELETE FROM rate_limits WHERE expira_em <= unixepoch()').run();
}

// Sanitização/validação de texto vindo do cliente:
// remove caracteres de controle, aparça espaços e limita o tamanho
function texto(valor, maximo = 200) {
  return String(valor == null ? '' : valor)
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maximo);
}

// Validações de domínio para os dados cadastrados pelo cliente.
function numeroPositivoValido(valor) {
  const entrada = String(valor == null ? '' : valor).trim().replace(',', '.');
  if (!/^\d+(?:\.\d+)?$/.test(entrada)) return false;
  const numero = Number(entrada);
  return Number.isFinite(numero) && numero > 0 && numero <= 100000000;
}

function normaValida(valor) {
  return /^\s*\d+(?:[.,]\d+)?\s*[x×]\s*\d+(?:[.,]\d+)?\s*$/.test(String(valor || ''));
}

function dataISOValida(valor, obrigatoria = false) {
  const entrada = String(valor == null ? '' : valor).trim();
  if (!entrada) return !obrigatoria;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(entrada)) return false;
  const [ano, mes, dia] = entrada.split('-').map(Number);
  const data = new Date(Date.UTC(ano, mes - 1, dia));
  return data.getUTCFullYear() === ano && data.getUTCMonth() === mes - 1 && data.getUTCDate() === dia;
}

function auditar(acao, ip, detalhe) {
  try {
    stmtsSeguranca.auditoriaInserir.run(acao, String(ip || '').slice(0, 100), String(detalhe || '').slice(0, 500));
  } catch (e) { /* auditoria não deve bloquear o fluxo */ }
}

function senhaCorreta(senha) {
  const valor = String(senha);
  if (!ADMIN_ATIVO || valor.length === 0 || valor.length > 200) return Promise.resolve(false);

  // A derivação da senha ocorre na thread pool do Node.js, sem bloquear
  // o event loop que atende às demais requisições HTTP.
  return new Promise((resolve, reject) => {
    crypto.scrypt(valor, SENHA_SALT, 64, (erro, hashCalculado) => {
      if (erro) return reject(erro);
      resolve(comparacaoSegura(hashCalculado, SENHA_HASH));
    });
  });
}

// Sessão válida a partir do cookie? (com renovação deslizante de 12 h)
function sessaoDaReq(req, res) {
  const token = cookiesDaReq(req).get(COOKIE_SESSAO);
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  let sessao = null;
  try { sessao = stmtsSeguranca.buscarSessao.get(tokenHash); } catch (e) { return null; }
  if (!sessao) return null;
  try {
    stmtsSeguranca.renovarSessao.run(tokenHash);
    definirCookieSessao(res, req, token, SESSAO_HORAS * 3600);
  } catch (e) { /* mantém a sessão atual sem estender o cookie */ }
  return { tokenHash, csrfTokenHash: sessao.csrf_token };
}

// Porta de entrada das rotas administrativas:
// 503 quando a administração nem está configurada; 401 sem sessão válida
function exigirAdmin(req, res) {
  if (!ADMIN_ATIVO) {
    enviarJSON(res, 503, { ok: false, erro: 'Administração não configurada no servidor (defina ADMIN_PASSWORD).' });
    return null;
  }
  const sessao = sessaoDaReq(req, res);
  if (!sessao) {
    enviarJSON(res, 401, { ok: false, erro: 'Sessão inválida ou expirada. Faça login em /login-admin.' });
    return null;
  }
  return sessao;
}

// Proteção CSRF: escrita administrativa exige o token da sessão no header
function exigirCSRF(req, res, sessao) {
  const token = req.headers['x-csrf-token'];
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token) || !comparacaoSegura(hashTokenCSRF(token), sessao.csrfTokenHash)) {
    enviarJSON(res, 403, { ok: false, erro: 'Token de segurança inválido. Recarregue a página (F5) e tente novamente.' });
    return false;
  }
  return true;
}

function sessaoClienteDaReq(req, res) {
  const token = cookiesDaReq(req).get(COOKIE_SESSAO_CLIENTE);
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const hash = crypto.createHash('sha256').update(token).digest('hex');
  const row = db.prepare("SELECT s.token_hash,s.csrf_token,u.id,u.registro FROM sessoes_cliente s JOIN usuarios_cliente u ON u.id=s.usuario_id WHERE s.token_hash=? AND s.expira_em>datetime('now','localtime') AND u.ativo=1").get(hash);
  if (!row) return null;
  try {
    db.prepare("UPDATE sessoes_cliente SET expira_em=datetime('now','localtime','+12 hours') WHERE token_hash=?").run(hash);
    definirCookieCliente(res, req, token, 43200);
  } catch (e) { /* mantém a sessão atual sem estender o cookie */ }
  return {tokenHash:hash,csrfTokenHash:row.csrf_token,usuarioId:Number(row.id),registro:row.registro};
}
// Exige uma sessão ativa de cliente antes de permitir operações do cliente.
function exigirCliente(req, res) {
  const cliente = sessaoClienteDaReq(req, res);
  if (!cliente) {
    enviarJSON(res, 401, { ok: false, erro: 'Sessão inválida ou expirada. Identifique-se novamente.' });
    return null;
  }
  return cliente;
}

// Atributo Secure depende somente de configuração explícita do ambiente.
// Não confiar em X-Forwarded-Proto enviado pelo próprio cliente.
const COOKIES_SECURE = process.env.FORCAR_HTTPS === '1';

function definirCookieCliente(res, req, token, maxAge) {
  const parts = [COOKIE_SESSAO_CLIENTE + '=' + token, 'Path=/', 'HttpOnly', 'SameSite=Strict', 'Max-Age=' + maxAge];
  if (COOKIES_SECURE) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function definirCookieSessao(res, req, token, maxAge) {
  const seguro = COOKIES_SECURE;
  const partes = [
    `${COOKIE_SESSAO}=${token}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    `Max-Age=${maxAge}`,
  ];
  if (seguro) partes.push('Secure');
  res.setHeader('Set-Cookie', partes.join('; '));
}

// Interpreta somente request-target no formato origin-form ("/caminho?consulta").
// A origem fixa evita que o cabeçalho Host controle a URL usada pelo servidor.
function obterURLRequisicao(req) {
  const alvo = req.url;
  if (typeof alvo !== 'string' || !alvo.startsWith('/') || alvo.startsWith('//') || alvo.includes(String.fromCharCode(92))) {
    return null;
  }
  try {
    const url = new URL(alvo, 'http://localhost');
    if (url.origin !== 'http://localhost') return null;
    return url;
  } catch (erro) {
    return null;
  }
}

// ===== Servidor =====
const servidor = http.createServer(async (req, res) => {
  // Cabeçalhos defensivos aplicados a respostas de API e arquivos estáticos.
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'"
  );
  if (COOKIES_SECURE) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  }

  const urlRequisicao = obterURLRequisicao(req);
  if (!urlRequisicao) {
    return enviarJSON(res, 400, { ok: false, erro: 'Endereço da requisição inválido.' });
  }
  const caminho = urlRequisicao.pathname;

  try {
    // Rate limiting global para escritas na API (120/min por IP)
    if (req.method === 'POST' && caminho.startsWith('/api/')) {
      if (excedeuLimite(`escrita:${ipCliente(req)}`, 120, 60 * 1000)) {
        return enviarJSON(res, 429, { ok: false, erro: 'Muitas requisições. Aguarde um momento.' });
      }
    }

    if (caminho === '/api/cliente/auth/login' && req.method === 'POST') {
      const ip=ipCliente(req); if(excedeuLimite('cliente-login:'+ip,15,900000)) return enviarJSON(res,429,{ok:false,erro:'Muitas tentativas. Aguarde 15 minutos.'});
      const dados=await lerJSON(req);
      if(typeof dados.registro!=='string') return enviarJSON(res,400,{ok:false,erro:'Informe um número de registro válido.'});
      const registro=texto(dados.registro,40);
      if(!/^[a-zA-Z0-9._/-]{2,40}$/.test(registro)) return enviarJSON(res,400,{ok:false,erro:'Informe um número de registro válido.'});
      const usuario=db.prepare('SELECT id,registro FROM usuarios_cliente WHERE registro=? COLLATE NOCASE AND ativo=1').get(registro);
      if(!usuario){auditar('acesso_cliente_negado',ip,'registro '+registro);return enviarJSON(res,401,{ok:false,erro:'Registro não cadastrado ou bloqueado. Procure o administrador.'});}
      const token=crypto.randomBytes(32).toString('hex'), csrf=crypto.randomBytes(32).toString('hex'), hash=crypto.createHash('sha256').update(token).digest('hex');
      db.prepare("INSERT INTO sessoes_cliente(token_hash,usuario_id,csrf_token,expira_em) VALUES(?,?,?,datetime('now','localtime','+12 hours'))").run(hash,usuario.id,hashTokenCSRF(csrf));
      definirCookieCliente(res,req,token,43200); auditar('acesso_cliente_ok',ip,'registro '+registro); return enviarJSON(res,200,{ok:true});
    }
    if(caminho==='/api/cliente/auth/status'&&req.method==='GET'){const x=sessaoClienteDaReq(req, res);if(!x)return enviarJSON(res,200,{ok:true,autenticado:false,registro:null,csrfToken:null});const csrf=crypto.randomBytes(32).toString('hex');db.prepare('UPDATE sessoes_cliente SET csrf_token=? WHERE token_hash=?').run(hashTokenCSRF(csrf),x.tokenHash);return enviarJSON(res,200,{ok:true,autenticado:true,registro:x.registro,csrfToken:csrf});}
    if(caminho==='/api/cliente/auth/logout'&&req.method==='POST'){const x=sessaoClienteDaReq(req, res);if(!x)return enviarJSON(res,401,{ok:false,erro:'Sessão inválida.'});if(!exigirCSRF(req,res,x))return;db.prepare('DELETE FROM sessoes_cliente WHERE token_hash=?').run(x.tokenHash);definirCookieCliente(res,req,'',0);return enviarJSON(res,200,{ok:true});}
    if(caminho==='/api/admin/usuarios-cliente'&&req.method==='GET'){const a=exigirAdmin(req,res);if(!a)return;return enviarJSON(res,200,{ok:true,usuarios:db.prepare('SELECT id,registro,ativo,criado_em FROM usuarios_cliente ORDER BY registro COLLATE NOCASE').all()});}
    if(caminho==='/api/admin/usuarios-cliente'&&req.method==='POST'){const a=exigirAdmin(req,res);if(!a)return;if(!exigirCSRF(req,res,a))return;const d=await lerJSON(req);if(typeof d.registro!=='string')return enviarJSON(res,400,{ok:false,erro:'Registro inválido (informe um texto de 2 a 40 caracteres).'});const registro=texto(d.registro,40);if(!/^[a-zA-Z0-9._/-]{2,40}$/.test(registro))return enviarJSON(res,400,{ok:false,erro:'Registro inválido (2 a 40 caracteres).'});try{const x=db.prepare('INSERT INTO usuarios_cliente(registro) VALUES(?)').run(registro);auditar('usuario_cliente_cadastrado',ipCliente(req),'registro '+registro);return enviarJSON(res,201,{ok:true,id:Number(x.lastInsertRowid)});}catch(e){if(String(e.message).includes('UNIQUE'))return enviarJSON(res,409,{ok:false,erro:'Esse registro já está cadastrado.'});throw e;}}
    const ru=caminho.match(/^\/api\/admin\/usuarios-cliente\/(\d+)\/(status|excluir)$/);
    if(ru&&req.method==='POST'){const a=exigirAdmin(req,res);if(!a)return;if(!exigirCSRF(req,res,a))return;const id=Number(ru[1]);if(!Number.isSafeInteger(id)||id<=0)return enviarJSON(res,400,{ok:false,erro:'Identificador de usuário inválido.'});if(ru[2]==='status'){const d=await lerJSON(req);if(typeof d.ativo!=='boolean')return enviarJSON(res,400,{ok:false,erro:'Estado inválido.'});const x=db.prepare("UPDATE usuarios_cliente SET ativo=?,atualizado_em=datetime('now','localtime') WHERE id=?").run(d.ativo?1:0,id);if(!Number(x.changes))return enviarJSON(res,404,{ok:false,erro:'Usuário não encontrado.'});if(!d.ativo)db.prepare('DELETE FROM sessoes_cliente WHERE usuario_id=?').run(id);auditar('usuario_cliente_status',ipCliente(req),'id '+id);return enviarJSON(res,200,{ok:true});}db.prepare('DELETE FROM sessoes_cliente WHERE usuario_id=?').run(id);const x=db.prepare('DELETE FROM usuarios_cliente WHERE id=?').run(id);if(!Number(x.changes))return enviarJSON(res,404,{ok:false,erro:'Usuário não encontrado.'});auditar('usuario_cliente_excluido',ipCliente(req),'id '+id);return enviarJSON(res,200,{ok:true});}
    // ===== Autenticação do administrador =====

    // Login: valida a senha e cria a sessão (cookie HttpOnly)
    if (caminho === '/api/auth/login' && req.method === 'POST') {
      const ip = ipCliente(req);
      // Proteção específica contra força bruta: 10 tentativas / 15 min por IP
      if (excedeuLimite(`login:${ip}`, 10, 15 * 60 * 1000)) {
        auditar('login_bloqueado', ip, 'Excesso de tentativas');
        return enviarJSON(res, 429, { ok: false, erro: 'Muitas tentativas de login. Aguarde 15 minutos.' });
      }
      if (!ADMIN_ATIVO) {
        return enviarJSON(res, 503, { ok: false, erro: 'Administração não configurada no servidor (defina a variável de ambiente ADMIN_PASSWORD).' });
      }
      const dados = await lerJSON(req);
      if (typeof dados.senha !== 'string') {
        auditar('login_falha', ip, 'Formato de senha inválido');
        return enviarJSON(res, 401, { ok: false, erro: 'Senha incorreta.' });
      }
      const senha = dados.senha;
      if (senha.length === 0 || senha.length > 200 || !(await senhaCorreta(senha))) {
        auditar('login_falha', ip, 'Senha incorreta');
        return enviarJSON(res, 401, { ok: false, erro: 'Senha incorreta.' });
      }
      const token = crypto.randomBytes(32).toString('hex');
      const csrfToken = crypto.randomBytes(32).toString('hex');
      const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
      stmtsSeguranca.criarSessao.run(tokenHash, hashTokenCSRF(csrfToken));
      auditar('login_ok', ip, '');
      definirCookieSessao(res, req, token, SESSAO_HORAS * 3600);
      return enviarJSON(res, 200, { ok: true, csrfToken });
    }

    // Logout: encerra a sessão atual (exige CSRF para impedir logout forçado)
    if (caminho === '/api/auth/logout' && req.method === 'POST') {
      const sessao = exigirAdmin(req, res);
      if (!sessao) return;
      if (!exigirCSRF(req, res, sessao)) return;
      try { stmtsSeguranca.deletarSessao.run(sessao.tokenHash); } catch (e) { /* ignora */ }
      auditar('logout', ipCliente(req), '');
      definirCookieSessao(res, req, '', 0);
      return enviarJSON(res, 200, { ok: true });
    }

    // Status da autenticação (público: informa se a administração está configurada;
    // entrega o token CSRF apenas para quem já tem sessão válida)
    if (caminho === '/api/auth/status' && req.method === 'GET') {
      const sessao = ADMIN_ATIVO ? sessaoDaReq(req, res) : null;
      if (!sessao) return enviarJSON(res, 200, { ok: true, configurado: ADMIN_ATIVO, autenticado: false, csrfToken: null });
      const csrfToken = crypto.randomBytes(32).toString('hex');
      db.prepare('UPDATE sessoes SET csrf_token = ? WHERE token_hash = ?').run(hashTokenCSRF(csrfToken), sessao.tokenHash);
      return enviarJSON(res, 200, { ok: true, configurado: ADMIN_ATIVO, autenticado: true, csrfToken });
    }

    // Auditoria (somente admin autenticado)
    if (caminho === '/api/auditoria' && req.method === 'GET') {
      const sessao = exigirAdmin(req, res);
      if (!sessao) return;
      return enviarJSON(res, 200, { ok: true, registros: stmtsSeguranca.auditoriaListar.all() });
    }
    // --- API: sincronizar resultado da verificação (vindo do /admin) ---
    // PROTEGIDO: exige sessão de administrador + token CSRF
    if (caminho === '/api/verificacao' && req.method === 'POST') {
      const sessaoAdmin = exigirAdmin(req, res);
      if (!sessaoAdmin) return;
      if (!exigirCSRF(req, res, sessaoAdmin)) return;

      const dados = await lerJSON(req);
      if (!Array.isArray(dados.produtos)) {
        return enviarJSON(res, 400, { ok: false, erro: 'Lista de produtos inválida.' });
      }
      if (dados.produtos.length > MAX_REGISTROS) {
        return enviarJSON(res, 413, { ok: false, erro: `A lista excede o limite de ${MAX_REGISTROS} produtos por sincronização.` });
      }

      // Valida toda a lista antes de apagar os dados atuais. Assim, um item
      // malformado não provoca uma sincronização parcial nem limpa a tabela.
      const produtos = [];
      for (let indice = 0; indice < dados.produtos.length; indice += 1) {
        const produto = dados.produtos[indice];
        if (!produto || typeof produto !== 'object' || Array.isArray(produto)) {
          return enviarJSON(res, 400, { ok: false, erro: `Produto inválido na posição ${indice + 1}.` });
        }
        if (produto.seqproduto == null || !['string', 'number'].includes(typeof produto.seqproduto)) {
          return enviarJSON(res, 400, { ok: false, erro: `Código do produto inválido na posição ${indice + 1}.` });
        }
        const seq = texto(produto.seqproduto, 100);
        if (!seq) {
          return enviarJSON(res, 400, { ok: false, erro: `Código do produto vazio na posição ${indice + 1}.` });
        }
        const camposComplementares = ['descricao', 'carga', 'fornecedor', 'senha'];
        if (camposComplementares.some((campo) =>
          produto[campo] != null && !['string', 'number'].includes(typeof produto[campo])
        )) {
          return enviarJSON(res, 400, { ok: false, erro: `Campo complementar inválido no produto da posição ${indice + 1}.` });
        }
        produtos.push({
          seq,
          descricao: texto(produto.descricao, 500),
          carga: texto(produto.carga, 100),
          fornecedor: texto(produto.fornecedor, 500),
          senha: texto(produto.senha, 100),
        });
      }

      db.exec('BEGIN');
      try {
        stmts.limparProdutos.run();
        const codigosInseridos = new Set();
        for (const produto of produtos) {
          if (codigosInseridos.has(produto.seq)) continue;
          codigosInseridos.add(produto.seq);
          stmts.inserirProduto.run(
            produto.seq,
            produto.descricao,
            produto.carga,
            produto.fornecedor,
            produto.senha
          );
        }
        db.exec('COMMIT');
      } catch (erro) {
        db.exec('ROLLBACK');
        throw erro;
      }

      auditar('sincronizacao', ipCliente(req), `${produtos.length} registro(s)`);
      return enviarJSON(res, 200, { ok: true, recebidos: produtos.length });
    }

    // --- API: envio incremental de produtos selecionados para a página do cliente ---
    // Não substitui a lista já enviada; preserva produtos e normas existentes.
    if (caminho === '/api/produtos/enviar' && req.method === 'POST') {
      const sessaoAdmin = exigirAdmin(req, res);
      if (!sessaoAdmin) return;
      if (!exigirCSRF(req, res, sessaoAdmin)) return;

      const dados = await lerJSON(req);
      if (!Array.isArray(dados.produtos)) {
        return enviarJSON(res, 400, { ok: false, erro: 'Lista de produtos inválida.' });
      }
      if (dados.produtos.length > MAX_REGISTROS) {
        return enviarJSON(res, 413, { ok: false, erro: `A lista excede o limite de ${MAX_REGISTROS} produtos por envio.` });
      }

      // Valida e normaliza a lista inteira antes de iniciar a gravação.
      const produtos = [];
      for (let indice = 0; indice < dados.produtos.length; indice += 1) {
        const produto = dados.produtos[indice];
        if (!produto || typeof produto !== 'object' || Array.isArray(produto)) {
          return enviarJSON(res, 400, { ok: false, erro: `Produto inválido na posição ${indice + 1}.` });
        }
        if (produto.seqproduto == null || !['string', 'number'].includes(typeof produto.seqproduto)) {
          return enviarJSON(res, 400, { ok: false, erro: `Código do produto inválido na posição ${indice + 1}.` });
        }
        const seq = texto(produto.seqproduto, 100);
        if (!seq) {
          return enviarJSON(res, 400, { ok: false, erro: `Código do produto vazio na posição ${indice + 1}.` });
        }
        const camposComplementares = ['descricao', 'carga', 'fornecedor', 'senha'];
        if (camposComplementares.some((campo) =>
          produto[campo] != null && !['string', 'number'].includes(typeof produto[campo])
        )) {
          return enviarJSON(res, 400, { ok: false, erro: `Campo complementar inválido no produto da posição ${indice + 1}.` });
        }
        produtos.push({
          seq,
          descricao: texto(produto.descricao, 500),
          carga: texto(produto.carga, 100),
          fornecedor: texto(produto.fornecedor, 500),
          senha: texto(produto.senha, 100),
        });
      }

      let recebidos = 0;
      db.exec('BEGIN');
      try {
        for (const produto of produtos) {
          // COD PRODUTO é a identidade única, independentemente de SENHA,
          // carga ou fornecedor. A primeira ocorrência mantém seus metadados.
          const existente = db.prepare(
            'SELECT id FROM produtos_sem_norma WHERE seqproduto = ? LIMIT 1'
          ).get(produto.seq);
          if (!existente) {
            stmts.inserirProduto.run(
              produto.seq, produto.descricao, produto.carga,
              produto.fornecedor, produto.senha
            );
            recebidos += 1;
          }
        }
        db.exec('COMMIT');
      } catch (erro) {
        db.exec('ROLLBACK');
        throw erro;
      }
      auditar('produtos_enviados_cliente', ipCliente(req), `${recebidos} novo(s) de ${produtos.length} selecionado(s)`);
      return enviarJSON(res, 200, { ok: true, recebidos, selecionados: produtos.length });
    }

    // --- API: cargas (para a caixa de seleção do cliente) ---
    if (caminho === '/api/cargas' && req.method === 'GET') {
      if(!sessaoClienteDaReq(req, res)&&!sessaoDaReq(req, res))return enviarJSON(res,401,{ok:false,erro:'Identificação necessária.'});
      const linhas = stmts.cargas.all();
      return enviarJSON(res, 200, { ok: true, cargas: linhas.map((l) => l.carga) });
    }

    // --- API: fornecedores (para a futura segunda caixa) ---
    if (caminho === '/api/fornecedores' && req.method === 'GET') {
      if(!sessaoClienteDaReq(req, res)&&!sessaoDaReq(req, res))return enviarJSON(res,401,{ok:false,erro:'Identificação necessária.'});
      const linhas = stmts.fornecedores.all();
      return enviarJSON(res, 200, { ok: true, fornecedores: linhas.map((l) => l.fornecedor) });
    }

    // --- API: produtos sem norma de uma carga (tabela da página do cliente) ---
    if (caminho === '/api/produtos' && req.method === 'GET') {
      if(!sessaoClienteDaReq(req, res)&&!sessaoDaReq(req, res))return enviarJSON(res,401,{ok:false,erro:'Identificação necessária.'});
      const carga = (urlRequisicao.searchParams.get('carga') || '').trim();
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
            norma_salva: 0,
          });
        }
      }
      const visibilidade = db.prepare("SELECT valor FROM configuracoes WHERE chave = 'cliente_visivel'").get();
      return enviarJSON(res, 200, { ok: true, produtos: linhas, cliente_visivel: !visibilidade || visibilidade.valor === '1' });
    }

    // --- Administração: controlar visibilidade da tabela pública ---
    if (caminho === '/api/admin/cliente/visibilidade' && req.method === 'POST') {
      const sessaoAdmin = exigirAdmin(req, res);
      if (!sessaoAdmin) return;
      if (!exigirCSRF(req, res, sessaoAdmin)) return;
      const dados = await lerJSON(req);
      if (typeof dados.visivel !== 'boolean') return enviarJSON(res, 400, { ok: false, erro: 'Estado de visibilidade inválido.' });
      db.prepare("UPDATE configuracoes SET valor = ? WHERE chave = 'cliente_visivel'").run(dados.visivel ? '1' : '0');
      auditar('visibilidade_cliente_alterada', ipCliente(req), dados.visivel ? 'visível' : 'oculta');
      return enviarJSON(res, 200, { ok: true, visivel: dados.visivel });
    }

    // --- Administração: limpeza definitiva dos dados operacionais ---
    if (caminho === '/api/admin/limpar-historico' && req.method === 'POST') {
      const sessaoAdmin = exigirAdmin(req, res);
      if (!sessaoAdmin) return;
      if (!exigirCSRF(req, res, sessaoAdmin)) return;
      const dados = await lerJSON(req);
      if (typeof dados.senha !== 'string' || dados.senha.length === 0 || dados.senha.length > 200) {
        return enviarJSON(res, 403, { ok: false, erro: 'Senha administrativa incorreta.' });
      }
      if (!(await senhaCorreta(dados.senha))) {
        return enviarJSON(res, 403, { ok: false, erro: 'Senha administrativa incorreta.' });
      }
      db.exec('BEGIN IMMEDIATE');
      try {
        const removidos = {
          produtos: Number(db.prepare('SELECT COUNT(*) AS total FROM produtos_sem_norma').get().total),
          normas: Number(db.prepare('SELECT COUNT(*) AS total FROM normas').get().total),
          solicitacoes: Number(db.prepare('SELECT COUNT(*) AS total FROM solicitacoes_norma').get().total),
        };
        db.exec('DELETE FROM produtos_sem_norma; DELETE FROM normas; DELETE FROM solicitacoes_norma;');
        stmtsSeguranca.auditoriaInserir.run('historico_operacional_limpo', ipCliente(req), JSON.stringify(removidos));
        db.exec('COMMIT');
        return enviarJSON(res, 200, { ok: true, removidos });
      } catch (erro) {
        db.exec('ROLLBACK');
        throw erro;
      }
    }

    // Relatório completo: uma linha por produto com a norma mais recente.
    if (caminho === '/api/normas/relatorio' && req.method === 'GET') {
      const a=exigirAdmin(req,res);if(!a)return;
      const dados = db.prepare(`
        SELECT n.seqproduto, COALESCE(p.descricao, n.descricao, '') AS descricao,
               COALESCE(p.senha, '') AS senha, n.norma, n.altura, n.largura,
               n.profundidade, n.peso, n.data_fabricacao, n.data_validade
        FROM normas n
        LEFT JOIN produtos_sem_norma p ON p.id = (
          SELECT MIN(p2.id) FROM produtos_sem_norma p2 WHERE p2.seqproduto = n.seqproduto
        )
        WHERE n.id = (SELECT MAX(n2.id) FROM normas n2 WHERE n2.seqproduto = n.seqproduto)
        ORDER BY n.seqproduto
      `).all();
      return enviarJSON(res, 200, { ok: true, dados });
    }

    // --- API: salvar norma informada no admin ---
    if (caminho === '/api/normas' && req.method === 'POST') {
      const cliente=exigirCliente(req,res);if(!cliente||!exigirCSRF(req,res,cliente))return;
      const dados = await lerJSON(req);
      if (dados.seqproduto == null || !['string', 'number'].includes(typeof dados.seqproduto)) {
        return enviarJSON(res, 400, { ok: false, erro: 'Código do produto inválido.' });
      }
      const seq = texto(dados.seqproduto, 100);
      if (!seq) return enviarJSON(res, 400, { ok: false, erro: 'Informe o código do produto.' });

      // SEG-06: qualquer cliente autenticado pode cadastrar normas, mas
      // somente para produtos que estejam efetivamente disponíveis na tabela
      // do cliente (produto enviado sem norma ou solicitação pendente).
      const visibilidade = db.prepare(
        "SELECT valor FROM configuracoes WHERE chave = 'cliente_visivel'"
      ).get();
      if (visibilidade && visibilidade.valor !== '1') {
        return enviarJSON(res, 403, { ok: false, erro: 'A tabela de produtos está temporariamente indisponível.' });
      }

      const produtoDisponivel = db.prepare(`
        SELECT 1
        WHERE EXISTS (
          SELECT 1
          FROM produtos_sem_norma p
          WHERE p.seqproduto = ?
            AND p.id = (
              SELECT MIN(p2.id)
              FROM produtos_sem_norma p2
              WHERE p2.seqproduto = p.seqproduto
            )
            AND NOT EXISTS (
              SELECT 1 FROM normas n
              WHERE n.seqproduto = p.seqproduto
            )
        )
        OR (
          NOT EXISTS (
            SELECT 1 FROM produtos_sem_norma p3
            WHERE p3.seqproduto = ?
          )
          AND EXISTS (
            SELECT 1 FROM solicitacoes_norma s
            WHERE s.seqproduto = ? AND s.status = 'pendente'
          )
        )
      `).get(seq, seq, seq);

      if (!produtoDisponivel) {
        return enviarJSON(res, 404, { ok: false, erro: 'Produto não encontrado ou não está disponível na tabela do cliente.' });
      }

      const camposNumericos = ['altura', 'largura', 'profundidade', 'peso'];
      const camposTexto = ['norma', 'dataFabricacao', 'dataValidade', 'descricao'];
      if (camposNumericos.some((campo) =>
        dados[campo] != null && !['string', 'number'].includes(typeof dados[campo])
      ) || camposTexto.some((campo) =>
        dados[campo] != null && typeof dados[campo] !== 'string'
      )) {
        return enviarJSON(res, 400, { ok: false, erro: 'Um ou mais campos da norma possuem tipo inválido.' });
      }

      const norma = texto(dados.norma, 30);
      const altura = texto(dados.altura, 20);
      const largura = texto(dados.largura, 20);
      const profundidade = texto(dados.profundidade, 20);
      const peso = texto(dados.peso, 20);
      const dataFabricacao = texto(dados.dataFabricacao, 10);
      const dataValidade = texto(dados.dataValidade, 10);

      if (!normaValida(norma)) {
        return enviarJSON(res, 400, { ok: false, erro: 'Norma inválida. Use o formato número x número, por exemplo: 10 x 11.' });
      }
      if (![altura, largura, profundidade, peso].every(numeroPositivoValido)) {
        return enviarJSON(res, 400, { ok: false, erro: 'Altura, largura, profundidade e peso devem ser números maiores que zero.' });
      }
      if (!dataISOValida(dataFabricacao) || !dataISOValida(dataValidade, true)) {
        return enviarJSON(res, 400, { ok: false, erro: 'Informe datas válidas. A data de validade é obrigatória.' });
      }
      const agora = new Date();
      const hojeISO = [
        agora.getFullYear(),
        String(agora.getMonth() + 1).padStart(2, '0'),
        String(agora.getDate()).padStart(2, '0')
      ].join('-');
      if (dataFabricacao && dataFabricacao > hojeISO) {
        return enviarJSON(res, 400, { ok: false, erro: 'A data de fabricação não pode ser posterior à data atual.' });
      }
      if (dataFabricacao && dataFabricacao > dataValidade) {
        return enviarJSON(res, 400, { ok: false, erro: 'A data de fabricação não pode ser posterior à data de validade.' });
      }

      const resultado = stmts.inserirNorma.run(
        seq,
        texto(dados.descricao, 500),
        norma.replace(/[×]/g, 'x').replace(/\s*x\s*/i, ' x '),
        altura,
        largura,
        profundidade,
        peso,
        dataFabricacao,
        dataValidade
      );
      // Módulo solicitações: norma salva => solicitações pendentes do produto viram "atendida"
      try { stmts.resolverSolicitacoes.run(seq); } catch (e) { /* não bloqueia o fluxo */ }

      return enviarJSON(res, 200, { ok: true, id: Number(resultado.lastInsertRowid) });
    }

    // --- API: listar normas salvas ---
    if (caminho === '/api/normas' && req.method === 'GET') {
      const a=exigirAdmin(req,res);if(!a)return;
      return enviarJSON(res, 200, { ok: true, dados: stmts.listarNormas.all() });
    }

    // ===== Módulo: Solicitações de alteração de norma (admin) =====

    // Criar solicitação (o admin pode solicitar a qualquer hora)
    // Carga aceita (novo formato): {seqproduto, descricao, norma, altura, largura,
    // profundidade, peso, dataFabricacao, dataValidade} — dados da linha do Cad_log.txt
    if (caminho === '/api/solicitacoes' && req.method === 'POST') {
      // PROTEGIDO: exige sessão de administrador + token CSRF
      const sessaoAdmin = exigirAdmin(req, res);
      if (!sessaoAdmin) return;
      if (!exigirCSRF(req, res, sessaoAdmin)) return;

      const dados = await lerJSON(req);
      if (dados.seqproduto == null || !['string', 'number'].includes(typeof dados.seqproduto)) {
        return enviarJSON(res, 400, { ok: false, erro: 'Código do produto inválido.' });
      }
      const seq = texto(dados.seqproduto, 100);
      if (!seq) return enviarJSON(res, 400, { ok: false, erro: 'Informe o código do produto.' });

      // Os dados da solicitação podem vir do cadastro logístico e são opcionais.
      // Quando preenchidos, porém, precisam respeitar os mesmos formatos básicos
      // aceitos no cadastro de normas, evitando gravar dados inconsistentes.
      const norma = texto(dados.norma, 200);
      const altura = texto(dados.altura, 100);
      const largura = texto(dados.largura, 100);
      const profundidade = texto(dados.profundidade, 100);
      const peso = texto(dados.peso, 100);
      const dataFabricacao = texto(dados.dataFabricacao, 50);
      const dataValidade = texto(dados.dataValidade, 50);

      if (norma && !normaValida(norma)) {
        return enviarJSON(res, 400, { ok: false, erro: 'Norma inválida. Use o formato número x número, por exemplo: 10 x 11.' });
      }
      const medidas = [altura, largura, profundidade, peso];
      if (medidas.some((valor) => valor && !numeroPositivoValido(valor))) {
        return enviarJSON(res, 400, { ok: false, erro: 'Altura, largura, profundidade e peso, quando informados, devem ser números maiores que zero.' });
      }
      if (!dataISOValida(dataFabricacao) || !dataISOValida(dataValidade)) {
        return enviarJSON(res, 400, { ok: false, erro: 'As datas informadas devem ser válidas e estar no formato AAAA-MM-DD.' });
      }
      if (dataFabricacao && dataValidade && dataFabricacao > dataValidade) {
        return enviarJSON(res, 400, { ok: false, erro: 'A data de fabricação não pode ser posterior à data de validade.' });
      }
      if (dataFabricacao) {
        const agora = new Date();
        const hojeISO = [
          agora.getFullYear(),
          String(agora.getMonth() + 1).padStart(2, '0'),
          String(agora.getDate()).padStart(2, '0')
        ].join('-');
        if (dataFabricacao > hojeISO) {
          return enviarJSON(res, 400, { ok: false, erro: 'A data de fabricação não pode ser posterior à data atual.' });
        }
      }

      const resultado = stmts.criarSolicitacao.run(
        seq,
        texto(dados.descricao, 500),
        norma,
        altura,
        largura,
        profundidade,
        peso,
        dataFabricacao,
        dataValidade
      );
      auditar('solicitacao_criada', ipCliente(req), `produto ${seq}`);
      return enviarJSON(res, 200, { ok: true, id: Number(resultado.lastInsertRowid) });
    }

    // Listar solicitações (mais recentes primeiro) — PROTEGIDO (admin)
    if (caminho === '/api/solicitacoes' && req.method === 'GET') {
      const sessaoAdmin = exigirAdmin(req, res);
      if (!sessaoAdmin) return;
      const linhas = stmts.listarSolicitacoes.all();
      return enviarJSON(res, 200, { ok: true, solicitacoes: linhas });
    }

    // Cancelar solicitação pendente (não cancela as já atendidas) — PROTEGIDO (admin + CSRF)
    if (caminho === '/api/solicitacoes/cancelar' && req.method === 'POST') {
      const sessaoAdmin = exigirAdmin(req, res);
      if (!sessaoAdmin) return;
      if (!exigirCSRF(req, res, sessaoAdmin)) return;

      const dados = await lerJSON(req);
      if (typeof dados.id !== 'number' || !Number.isSafeInteger(dados.id) || dados.id <= 0) {
        return enviarJSON(res, 400, { ok: false, erro: 'Solicitação inválida.' });
      }
      const id = dados.id;
      const resultado = stmts.cancelarSolicitacao.run(id);
      if (Number(resultado.changes) === 0) {
        return enviarJSON(res, 404, { ok: false, erro: 'Solicitação não encontrada ou já atendida.' });
      }
      auditar('solicitacao_cancelada', ipCliente(req), `id ${id}`);
      return enviarJSON(res, 200, { ok: true });
    }

    // --- Backup do banco de dados — PROTEGIDO (exige sessão de admin) ---
    if (caminho === '/api/backup' && req.method === 'GET') {
      const sessaoAdmin = exigirAdmin(req, res);
      if (!sessaoAdmin) return;
      // O backup só pode ser enviado depois que todo o WAL for
      // incorporado ao arquivo principal. Não ignorar falhas ou checkpoints ocupados.
      try {
        const checkpoint = db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get();
        const ocupado = Number(checkpoint?.busy);
        const quadrosWAL = Number(checkpoint?.log);
        const quadrosCopiados = Number(checkpoint?.checkpointed);

        if (
          ocupado !== 0 ||
          !Number.isSafeInteger(quadrosWAL) ||
          !Number.isSafeInteger(quadrosCopiados) ||
          quadrosWAL < 0 ||
          quadrosCopiados < quadrosWAL
        ) {
          auditar('backup_falha', ipCliente(req), 'checkpoint WAL incompleto ou ocupado');
          res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
          return res.end('Backup temporariamente indisponível. Tente novamente.');
        }
      } catch (e) {
        auditar('backup_falha', ipCliente(req), 'erro no checkpoint WAL');
        res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
        return res.end('Não foi possível preparar o backup. Tente novamente.');
      }

      auditar('backup', ipCliente(req), '');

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

    // Restauração protegida: aceita somente banco SQLite íntegro e compatível.
    if (caminho === '/api/backup/restaurar' && req.method === 'POST') {
      const sessaoAdmin = exigirAdmin(req, res);
      if (!sessaoAdmin) return;
      if (!exigirCSRF(req, res, sessaoAdmin)) return;

      const tipo = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
      if (tipo !== 'application/octet-stream') {
        return enviarJSON(res, 415, { ok: false, erro: 'Envie um arquivo de backup SQLite válido.' });
      }

      let arquivoTemporario = '';
      let anexado = false;
      try {
        const conteudo = await lerCorpoBuffer(req);
        if (conteudo.length < 100 || conteudo.subarray(0, 16).toString('ascii') !== 'SQLite format 3\0') {
          return enviarJSON(res, 400, { ok: false, erro: 'O arquivo selecionado não é um banco SQLite válido.' });
        }

        arquivoTemporario = path.join(path.dirname(ARQUIVO_DB), '.restauracao-' + crypto.randomBytes(16).toString('hex') + '.db');
        fs.writeFileSync(arquivoTemporario, conteudo, { flag: 'wx', mode: 0o600 });

        const bancoBackup = new DatabaseSync(arquivoTemporario);
        try {
          const integridade = bancoBackup.prepare('PRAGMA integrity_check').get();
          if (!integridade || integridade.integrity_check !== 'ok') {
            return enviarJSON(res, 400, { ok: false, erro: 'O backup está corrompido e não pode ser restaurado.' });
          }

          const tabelasObrigatorias = ['configuracoes', 'produtos_sem_norma', 'normas', 'solicitacoes_norma', 'usuarios_cliente'];
          const existentes = bancoBackup.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((linha) => linha.name);
          if (tabelasObrigatorias.some((nome) => !existentes.includes(nome))) {
            return enviarJSON(res, 400, { ok: false, erro: 'O backup não pertence a uma versão compatível do sistema.' });
          }
        } finally {
          bancoBackup.close();
        }

        // O checkpoint garante que o banco atual não dependa de um WAL externo.
        const checkpoint = db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get();
        if (Number(checkpoint?.busy) !== 0 || Number(checkpoint?.checkpointed) < Number(checkpoint?.log)) {
          return enviarJSON(res, 503, { ok: false, erro: 'Banco ocupado. Tente restaurar novamente em alguns instantes.' });
        }

        const caminhoSQL = arquivoTemporario.replace(/'/g, "''");
        db.exec("ATTACH DATABASE '" + caminhoSQL + "' AS banco_restauracao");
        anexado = true;

        const tabelasRestauradas = ['configuracoes', 'produtos_sem_norma', 'normas', 'solicitacoes_norma', 'usuarios_cliente'];
        for (const tabela of tabelasRestauradas) {
          const atual = db.prepare('PRAGMA main.table_info("' + tabela + '")').all().map((c) => c.name);
          const origem = db.prepare('PRAGMA banco_restauracao.table_info("' + tabela + '")').all().map((c) => c.name);
          if (!atual.length || atual.length !== origem.length || atual.some((coluna) => !origem.includes(coluna))) {
            return enviarJSON(res, 400, { ok: false, erro: 'A estrutura da tabela ' + tabela + ' não é compatível com esta versão.' });
          }
        }

        db.exec('PRAGMA foreign_keys = OFF');
        db.exec('BEGIN IMMEDIATE');
        try {
          for (const tabela of tabelasRestauradas) {
            const colunas = db.prepare('PRAGMA main.table_info("' + tabela + '")').all().map((c) => '"' + c.name.replace(/"/g, '""') + '"').join(', ');
            db.exec('DELETE FROM main."' + tabela + '"');
            db.exec('INSERT INTO main."' + tabela + '" (' + colunas + ') SELECT ' + colunas + ' FROM banco_restauracao."' + tabela + '"');
          }
          db.exec('DELETE FROM main.sessoes');
          db.exec('DELETE FROM main.sessoes_cliente');
          db.exec('DELETE FROM main.rate_limits');
          db.exec('COMMIT');
        } catch (erro) {
          try { db.exec('ROLLBACK'); } catch (e) { /* transação já encerrada */ }
          throw erro;
        } finally {
          db.exec('PRAGMA foreign_keys = ON');
        }

        db.exec('DETACH DATABASE banco_restauracao');
        anexado = false;
        auditar('backup_restaurado', ipCliente(req), 'dados restaurados; sessões invalidadas');
        return enviarJSON(res, 200, { ok: true, mensagem: 'Backup restaurado. Entre novamente no sistema.' });
      } catch (erro) {
        auditar('backup_restauracao_falha', ipCliente(req), 'falha ao validar ou restaurar arquivo');
        return enviarJSON(res, 500, { ok: false, erro: 'Não foi possível restaurar o backup. O banco atual foi preservado quando a transação não foi concluída.' });
      } finally {
        if (anexado) {
          try { db.exec('DETACH DATABASE banco_restauracao'); } catch (e) { /* conexão em estado de erro */ }
        }
        if (arquivoTemporario) {
          try { fs.rmSync(arquivoTemporario, { force: true }); } catch (e) { /* limpeza best effort */ }
        }
      }
    }

    // --- Páginas ---
    // Página do cliente: pública (clientes não fazem login)
    if (req.method === 'GET' && (caminho === '/' || caminho === '/index.html')) {
      return servirArquivo(res, sessaoClienteDaReq(req, res) ? 'cliente.html' : 'login-cliente.html');
    }
    // Página administrativa: exige sessão válida; sem sessão mostra o login
    if (req.method === 'GET' && (caminho === '/admin' || caminho === '/admin/')) {
      const sessaoAdmin = ADMIN_ATIVO ? sessaoDaReq(req, res) : null;
      if (!sessaoAdmin) return servirArquivo(res, 'login.html');
      return servirArquivo(res, 'index.html');
    }
    // Página de login do administrador
    if (req.method === 'GET' && (caminho === '/login-admin' || caminho === '/login')) {
      return servirArquivo(res, 'login.html');
    }

    // --- Arquivos estáticos ---
    servirArquivo(res, caminho.replace(/^\//, ''));
  } catch (erro) {
    if (res.headersSent || res.destroyed) return;
    if (erro instanceof ErroRequisicao) {
      return enviarJSON(res, erro.status, { ok: false, erro: erro.message });
    }
    enviarJSON(res, 500, { ok: false, erro: 'Erro interno do servidor.' });
  }
});

function servirArquivo(res, nomeArquivo) {
  let caminhoCompleto;
  try {
    if (typeof nomeArquivo !== 'string' || nomeArquivo.includes('\0') || path.isAbsolute(nomeArquivo)) {
      throw new Error('Caminho inválido');
    }

    const raizPublica = fs.realpathSync(DIR_PUBLIC);
    const caminhoResolvido = path.resolve(raizPublica, nomeArquivo);
    const relativo = path.relative(raizPublica, caminhoResolvido);

    // A comparação por segmento evita colisões de prefixo, como public-externo.
    if (relativo === '..' || relativo.startsWith('..' + path.sep) || path.isAbsolute(relativo)) {
      throw new Error('Caminho fora da pasta pública');
    }

    // Resolve também links simbólicos para impedir que apontem para fora de public.
    caminhoCompleto = fs.realpathSync(caminhoResolvido);
    const relativoReal = path.relative(raizPublica, caminhoCompleto);
    if (relativoReal === '..' || relativoReal.startsWith('..' + path.sep) || path.isAbsolute(relativoReal)) {
      throw new Error('Arquivo fora da pasta pública');
    }

    if (!fs.statSync(caminhoCompleto).isFile()) {
      throw new Error('Não é um arquivo regular');
    }
  } catch (erro) {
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

// Limpa sessões e limites expirados ao iniciar e a cada 10 minutos
try {
  stmtsSeguranca.limparExpiradas.run();
  limparRateLimitsExpirados();
} catch (e) { /* ignora */ }
setInterval(() => {
  try {
    stmtsSeguranca.limparExpiradas.run();
    limparRateLimitsExpirados();
  } catch (e) { /* ignora */ }
}, 10 * 60 * 1000);

servidor.listen(PORTA, '0.0.0.0', () => {
  console.log('='.repeat(52));
  console.log('  Norma do Produto — servidor multiusuário');
  console.log('='.repeat(52));
  console.log(`  Cliente:  http://localhost:${PORTA}/`);
  console.log(`  Admin:    http://localhost:${PORTA}/admin`);
  console.log(`  Banco:    ${ARQUIVO_DB}`);
  console.log(`  Segurança: ${ADMIN_ATIVO ? 'ativa (ADMIN_PASSWORD definida)' : '⚠️ ADMIN NÃO DEFINIDA — /admin e rotas de admin bloqueadas'}`);
  console.log('='.repeat(52));
});