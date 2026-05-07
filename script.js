var isAdmin = false;
var contatos = [];
var departamentos = [];
var filtro = '';

// ── INIT ──────────────────────────────────────────────────────
async function init() {
  await Promise.all([carregarConfig(), verificarSessao()]);
  await carregarContatos();
}

async function verificarSessao() {
  try {
    var r = await fetch('/api/session');
    var d = await r.json();
    setAdmin(d.admin);
  } catch(e) { setAdmin(false); }
}

async function carregarConfig() {
  try {
    var r = await fetch('/api/config');
    var d = await r.json();
    departamentos = d.departamentos || [];
  } catch(e) {}
}

async function carregarContatos() {
  try {
    var r = await fetch('/api/contatos');
    contatos = await r.json();
    renderStats();
    renderGrid();
  } catch(e) {
    toast('Nao foi possivel conectar ao servidor','red');
  }
}

// ── ADMIN STATE ───────────────────────────────────────────────
function setAdmin(val) {
  isAdmin = val;
  document.getElementById('admin-bar').classList.toggle('show', val);
  document.getElementById('btn-login').style.display = val ? 'none' : '';
  document.getElementById('admin-section').classList.toggle('show', val);
  document.body.classList.toggle('is-admin', val);
  if (val) renderDeptoTags();
}

// ── LOGIN / LOGOUT ────────────────────────────────────────────
function abrirLogin() {
  document.getElementById('l-user').value = '';
  document.getElementById('l-pass').value = '';
  mostrarErro('login-err','');
  abrir('overlay-login');
  setTimeout(function(){ document.getElementById('l-user').focus(); }, 120);
}

async function fazerLogin() {
  var u = document.getElementById('l-user').value.trim();
  var p = document.getElementById('l-pass').value;
  if (!u || !p) { mostrarErro('login-err','Preencha usuario e senha'); return; }
  try {
    var r = await fetch('/api/login', {
      method:'POST', headers:{'Content-Type':'application/json'},
      body: JSON.stringify({ usuario: u, senha: p })
    });
    if (r.ok) {
      fechar('overlay-login');
      setAdmin(true);
      renderGrid();
      toast('Bem-vindo, Admin!','green');
    } else {
      var d = await r.json();
      mostrarErro('login-err', d.erro || 'Credenciais invalidas');
    }
  } catch(e) { mostrarErro('login-err','Erro de conexao'); }
}

async function logout() {
  await fetch('/api/logout', { method:'POST' });
  setAdmin(false);
  renderGrid();
  toast('Sessao encerrada');
}

// ── STATS ─────────────────────────────────────────────────────
function renderStats() {
  var depAtivos = new Set(contatos.map(function(c){ return c.depto; })).size;
  document.getElementById('stats').innerHTML =
    '<div class="stat">Total: <strong>' + contatos.length + ' ramais</strong></div>' +
    '<div class="stat">Departamentos: <strong>' + depAtivos + ' ativos</strong></div>';
}

