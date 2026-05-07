/* ============================================================
   ESTADO GLOBAL
   ============================================================ */

var isAdmin  = false;
var contatos = [];
var deptos   = [];
var filtro   = '';


/* ============================================================
   INICIALIZAÇÃO
   ============================================================ */

async function init() {
  await Promise.all([ carregarDeptos(), verificarSessao(), carregarTiLink() ]);
  await carregarContatos();
}


/* ============================================================
   API — wrapper genérico
   ============================================================ */

async function api(endpoint, method, body) {
  var opts = { method: method || 'GET', headers: {} };

  if (body) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }

  var r = await fetch(endpoint, opts);
  var d = await r.json();

  if (!r.ok) throw new Error(d.erro || 'Erro ' + r.status);

  return d;
}


/* ============================================================
   SESSÃO / AUTENTICAÇÃO
   ============================================================ */

async function verificarSessao() {
  try {
    var d = await api('/api/session');
    setAdmin(d.admin);
  } catch {
    setAdmin(false);
  }
}

function setAdmin(val) {
  isAdmin = val;

  document.getElementById('admin-pill').classList.toggle('show', val);
  document.getElementById('btn-login').style.display  = val ? 'none' : '';
  document.getElementById('admin-panel').classList.toggle('show', val);
  document.getElementById('btn-add-ramal').style.display = val ? '' : 'none';
  document.body.classList.toggle('is-admin', val);
}

function abrirLogin() {
  V('l-user', '');
  V('l-pass', '');
  err('login-err', '');
  abrir('ov-login');
  setTimeout(function () { document.getElementById('l-user').focus(); }, 100);
}

async function fazerLogin() {
  var u = document.getElementById('l-user').value.trim();
  var p = document.getElementById('l-pass').value;

  if (!u || !p) { err('login-err', 'Preencha usuário e senha'); return; }

  try {
    await api('/api/login', 'POST', { usuario: u, senha: p });
    fechar('ov-login');
    setAdmin(true);
    renderGrid();
    renderDeptListAdmin();
    toast('Bem-vindo, Admin!', 'green');
  } catch (e) {
    err('login-err', e.message || 'Credenciais inválidas');
  }
}

async function logout() {
  await fetch('/api/logout', { method: 'POST' });
  setAdmin(false);
  renderGrid();
  toast('Sessão encerrada');
}


/* ============================================================
   CARREGAR DADOS
   ============================================================ */

async function carregarDeptos() {
  try {
    deptos = await api('/api/departamentos');
  } catch {
    deptos = [];
  }
}

async function carregarContatos() {
  try {
    contatos = await api('/api/contatos');
    renderStats();
    renderGrid();
    if (isAdmin) renderDeptListAdmin();
  } catch {
    toast('Não foi possível conectar ao servidor', 'red');
  }
}


/* ============================================================
   ESTATÍSTICAS
   ============================================================ */

function renderStats() {
  var ativos = new Set(contatos.map(function (c) { return c.depto; })).size;

  document.getElementById('stat-total').innerHTML  = 'Total: <strong>' + contatos.length + ' ramais</strong>';
  document.getElementById('stat-deptos').innerHTML = 'Ativos: <strong>' + ativos + ' departamentos</strong>';
}


/* ============================================================
   GRID DE CARDS
   ============================================================ */

function renderGrid() {
  var grid = document.getElementById('grid');
  var q    = filtro.toLowerCase();

  /* filtra contatos */
  var lista = q
    ? contatos.filter(function (c) {
        return c.depto.toLowerCase().includes(q)
            || c.ramal.includes(q)
            || c.nome.toLowerCase().includes(q)
            || (c.email || '').toLowerCase().includes(q);
      })
    : contatos;

  /* agrupa por departamento */
  var grupos = {};
  deptos.forEach(function (d) { grupos[d.nome] = []; });
  lista.forEach(function (c) {
    if (!grupos[c.depto]) grupos[c.depto] = [];
    grupos[c.depto].push(c);
  });

  /* quais deptos mostrar */
  var visiveis = q
    ? deptos.filter(function (d) { return grupos[d.nome] && grupos[d.nome].length > 0; })
    : deptos;

  if (!visiveis.length) {
    grid.innerHTML = '<div class="grid-empty">Nenhum resultado encontrado.</div>';
    return;
  }

  grid.innerHTML = visiveis.map(function (dept) {
    return buildDeptCard(dept, grupos[dept.nome] || []);
  }).join('');
}


