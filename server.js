const http      = require('http');
const fs        = require('fs');
const path      = require('path');
const url       = require('url');
const crypto    = require('crypto');
const { execSync, spawnSync } = require('child_process');

// ── Instala better-sqlite3 se necessário ─────────────────────────────────────
const modDir = path.join(__dirname, 'node_modules');
if (!fs.existsSync(path.join(modDir, 'better-sqlite3'))) {
  console.log('Instalando better-sqlite3, aguarde...');
  const r = spawnSync('npm', ['install', 'better-sqlite3'], { cwd: __dirname, stdio: 'inherit', shell: true });
  if (r.status !== 0) { console.error('Falha ao instalar better-sqlite3'); process.exit(1); }
  console.log('Instalacao concluida!');
}

const Database = require('better-sqlite3');

const PORT     = 3000;
const DB_FILE  = path.join(__dirname, 'ramais.db');
const CFG_FILE = path.join(__dirname, 'config.json');
const HTML_FILE= path.join(__dirname, 'index.html');

// ── Config ────────────────────────────────────────────────────────────────────
function readCfg() {
  try { return JSON.parse(fs.readFileSync(CFG_FILE, 'utf8')); } catch { return {}; }
}
function writeCfg(d) { fs.writeFileSync(CFG_FILE, JSON.stringify(d, null, 2)); }

if (!fs.existsSync(CFG_FILE)) {
  writeCfg({
    admin: { usuario: 'admin', senha: 'admin123' },
    departamentos: ['Curitiba','Comercial','TI','Marketing','Logística','Diretoria','Zona Sul','Zona Oeste','RH']
  });
}

// ── Banco SQLite ──────────────────────────────────────────────────────────────
const db = new Database(DB_FILE);
db.pragma('journal_mode = WAL');   // melhor performance em múltiplas leituras

db.exec(`
  CREATE TABLE IF NOT EXISTS contatos (
    id      TEXT PRIMARY KEY,
    depto   TEXT NOT NULL,
    ramal   TEXT NOT NULL UNIQUE,
    nome    TEXT NOT NULL,
    email   TEXT DEFAULT '',
    criado  TEXT DEFAULT (datetime('now','localtime')),
    atualizado TEXT DEFAULT (datetime('now','localtime'))
  );
`);

// Migra dados do contatos.json antigo se existir
const oldJson = path.join(__dirname, 'contatos.json');
if (fs.existsSync(oldJson)) {
  try {
    const antigos = JSON.parse(fs.readFileSync(oldJson, 'utf8'));
    const ins = db.prepare(`INSERT OR IGNORE INTO contatos (id,depto,ramal,nome,email) VALUES (?,?,?,?,?)`);
    const migrar = db.transaction((lista) => {
      for (const c of lista) ins.run(c.id || Date.now().toString(), c.depto, c.ramal, c.nome, c.email||'');
    });
    migrar(antigos);
    fs.renameSync(oldJson, oldJson + '.migrado');
    console.log('Dados do contatos.json migrados para o SQLite com sucesso!');
  } catch(e) { console.warn('Aviso ao migrar JSON:', e.message); }
}

// ── Sessões ───────────────────────────────────────────────────────────────────
const sessions = new Map();
const SESSION_TTL = 4 * 60 * 60 * 1000;

function newToken() { return crypto.randomBytes(32).toString('hex'); }
function validSession(req) {
  const cookies = (req.headers.cookie || '').split(';').map(s => s.trim());
  const tk = (cookies.find(c => c.startsWith('admin_token=')) || '').slice(12);
  if (!tk) return false;
  const exp = sessions.get(tk);
  if (!exp || Date.now() > exp) { sessions.delete(tk); return false; }
  sessions.set(tk, Date.now() + SESSION_TTL);
  return true;
}

// ── HTTP helpers ──────────────────────────────────────────────────────────────
function respond(res, status, body, type = 'application/json', extra = {}) {
  res.writeHead(status, { 'Content-Type': type, 'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type', ...extra });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}