// ── GRID POR DEPARTAMENTO ─────────────────────────────────────
function renderGrid() {
  var grid = document.getElementById('grid');
  var q = filtro.toLowerCase();

  // filtra contatos
  var lista = q ? contatos.filter(function(c){
    return c.depto.toLowerCase().includes(q) ||
           c.ramal.includes(q) ||
           c.nome.toLowerCase().includes(q) ||
           (c.email||'').toLowerCase().includes(q);
  }) : contatos;

  // agrupa por depto mantendo ordem de departamentos
  var grupos = {};
  departamentos.forEach(function(d){ grupos[d] = []; });
  lista.forEach(function(c){
    if (!grupos[c.depto]) grupos[c.depto] = [];
    grupos[c.depto].push(c);
  });

  // deptos com resultados (quando filtrando, inclui só os que têm)
  var deptsVisiveis = q
    ? departamentos.filter(function(d){ return grupos[d] && grupos[d].length > 0; })
    : departamentos;

  if (!deptsVisiveis.length) {
    grid.innerHTML = '<div class="empty-grid">Nenhum resultado encontrado.</div>';
    return;
  }

  grid.innerHTML = deptsVisiveis.map(function(dept) {
    var pessoas = grupos[dept] || [];
    var adminActions = isAdmin
      ? '<button class="add-to-dept" onclick="abrirModalContato(null,\'' + esc(dept) + '\')" title="Adicionar ramal">' +
          '<svg width="11" height="11" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>' +
        '</button>'
      : '';

    var linhas = pessoas.length === 0
      ? '<div class="dept-empty">Nenhum ramal cadastrado</div>'
      : pessoas.map(function(c) {
          var temEmail = c.email && c.email.trim();
          var adminBtns = isAdmin
            ? '<div class="ramal-actions show-admin">' +
                '<button class="ibt" onclick="abrirModalContato(\'' + esc(c.id) + '\')" title="Editar">' +
                  '<svg width="10" height="10" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>' +
                '</button>' +
                '<button class="ibt del" onclick="excluirContato(\'' + esc(c.id) + '\',\'' + esc(c.nome) + '\')" title="Excluir">' +
                  '<svg width="10" height="10" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4h6v2"/></svg>' +
                '</button>' +
              '</div>'
            : '';

          return '<div class="ramal-item' + (temEmail ? ' has-email' : '') + '">' +
            adminBtns +
            '<div class="ramal-top">' +
              '<span class="ramal-num">' + esc(c.ramal) + '</span>' +
              '<span class="ramal-sep">·</span>' +
              '<button class="name-btn" onclick="toggleEmail(this)">' +
                '<span class="nbtext">' + esc(c.nome) + '</span>' +
                (temEmail ? '<svg class="chev" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24"><polyline points="6 9 12 15 18 9"/></svg>' : '') +
              '</button>' +
            '</div>' +
            (temEmail
              ? '<div class="email-wrap"><a class="email-link" href="mailto:' + esc(c.email) + '">' +
                  '<svg width="10" height="10" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><rect x="2" y="4" width="20" height="16" rx="2"/><polyline points="2,4 12,13 22,4"/></svg>' +
                  esc(c.email) + '</a></div>'
              : '') +
          '</div>';
        }).join('');

    return '<div class="dept-card">' +
      '<div class="dept-header">' +
        '<span class="dept-name">' + esc(dept) + '</span>' +
        '<div style="display:flex;align-items:center;gap:.4rem">' +
          '<span class="dept-count">' + pessoas.length + '</span>' +
          adminActions +
        '</div>' +
      '</div>' +
      '<div class="dept-body">' + linhas + '</div>' +
    '</div>';
  }).join('');
}

function toggleEmail(btn) {
  if (!btn.querySelector('.chev')) return;
  var wrap = btn.parentElement.nextElementSibling;
  if (!wrap || !wrap.classList.contains('email-wrap')) return;
  var open = wrap.classList.toggle('visible');
  btn.classList.toggle('open', open);
}

// ── MODAL CONTATO ─────────────────────────────────────────────
function preencherSelectDeptos(selecionado) {
  var sel = document.getElementById('c-depto');
  sel.innerHTML = departamentos.map(function(d){
    return '<option value="' + esc(d) + '"' + (d === selecionado ? ' selected' : '') + '>' + esc(d) + '</option>';
  }).join('');
}

function abrirModalContato(id, deptoPadrao) {
  var contato = id ? contatos.find(function(c){ return c.id === id; }) : null;
  document.getElementById('modal-contato-title').textContent = contato ? 'Editar Ramal' : 'Novo Ramal';
  document.getElementById('c-id').value    = contato ? contato.id    : '';
  document.getElementById('c-ramal').value = contato ? contato.ramal : '';
  document.getElementById('c-nome').value  = contato ? contato.nome  : '';
  document.getElementById('c-email').value = contato ? (contato.email||'') : '';
  preencherSelectDeptos(contato ? contato.depto : (deptoPadrao || departamentos[0]));
  mostrarErro('contato-err','');
  abrir('overlay-contato');
  setTimeout(function(){ document.getElementById('c-ramal').focus(); }, 120);
}