/* ============================================================
   CARD DE DEPARTAMENTO (builder)
   ============================================================ */

function buildDeptCard(dept, pessoas) {
  var addBtn = isAdmin
    ? '<button class="add-dept-btn" onclick="abrirModalContato(null,\'' + x(dept.nome) + '\')" title="Adicionar ramal">'
      + svgPlus() + '</button>'
    : '';

  var linhas = pessoas.length === 0
    ? '<div class="dept-empty">Nenhum ramal cadastrado</div>'
    : pessoas.map(buildRamalItem).join('');

  return '<div class="dept-card">'
    + '<div class="dept-header">'
      + '<div class="dept-header-left"><span class="dept-name">' + x(dept.nome) + '</span></div>'
      + '<div style="display:flex;align-items:center;gap:.35rem">'
        + '<span class="dept-count">' + pessoas.length + '</span>'
        + addBtn
      + '</div>'
    + '</div>'
    + '<div class="dept-body">' + linhas + '</div>'
    + '</div>';
}


/* ============================================================
   ITEM DE RAMAL (builder)
   ============================================================ */

function buildRamalItem(c) {
  var temEmail  = !!(c.email && c.email.trim());

  var adminBtns = isAdmin
    ? '<div class="ri-actions adm">'
        + '<button class="ibt" onclick="abrirModalContato(\'' + x(c.id) + '\')" title="Editar">'
          + svgEdit() + '</button>'
        + '<button class="ibt del" onclick="excluirContato(\'' + x(c.id) + '\',\'' + x(c.nome) + '\')" title="Excluir">'
          + svgTrash() + '</button>'
      + '</div>'
    : '';

  var emailHtml = temEmail
    ? '<div class="email-wrap">'
        + '<a class="email-link" href="mailto:' + x(c.email) + '">'
          + svgMail()
          + x(c.email)
        + '</a>'
      + '</div>'
    : '';

  return '<div class="ri">'
    + adminBtns
    + '<div class="ri-top">'
      + '<span class="ri-num">' + x(c.ramal) + '</span>'
      + '<div class="ri-div"></div>'
      + '<div class="ri-nome-wrap">'
        + '<button class="name-btn' + (temEmail ? '' : ' no-email') + '" onclick="toggleEmail(this)">'
          + '<span class="nb-txt" title="' + x(c.nome) + '">' + x(c.nome) + '</span>'
          + (temEmail
              ? '<svg class="chev" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24"><polyline points="6 9 12 15 18 9"/></svg>'
              : '')
        + '</button>'
      + '</div>'
    + '</div>'
    + emailHtml
    + '</div>';
}

/* toggle e-mail */
function toggleEmail(btn) {
  if (btn.classList.contains('no-email')) return;

  var wrap = btn.closest('.ri').querySelector('.email-wrap');
  if (!wrap) return;

  var open = wrap.classList.toggle('open');
  btn.classList.toggle('open', open);
}


/* ============================================================
   MODAL DE CONTATO (add / edit)
   ============================================================ */

function preencherSelectDeptos(selecionado) {
  var sel = document.getElementById('c-depto');

  sel.innerHTML = deptos.map(function (d) {
    return '<option value="' + x(d.nome) + '"'
      + (d.nome === selecionado ? ' selected' : '')
      + '>' + x(d.nome) + '</option>';
  }).join('');
}

function abrirModalContato(id, deptoPadrao) {
  var c = id ? contatos.find(function (ct) { return ct.id === id; }) : null;

  document.getElementById('mc-title').textContent = c ? 'Editar Ramal' : 'Novo Ramal';

  V('c-id',    c ? c.id          : '');
  V('c-ramal', c ? c.ramal       : '');
  V('c-nome',  c ? c.nome        : '');
  V('c-email', c ? (c.email||'') : '');

  preencherSelectDeptos(c ? c.depto : (deptoPadrao || (deptos[0] && deptos[0].nome) || ''));
  err('contato-err', '');
  abrir('ov-contato');
  setTimeout(function () { document.getElementById('c-ramal').focus(); }, 100);
}

