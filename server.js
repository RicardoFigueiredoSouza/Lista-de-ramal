const http   = require('http');
const fs     = require('fs');
const path   = require('path');
const url    = require('url');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

// ── Instala dependência se necessário ────────────────────────────────────────
if (!fs.existsSync(path.join(__dirname, 'node_modules', 'better-sqlite3'))) {
  console.log('Instalando better-sqlite3...');
  spawnSync('npm', ['install', 'better-sqlite3'], { cwd: __dirname, stdio: 'inherit', shell: true });
}
const Database = require('better-sqlite3');

const PORT      = 3000;
const DB_FILE   = path.join(__dirname, 'ramais.db');
const HTML_FILE = path.join(__dirname, 'index.html');

// ── Tipos MIME para arquivos estáticos ───────────────────────────────────────
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css':  'text/css; charset=utf-8',
  '.js':   'application/javascript; charset=utf-8',
  '.ico':  'image/x-icon',
  '.png':  'image/png',
  '.jpg':  'image/jpeg',
  '.svg':  'image/svg+xml',
};

// Arquivos estáticos permitidos (whitelist de segurança)
const STATIC_FILES = ['style.css', 'app.js', 'favicon.ico'];

// ── Banco de dados ───────────────────────────────────────────────────────────
const db = new Database(DB_FILE);
db.pragma('journal_mode = WAL');

db.exec(`
  CREATE TABLE IF NOT EXISTS config (
    chave TEXT PRIMARY KEY,
    valor TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS departamentos (
    id    INTEGER PRIMARY KEY AUTOINCREMENT,
    nome  TEXT NOT NULL UNIQUE,
    ordem INTEGER DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS contatos (
    id         TEXT PRIMARY KEY,
    depto      TEXT NOT NULL,
    ramal      TEXT NOT NULL UNIQUE,
    nome       TEXT NOT NULL,
    email      TEXT DEFAULT '',
    criado     TEXT DEFAULT (datetime('now','localtime')),
    atualizado TEXT DEFAULT (datetime('now','localtime'))
  );
`);

// ── Seeds iniciais ───────────────────────────────────────────────────────────
const insertCfg = db.prepare('INSERT OR IGNORE INTO config (chave, valor) VALUES (?, ?)');
insertCfg.run('admin_usuario', 'admin');
insertCfg.run('admin_senha',   hashSenha('admin123'));

const insertDept = db.prepare('INSERT OR IGNORE INTO departamentos (nome, ordem) VALUES (?, ?)');
const deptosIniciais = ['Curitiba','Comercial','TI','Marketing','Logística','Diretoria','Zona Sul','Zona Oeste','RH'];
deptosIniciais.forEach((d, i) => insertDept.run(d, i));

// Migra contatos.json legado se existir
const oldJson = path.join(__dirname, 'contatos.json');
if (fs.existsSync(oldJson)) {
  try {
    const antigos = JSON.parse(fs.readFileSync(oldJson, 'utf8'));
    const ins = db.prepare('INSERT OR IGNORE INTO contatos (id,depto,ramal,nome,email) VALUES (?,?,?,?,?)');
    db.transaction(lista => lista.forEach(c =>
      ins.run(c.id || Date.now().toString(), c.depto, c.ramal, c.nome, c.email || '')
    ))(antigos);
    fs.renameSync(oldJson, oldJson + '.migrado');
    console.log('contatos.json migrado para SQLite com sucesso.');
  } catch(e) { console.warn('Aviso migração:', e.message); }
}

// ── Hash de senha ────────────────────────────────────────────────────────────
function hashSenha(senha) {
  return crypto.createHash('sha256').update(senha + 'ramais_salt_2025').digest('hex');
}
function getCfg(chave) {
  return db.prepare('SELECT valor FROM config WHERE chave = ?').get(chave)?.valor;
}

// ── Sessões ──────────────────────────────────────────────────────────────────
const sessions = new Map();
const TTL = 4 * 60 * 60 * 1000;

function newToken() { return crypto.randomBytes(32).toString('hex'); }
function validSession(req) {
  const tk = parseCookie(req, 'admin_token');
  if (!tk) return false;
  const exp = sessions.get(tk);
  if (!exp || Date.now() > exp) { sessions.delete(tk); return false; }
  sessions.set(tk, Date.now() + TTL);
  return true;
}
function parseCookie(req, name) {
  return (req.headers.cookie || '').split(';')
    .map(s => s.trim()).find(c => c.startsWith(name + '='))?.slice(name.length + 1) || '';
}

// ── HTTP helpers ─────────────────────────────────────────────────────────────
function respond(res, status, body, type, extra) {
  type = type || 'application/json';
  res.writeHead(status, Object.assign({
    'Content-Type': type,
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  }, extra || {}));
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}
function readBody(req) {
  return new Promise((ok, fail) => {
    let d = '';
    req.on('data', c => d += c);
    req.on('end', () => { try { ok(JSON.parse(d || '{}')); } catch { fail(new Error('JSON inválido')); } });
  });
}
function authRequired(req, res) {
  if (!validSession(req)) { respond(res, 401, { erro: 'Não autorizado' }); return true; }
  return false;
}