function readBody(req) {
  return new Promise((res, rej) => {
    let d = '';
    req.on('data', c => d += c);
    req.on('end', () => { try { res(JSON.parse(d || '{}')); } catch { rej(new Error('JSON inválido')); } });
  });
}

// ── Servidor ──────────────────────────────────────────────────────────────────
const server = http.createServer(async (req, res) => {
  const { pathname } = url.parse(req.url, true);
  const M = req.method;

  if (M === 'OPTIONS') return respond(res, 204, '');

  // ── Serve HTML
  if (M === 'GET' && pathname === '/') {
    return respond(res, 200, fs.readFileSync(HTML_FILE, 'utf8'), 'text/html; charset=utf-8');
  }

  if (M === 'GET' && pathname === '/style.css') {
    const cssFile = path.join(__dirname, 'style.css');
    if (fs.existsSync(cssFile)) {
      return respond(res, 200, fs.readFileSync(cssFile, 'utf8'), 'text/css; charset=utf-8');
    }
  }

  if (M === 'GET' && pathname === '/script.js') {
    const jsFile = path.join(__dirname, 'script.js');
    if (fs.existsSync(jsFile)) {
      return respond(res, 200, fs.readFileSync(jsFile, 'utf8'), 'application/javascript; charset=utf-8');
    }
  }

  // ── POST /api/login
  if (M === 'POST' && pathname === '/api/login') {
    const { usuario, senha } = await readBody(req).catch(() => ({}));
    const cfg = readCfg();
    if (usuario === cfg.admin?.usuario && senha === cfg.admin?.senha) {
      const token = newToken();
      sessions.set(token, Date.now() + SESSION_TTL);
      return respond(res, 200, { ok: true }, 'application/json',
        { 'Set-Cookie': `admin_token=${token}; HttpOnly; Path=/; Max-Age=14400` });
    }
    return respond(res, 401, { erro: 'Usuário ou senha incorretos' });
  }

  // ── POST /api/logout
  if (M === 'POST' && pathname === '/api/logout') {
    const tk = ((req.headers.cookie||'').split(';').find(c=>c.trim().startsWith('admin_token='))||'').trim().slice(12);
    if (tk) sessions.delete(tk);
    return respond(res, 200, { ok: true }, 'application/json',
      { 'Set-Cookie': 'admin_token=; HttpOnly; Path=/; Max-Age=0' });
  }

  // ── GET /api/session
  if (M === 'GET' && pathname === '/api/session') {
    return respond(res, 200, { admin: validSession(req) });
  }

  // ── GET /api/config  (público)
  if (M === 'GET' && pathname === '/api/config') {
    return respond(res, 200, { departamentos: readCfg().departamentos || [] });
  }

  // ── GET /api/contatos  (público)
  if (M === 'GET' && pathname === '/api/contatos') {
    const rows = db.prepare('SELECT * FROM contatos ORDER BY depto, CAST(ramal AS INTEGER)').all();
    return respond(res, 200, rows);
  }

  // ── GET /api/contatos/:id  (público)
  const getOne = pathname.match(/^\/api\/contatos\/(.+)$/);
  if (M === 'GET' && getOne) {
    const row = db.prepare('SELECT * FROM contatos WHERE id = ?').get(getOne[1]);
    return row ? respond(res, 200, row) : respond(res, 404, { erro: 'Não encontrado' });
  }

  // ── A partir daqui: admin only ───────────────────────────────────────────
  const adminRoutes = [/^\/api\/contatos/, /^\/api\/departamentos/];
  if (M !== 'GET' && adminRoutes.some(r => r.test(pathname)) && !validSession(req))
    return respond(res, 401, { erro: 'Não autorizado' });

  // ── POST /api/contatos
  if (M === 'POST' && pathname === '/api/contatos') {
    const b = await readBody(req).catch(() => ({}));
    if (!b.nome?.trim() || !b.ramal?.trim() || !b.depto?.trim())
      return respond(res, 400, { erro: 'Campos obrigatórios: nome, ramal, depto' });

    // Detecta duplicata
    const dup = db.prepare('SELECT nome, depto FROM contatos WHERE ramal = ?').get(b.ramal.trim());
    if (dup) return respond(res, 409, { erro: `Ramal ${b.ramal} já está em uso por ${dup.nome} (${dup.depto})` });

    const novo = { id: Date.now().toString(), depto: b.depto.trim(), ramal: b.ramal.trim(), nome: b.nome.trim(), email: (b.email||'').trim() };
    db.prepare('INSERT INTO contatos (id,depto,ramal,nome,email) VALUES (@id,@depto,@ramal,@nome,@email)').run(novo);
    return respond(res, 201, db.prepare('SELECT * FROM contatos WHERE id = ?').get(novo.id));
  }

  // ── PUT /api/contatos/:id
  const putM = pathname.match(/^\/api\/contatos\/(.+)$/);
  if (M === 'PUT' && putM) {
    const id = putM[1];
    const b  = await readBody(req).catch(() => ({}));
    const existing = db.prepare('SELECT * FROM contatos WHERE id = ?').get(id);
    if (!existing) return respond(res, 404, { erro: 'Não encontrado' });

    if (!b.nome?.trim() || !b.ramal?.trim() || !b.depto?.trim())
      return respond(res, 400, { erro: 'Campos obrigatórios: nome, ramal, depto' });

    // Duplicata (exceto o próprio)
    const dup = db.prepare('SELECT nome, depto FROM contatos WHERE ramal = ? AND id != ?').get(b.ramal.trim(), id);
    if (dup) return respond(res, 409, { erro: `Ramal ${b.ramal} já está em uso por ${dup.nome} (${dup.depto})` });

    db.prepare(`UPDATE contatos SET depto=@depto, ramal=@ramal, nome=@nome, email=@email,
      atualizado=datetime('now','localtime') WHERE id=@id`)
      .run({ id, depto: b.depto.trim(), ramal: b.ramal.trim(), nome: b.nome.trim(), email: (b.email||'').trim() });
    return respond(res, 200, db.prepare('SELECT * FROM contatos WHERE id = ?').get(id));
  }

  // ── DELETE /api/contatos/:id
  const delM = pathname.match(/^\/api\/contatos\/(.+)$/);
  if (M === 'DELETE' && delM) {
    const r = db.prepare('DELETE FROM contatos WHERE id = ?').run(delM[1]);
    return r.changes ? respond(res, 200, { ok: true }) : respond(res, 404, { erro: 'Não encontrado' });
  }

  // ── POST /api/departamentos  (admin)
  if (M === 'POST' && pathname === '/api/departamentos') {
    const { nome } = await readBody(req).catch(() => ({}));
    if (!nome?.trim()) return respond(res, 400, { erro: 'Nome obrigatório' });
    const cfg = readCfg();
    const nomeN = nome.trim();
    if (cfg.departamentos.map(d => d.toLowerCase()).includes(nomeN.toLowerCase()))
      return respond(res, 409, { erro: 'Departamento já existe' });
    cfg.departamentos.push(nomeN);
    writeCfg(cfg);
    return respond(res, 201, { departamentos: cfg.departamentos });
  }

  // ── GET /api/stats  (admin)
  if (M === 'GET' && pathname === '/api/stats') {
    const total   = db.prepare('SELECT COUNT(*) as n FROM contatos').get().n;
    const deptos  = db.prepare('SELECT COUNT(DISTINCT depto) as n FROM contatos').get().n;
    const recente = db.prepare('SELECT nome, depto, ramal, criado FROM contatos ORDER BY criado DESC LIMIT 5').all();
    return respond(res, 200, { total, deptos, recente });
  }

  respond(res, 404, { erro: 'Rota não encontrada' });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`\n✅  Servidor rodando em http://localhost:${PORT}`);
  console.log(`🌐  Na rede interna: http://<IP-desta-maquina>:${PORT}`);
  console.log(`🗄️   Banco de dados: ${DB_FILE}`);
  console.log(`⚙️   Config: ${CFG_FILE}\n`);
});