async function salvarContato() {
  var id    = G('c-id');
  var depto = G('c-depto');
  var ramal = G('c-ramal').trim();
  var nome  = G('c-nome').trim();
  var email = G('c-email').trim();

  if (!ramal || !nome || !depto) {
    err('contato-err', 'Preencha departamento, ramal e nome');
    return;
  }

  try {
    var endpoint = id ? '/api/contatos/' + id : '/api/contatos';
    var method   = id ? 'PUT' : 'POST';

    await api(endpoint, method, { depto: depto, ramal: ramal, nome: nome, email: email });
    fechar('ov-contato');
    await carregarContatos();
    toast(id ? 'Ramal atualizado!' : 'Ramal adicionado!', 'green');
  } catch (e) {
    err('contato-err', e.message || 'Erro ao salvar');
  }
}

async function excluirContato(id, nome) {
  if (!confirm('Excluir o ramal de "' + nome + '"?')) return;

  try {
    await api('/api/contatos/' + id, 'DELETE');
    await carregarContatos();
    toast('Ramal removido');
  } catch (e) {
    toast(e.message || 'Erro ao excluir', 'red');
  }
}


/* ============================================================
   PAINEL ADMIN — DEPARTAMENTOS
   ============================================================ */

function renderDeptListAdmin() {
  var contsPorDepto = {};
  contatos.forEach(function (c) {
    contsPorDepto[c.depto] = (contsPorDepto[c.depto] || 0) + 1;
  });

  document.getElementById('dept-list-admin').innerHTML = deptos.map(function (d) {
    var n = contsPorDepto[d.nome] || 0;

    return '<div class="dept-row-admin" id="drow-' + d.id + '">'
      + '<span class="dept-label">' + x(d.nome) + '</span>'
      + '<span class="dept-count-sm">' + n + ' ramal' + (n !== 1 ? 'is' : '') + '</span>'
      + '<div class="dept-actions">'
        + '<button class="btn btn-xs btn-outline" onclick="iniciarEdicaoDepto(' + d.id + ',\'' + x(d.nome) + '\')">Renomear</button>'
        + '<button class="btn btn-xs btn-danger" onclick="excluirDepto(' + d.id + ',\'' + x(d.nome) + '\',' + n + ')"'
          + (n > 0 ? ' disabled title="Remova os ramais antes"' : '') + '>Excluir</button>'
      + '</div>'
      + '<div class="dept-inline-edit">'
        + '<input type="text" id="dedit-' + d.id + '" value="' + x(d.nome) + '"'
          + ' onkeydown="if(event.key===\'Enter\') confirmarEdicaoDepto(' + d.id + ')"/>'
        + '<button class="btn btn-xs btn-primary" onclick="confirmarEdicaoDepto(' + d.id + ')">OK</button>'
        + '<button class="btn btn-xs btn-outline" onclick="cancelarEdicaoDepto(' + d.id + ')">✕</button>'
      + '</div>'
    + '</div>';
  }).join('');
}

function iniciarEdicaoDepto(id) {
  document.getElementById('drow-' + id).classList.add('editing');
  document.getElementById('dedit-' + id).focus();
}

function cancelarEdicaoDepto(id) {
  document.getElementById('drow-' + id).classList.remove('editing');
}

async function confirmarEdicaoDepto(id) {
  var nome = document.getElementById('dedit-' + id).value.trim();
  if (!nome) return;

  try {
    deptos = await api('/api/departamentos/' + id, 'PUT', { nome: nome });
    await carregarContatos();
    toast('Departamento renomeado!', 'green');
  } catch (e) {
    toast(e.message || 'Erro ao renomear', 'red');
  }
}

async function adicionarDepto() {
  var nome = document.getElementById('new-dept-inp').value.trim();
  if (!nome) { err('dept-err', 'Digite o nome'); return; }

  try {
    deptos = await api('/api/departamentos', 'POST', { nome: nome });
    document.getElementById('new-dept-inp').value = '';
    err('dept-err', '');
    renderDeptListAdmin();
    renderGrid();
    toast('Departamento adicionado!', 'green');
  } catch (e) {
    err('dept-err', e.message || 'Erro');
  }
}

async function excluirDepto(id, nome, n) {
  if (n > 0) { toast('Remova os ramais antes de excluir o departamento.', 'yellow'); return; }
  if (!confirm('Excluir o departamento "' + nome + '"?')) return;

  try {
    deptos = await api('/api/departamentos/' + id, 'DELETE');
    await carregarContatos();
    toast('Departamento removido');
  } catch (e) {
    toast(e.message || 'Erro ao excluir', 'red');
  }
}


/* ============================================================
   BOTÃO TI — link externo
   ============================================================ */