// ── Servidor ─────────────────────────────────────────────────────────────────
http.createServer(async (req, res) => {
  const { pathname } = url.parse(req.url);
  const M = req.method;

  if (M === 'OPTIONS') return respond(res, 204, '');

  // ── Arquivos estáticos (CSS, JS) ──────────────────────────────────────────
  if (M === 'GET') {
    const fileName = pathname.slice(1); // remove a barra inicial
    if (STATIC_FILES.includes(fileName)) {
      const filePath = path.join(__dirname, fileName);
      if (fs.existsSync(filePath)) {
        const ext  = path.extname(fileName);
        const mime = MIME_TYPES[ext] || 'text/plain';
        return respond(res, 200, fs.readFileSync(filePath, 'utf8'), mime);
      }
      return respond(res, 404, 'Arquivo não encontrado', 'text/plain');
    }
  }

  // ── HTML principal ────────────────────────────────────────────────────────
  if (M === 'GET' && pathname === '/')
    return respond(res, 200, fs.readFileSync(HTML_FILE, 'utf8'), 'text/html; charset=utf-8');

  // ── GET /api/ti-link — link externo do botão TI (público) ────────────────
  if (M === 'GET' && pathname === '/api/ti-link') {
    const link = getCfg('ti_link') || '';
    return respond(res, 200, { url: link });
  }

  // ── PUT /api/ti-link — salva o link (admin) ───────────────────────────────
  if (M === 'PUT' && pathname === '/api/ti-link') {
    if (authRequired(req, res)) return;
    const { url: tiUrl } = await readBody(req).catch(() => ({}));
    db.prepare('INSERT OR REPLACE INTO config (chave, valor) VALUES (?, ?)').run('ti_link', tiUrl || '');
    return respond(res, 200, { ok: true });
  }

  // ── AUTH ─────────────────────────────────────────────────────────────────
  if (M === 'POST' && pathname === '/api/login') {
    const { usuario, senha } = await readBody(req).catch(() => ({}));
    const u = getCfg('admin_usuario');
    const h = getCfg('admin_senha');
    if (usuario === u && hashSenha(senha) === h) {
      const token = newToken();
      sessions.set(token, Date.now() + TTL);
      return respond(res, 200, { ok: true }, 'application/json',
        { 'Set-Cookie': `admin_token=${token}; HttpOnly; Path=/; Max-Age=14400` });
    }
    return respond(res, 401, { erro: 'Usuário ou senha incorretos' });
  }

  if (M === 'POST' && pathname === '/api/logout') {
    const tk = parseCookie(req, 'admin_token');
    if (tk) sessions.delete(tk);
    return respond(res, 200, { ok: true }, 'application/json',
      { 'Set-Cookie': 'admin_token=; HttpOnly; Path=/; Max-Age=0' });
  }

  if (M === 'GET' && pathname === '/api/session')
    return respond(res, 200, { admin: validSession(req) });

  // ── DEPARTAMENTOS (público: leitura) ──────────────────────────────────────
  if (M === 'GET' && pathname === '/api/departamentos')
    return respond(res, 200, db.prepare('SELECT * FROM departamentos ORDER BY ordem, id').all());

  if (M === 'POST' && pathname === '/api/departamentos') {
    if (authRequired(req, res)) return;
    const { nome } = await readBody(req).catch(() => ({}));
    if (!nome?.trim()) return respond(res, 400, { erro: 'Nome obrigatório' });
    try {
      const maxOrdem = db.prepare('SELECT MAX(ordem) as m FROM departamentos').get().m || 0;
      db.prepare('INSERT INTO departamentos (nome, ordem) VALUES (?, ?)').run(nome.trim(), maxOrdem + 1);
      return respond(res, 201, db.prepare('SELECT * FROM departamentos ORDER BY ordem, id').all());
    } catch(e) {
      return respond(res, 409, { erro: 'Departamento já existe' });
    }
  }

  // PUT /api/departamentos/:id  — renomear
  const deptPut = pathname.match(/^\/api\/departamentos\/(\d+)$/);
  if (M === 'PUT' && deptPut) {
    if (authRequired(req, res)) return;
    const { nome } = await readBody(req).catch(() => ({}));
    if (!nome?.trim()) return respond(res, 400, { erro: 'Nome obrigatório' });
    const id = parseInt(deptPut[1]);
    const dep = db.prepare('SELECT * FROM departamentos WHERE id = ?').get(id);
    if (!dep) return respond(res, 404, { erro: 'Departamento não encontrado' });
    try {
      // Atualiza também os contatos vinculados
      db.transaction(() => {
        db.prepare('UPDATE departamentos SET nome = ? WHERE id = ?').run(nome.trim(), id);
        db.prepare('UPDATE contatos SET depto = ? WHERE depto = ?').run(nome.trim(), dep.nome);
      })();
      return respond(res, 200, db.prepare('SELECT * FROM departamentos ORDER BY ordem, id').all());
    } catch(e) { return respond(res, 409, { erro: 'Nome já existe' }); }
  }

  // DELETE /api/departamentos/:id
  const deptDel = pathname.match(/^\/api\/departamentos\/(\d+)$/);
  if (M === 'DELETE' && deptDel) {
    if (authRequired(req, res)) return;
    const id = parseInt(deptDel[1]);
    const dep = db.prepare('SELECT * FROM departamentos WHERE id = ?').get(id);
    if (!dep) return respond(res, 404, { erro: 'Não encontrado' });
    const usados = db.prepare('SELECT COUNT(*) as n FROM contatos WHERE depto = ?').get(dep.nome).n;
    if (usados > 0) return respond(res, 409, { erro: `Não é possível excluir: ${usados} ramal(is) vinculado(s)` });
    db.prepare('DELETE FROM departamentos WHERE id = ?').run(id);
    return respond(res, 200, db.prepare('SELECT * FROM departamentos ORDER BY ordem, id').all());
  }

  // ── CONTATOS (público: leitura) ───────────────────────────────────────────
  if (M === 'GET' && pathname === '/api/contatos')
    return respond(res, 200,
      db.prepare('SELECT * FROM contatos ORDER BY depto, CAST(ramal AS INTEGER)').all());

  if (M === 'POST' && pathname === '/api/contatos') {
    if (authRequired(req, res)) return;
    const b = await readBody(req).catch(() => ({}));
    if (!b.nome?.trim() || !b.ramal?.trim() || !b.depto?.trim())
      return respond(res, 400, { erro: 'Nome, ramal e departamento são obrigatórios' });
    const dup = db.prepare('SELECT nome, depto FROM contatos WHERE ramal = ?').get(b.ramal.trim());
    if (dup) return respond(res, 409, { erro: `Ramal ${b.ramal} já usado por ${dup.nome} (${dup.depto})` });
    const id = Date.now().toString();
    db.prepare('INSERT INTO contatos (id,depto,ramal,nome,email) VALUES (?,?,?,?,?)')
      .run(id, b.depto.trim(), b.ramal.trim(), b.nome.trim(), (b.email||'').trim());
    return respond(res, 201, db.prepare('SELECT * FROM contatos WHERE id = ?').get(id));
  }

  const cPut = pathname.match(/^\/api\/contatos\/(.+)$/);
  if (M === 'PUT' && cPut) {
    if (authRequired(req, res)) return;
    const id = cPut[1];
    const b  = await readBody(req).catch(() => ({}));
    if (!db.prepare('SELECT id FROM contatos WHERE id = ?').get(id))
      return respond(res, 404, { erro: 'Não encontrado' });
    if (!b.nome?.trim() || !b.ramal?.trim() || !b.depto?.trim())
      return respond(res, 400, { erro: 'Nome, ramal e departamento são obrigatórios' });
    const dup = db.prepare('SELECT nome, depto FROM contatos WHERE ramal = ? AND id != ?').get(b.ramal.trim(), id);
    if (dup) return respond(res, 409, { erro: `Ramal ${b.ramal} já usado por ${dup.nome} (${dup.depto})` });
    db.prepare(`UPDATE contatos SET depto=?,ramal=?,nome=?,email=?,atualizado=datetime('now','localtime') WHERE id=?`)
      .run(b.depto.trim(), b.ramal.trim(), b.nome.trim(), (b.email||'').trim(), id);
    return respond(res, 200, db.prepare('SELECT * FROM contatos WHERE id = ?').get(id));
  }

  const cDel = pathname.match(/^\/api\/contatos\/(.+)$/);
  if (M === 'DELETE' && cDel) {
    if (authRequired(req, res)) return;
    const r = db.prepare('DELETE FROM contatos WHERE id = ?').run(cDel[1]);
    return r.changes ? respond(res, 200, { ok: true }) : respond(res, 404, { erro: 'Não encontrado' });
  }

  // ── ALTERAR SENHA ADMIN ───────────────────────────────────────────────────
  if (M === 'POST' && pathname === '/api/admin/senha') {
    if (authRequired(req, res)) return;
    const { senhaAtual, novaSenha } = await readBody(req).catch(() => ({}));
    if (hashSenha(senhaAtual) !== getCfg('admin_senha'))
      return respond(res, 401, { erro: 'Senha atual incorreta' });
    if (!novaSenha || novaSenha.length < 4)
      return respond(res, 400, { erro: 'Nova senha deve ter ao menos 4 caracteres' });
    db.prepare('UPDATE config SET valor = ? WHERE chave = ?').run(hashSenha(novaSenha), 'admin_senha');
    return respond(res, 200, { ok: true });
  }

  respond(res, 404, { erro: 'Rota não encontrada' });

}).listen(PORT, '0.0.0.0', () => {
  console.log(`\n✅  http://localhost:${PORT}`);
  console.log(`🌐  Rede interna: http://<IP-desta-maquina>:${PORT}`);
  console.log(`🗄️   Banco: ${DB_FILE}\n`);
});