async function salvarContato() {
  var id    = document.getElementById('c-id').value;
  var depto = document.getElementById('c-depto').value;
  var ramal = document.getElementById('c-ramal').value.trim();
  var nome  = document.getElementById('c-nome').value.trim();
  var email = document.getElementById('c-email').value.trim();

  if (!ramal || !nome || !depto) {
    mostrarErro('contato-err','Preencha departamento, ramal e nome'); return;
  }

  var body = { depto: depto, ramal: ramal, nome: nome, email: email };
  var endpoint = id ? '/api/contatos/' + id : '/api/contatos';
  var method   = id ? 'PUT' : 'POST';

  try {
    var r = await fetch(endpoint, {
      method: method, headers: {'Content-Type':'application/json'},
      body: JSON.stringify(body)
    });
    var d = await r.json();
    if (!r.ok) { mostrarErro('contato-err', d.erro || 'Erro ao salvar'); return; }
    fechar('overlay-contato');
    await carregarContatos();
    toast(id ? 'Ramal atualizado!' : 'Ramal adicionado!', 'green');
  } catch(e) { mostrarErro('contato-err','Erro de conexao'); }
}

async function excluirContato(id, nome) {
  if (!confirm('Excluir "' + nome + '"?')) return;
  try {
    var r = await fetch('/api/contatos/' + id, { method:'DELETE' });
    if (r.ok) { await carregarContatos(); toast('Ramal removido'); }
    else toast('Erro ao excluir','red');
  } catch(e) { toast('Erro de conexao','red'); }
}

// ── DEPARTAMENTOS (admin) ─────────────────────────────────────
function renderDeptoTags() {
  document.getElementById('dept-tags').innerHTML = departamentos.map(function(d){
    return '<span class="dept-tag">' + esc(d) + '</span>';
  }).join('');
}

async function adicionarDepto() {
  var val = document.getElementById('new-dept-input').value.trim();
  if (!val) { mostrarErro('dept-err','Digite o nome do departamento'); return; }
  try {
    var r = await fetch('/api/departamentos', {
      method:'POST', headers:{'Content-Type':'application/json'},
      body: JSON.stringify({ nome: val })
    });
    var d = await r.json();
    if (!r.ok) { mostrarErro('dept-err', d.erro || 'Erro'); return; }
    departamentos = d.departamentos;
    document.getElementById('new-dept-input').value = '';
    mostrarErro('dept-err','');
    renderDeptoTags();
    renderGrid();
    toast('Departamento adicionado!','green');
  } catch(e) { mostrarErro('dept-err','Erro de conexao'); }
}

// ── BUSCA ─────────────────────────────────────────────────────
document.getElementById('search').addEventListener('input', function(){
  filtro = this.value;
  renderGrid();
});

// ── HELPERS ───────────────────────────────────────────────────
function esc(s) {
  return String(s||'')
    .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
    .replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}
function abrir(id){ document.getElementById(id).classList.add('show'); }
function fechar(id){ document.getElementById(id).classList.remove('show'); }
function fecharSeOverlay(e, id){ if(e.target.id === id) fechar(id); }
function mostrarErro(id, msg) {
  var el = document.getElementById(id);
  el.textContent = msg; el.classList.toggle('show', !!msg);
}
function toast(msg, color) {
  color = color || 'default';
  var el = document.createElement('div');
  el.className = 'toast';
  var colors = { green:'rgba(52,211,153,.4)', red:'rgba(248,113,113,.4)', yellow:'rgba(251,191,36,.4)' };
  if (colors[color]) el.style.borderColor = colors[color];
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(function(){ el.remove(); }, 3000);
}

document.addEventListener('keydown', function(e){
  if (e.key === 'Escape') {
    fechar('overlay-login'); fechar('overlay-contato');
  }
  if (e.key === 'Enter' && document.getElementById('overlay-login').classList.contains('show')) fazerLogin();
  if (e.key === 'Enter' && document.getElementById('overlay-contato').classList.contains('show')) salvarContato();
});

init();