async function carregarTiLink() {
  try {
    var d   = await api('/api/ti-link');
    var btn = document.getElementById('btn-ti');

    if (d.url && d.url.trim()) {
      btn.href             = d.url.trim();
      btn.style.display    = '';
    } else {
      btn.style.display    = 'none';
    }

    /* preenche o campo no painel admin */
    var inp = document.getElementById('ti-url');
    if (inp) inp.value = d.url || '';

  } catch { /* silencioso */ }
}

async function salvarTiLink() {
  var tiUrl = document.getElementById('ti-url').value.trim();

  try {
    await api('/api/ti-link', 'PUT', { url: tiUrl });
    await carregarTiLink();
    err('ti-err', '');
    toast('Link do botão TI salvo!', 'green');
  } catch (e) {
    err('ti-err', e.message || 'Erro ao salvar');
  }
}


/* ============================================================
   PAINEL ADMIN — ALTERAR SENHA
   ============================================================ */

async function alterarSenha() {
  var atual = G('s-atual');
  var nova  = G('s-nova');
  var conf  = G('s-conf');

  if (!atual || !nova)  { err('senha-err', 'Preencha todos os campos'); return; }
  if (nova !== conf)    { err('senha-err', 'As senhas não coincidem');  return; }
  if (nova.length < 4)  { err('senha-err', 'Mínimo de 4 caracteres');  return; }

  try {
    await api('/api/admin/senha', 'POST', { senhaAtual: atual, novaSenha: nova });
    V('s-atual', ''); V('s-nova', ''); V('s-conf', '');
    err('senha-err', '');
    toast('Senha alterada com sucesso!', 'green');
  } catch (e) {
    err('senha-err', e.message || 'Erro ao alterar senha');
  }
}


/* ============================================================
   ABAS DO PAINEL
   ============================================================ */

function abaPanel(btn, secId) {
  document.querySelectorAll('.ptab').forEach(function (b) { b.classList.remove('active'); });
  document.querySelectorAll('.panel-section').forEach(function (s) { s.classList.remove('show'); });
  btn.classList.add('active');
  document.getElementById(secId).classList.add('show');
}


/* ============================================================
   BUSCA
   ============================================================ */

document.getElementById('search').addEventListener('input', function () {
  filtro = this.value;
  renderGrid();
});


/* ============================================================
   ATALHOS DE TECLADO
   ============================================================ */

document.addEventListener('keydown', function (e) {
  if (e.key === 'Escape') {
    fechar('ov-login');
    fechar('ov-contato');
  }

  if (e.key === 'Enter' && document.getElementById('ov-login').classList.contains('show')) {
    fazerLogin();
  }

  if (e.key === 'Enter' && document.getElementById('ov-contato').classList.contains('show')) {
    salvarContato();
  }
});


/* ============================================================
   HELPERS — DOM
   ============================================================ */

function G(id)    { return document.getElementById(id).value; }
function V(id, v) { document.getElementById(id).value = v; }

function abrir(id) { document.getElementById(id).classList.add('show'); }
function fechar(id) { document.getElementById(id).classList.remove('show'); }

function ovClose(e, id) { if (e.target.id === id) fechar(id); }

function err(id, msg) {
  var el = document.getElementById(id);
  el.textContent = msg;
  el.classList.toggle('show', !!msg);
}

function toast(msg, color) {
  var bColors = {
    green:  'rgba(52,  211, 153, .4)',
    red:    'rgba(248, 113, 113, .4)',
    yellow: 'rgba(251, 191,  36, .4)',
  };

  var el = document.createElement('div');
  el.className = 'toast';
  if (bColors[color]) el.style.borderColor = bColors[color];
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(function () { el.remove(); }, 3000);
}

/* escape HTML */
function x(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}


/* ============================================================
   HELPERS — SVG ICONS
   ============================================================ */

function svgPlus() {
  return '<svg width="11" height="11" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24">'
    + '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>';
}

function svgEdit() {
  return '<svg width="10" height="10" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24">'
    + '<path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>'
    + '<path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>';
}

function svgTrash() {
  return '<svg width="10" height="10" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24">'
    + '<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/>'
    + '<path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4h6v2"/></svg>';
}

function svgMail() {
  return '<svg width="10" height="10" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">'
    + '<rect x="2" y="4" width="20" height="16" rx="2"/><polyline points="2,4 12,13 22,4"/></svg>';
}


/* ============================================================
   START
   ============================================================ */

init();
