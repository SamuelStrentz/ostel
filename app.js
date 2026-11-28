/* ============================================================
   Ostel — entrées, sorties et charges communes
   Données : localStorage (mode local) ou Firestore (mode partagé)
   ============================================================ */

import { firebaseConfig, FOYER_ID } from './firebase-config.js';

const LOCAL_KEY = 'ostel-v2';
const V1_KEY = 'ostel-v1';
const SEG_KEY = 'ostel-segment';
const FIREBASE_VERSION = '10.14.1';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const uid = () => 'x' + Math.random().toString(36).slice(2, 10);
const DEL = Symbol('suppression');

const EUR = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', minimumFractionDigits: 0, maximumFractionDigits: 2 });
const eur = (n) => EUR.format(Math.round(n * 100) / 100);
const signed = (n) => (n > 0.004 ? '+' : n < -0.004 ? '−' : '') + EUR.format(Math.abs(Math.round(n * 100) / 100));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const str = (v) => (typeof v === 'string' ? v : v == null ? '' : String(v));

function num(v) {
  if (typeof v === 'number') return isFinite(v) ? v : 0;
  const n = parseFloat(String(v ?? '').replace(/\s/g, '').replace(',', '.'));
  return isFinite(n) ? n : 0;
}
const amountText = (n) => (n ? String(Math.round(n * 100) / 100).replace('.', ',') : '');
const clone = (v) => (v === DEL ? DEL : v === undefined ? null : JSON.parse(JSON.stringify(v)));

/* ---------- Mois ---------- */

const ymOf = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
function ymDate(ym) { const [y, m] = ym.split('-').map(Number); return new Date(y, m - 1, 1); }
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const ymLabel = (ym) => cap(new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' }).format(ymDate(ym)));
const ymMonth = (ym) => new Intl.DateTimeFormat('fr-FR', { month: 'long' }).format(ymDate(ym));
const deMois = (ym) => (/^[aeiouo]/i.test(ymMonth(ym)) ? "d'" : 'de ') + ymMonth(ym);

/* ---------- État ---------- */

function defaultState() {
  const base = [
    ['Loyer', 1100], ['Électricité & gaz', 90], ['Eau', 50], ['Internet', 60],
    ['Croquettes du chien', 60], ['YouTube Premium Duo', 20], ['Assurance habitation', 30],
    ['Assurance voiture', 80], ['Courses', 400],
  ];
  const ids = base.map(() => uid());
  const expenses = Object.fromEntries(base.map(([label, amount], i) => [ids[i], { label, amount, payers: ['a', 'b'], order: i }]));
  return {
    version: 2,
    month: ymOf(),
    people: { a: 'Samuel', b: 'Noémie' },
    incomes: {
      [uid()]: { label: 'Salaire', amount: 0, payers: ['a'], salary: true, order: 0 },
      [uid()]: { label: 'Salaire', amount: 0, payers: ['b'], salary: true, order: 1 },
    },
    expenses,
    accounts: {
      [uid()]: { name: 'Compte joint 1', split: 60, items: ids.slice(0, 8), order: 0 },
      [uid()]: { name: 'Compte joint 2', split: 50, items: [ids[8]], order: 1 },
    },
    history: {},
  };
}

// Reprise des données du lot 1 (listes) vers le format du lot 2 (tables par identifiant)
function fromV1(s) {
  const d = defaultState();
  const expenses = {};
  (s.expenses || []).forEach((e, i) => { if (e && e.id) expenses[e.id] = { label: e.label, amount: e.amount, payers: e.payers, order: i }; });
  const accounts = {};
  (s.accounts || []).forEach((a, i) => { if (a && a.id) accounts[a.id] = { name: a.name, split: a.split, items: a.items, order: i }; });
  return normalize({ ...d, people: s.people || d.people, expenses, accounts });
}

const payersOf = (p) => [...new Set((Array.isArray(p) ? p : []).filter((x) => x === 'a' || x === 'b'))].sort();

function normalize(s) {
  const o = {
    version: 2,
    month: typeof s?.month === 'string' && /^\d{4}-\d{2}$/.test(s.month) ? s.month : ymOf(),
    people: { a: str(s?.people?.a), b: str(s?.people?.b) },
    incomes: {}, expenses: {}, accounts: {}, history: {},
  };
  for (const [id, e] of Object.entries(s?.expenses || {})) {
    if (e && typeof e === 'object') o.expenses[id] = { label: str(e.label), amount: num(e.amount), payers: payersOf(e.payers), order: num(e.order) };
  }
  for (const [id, e] of Object.entries(s?.incomes || {})) {
    if (e && typeof e === 'object') o.incomes[id] = { label: str(e.label), amount: num(e.amount), payers: payersOf(e.payers), salary: !!e.salary, order: num(e.order) };
  }
  const used = new Set();
  for (const [id, a] of Object.entries(s?.accounts || {})) {
    if (!a || typeof a !== 'object') continue;
    const items = (Array.isArray(a.items) ? a.items : []).filter((x) => o.expenses[x] && !used.has(x) && used.add(x));
    o.accounts[id] = { name: str(a.name), split: Math.min(100, Math.max(0, Math.round(num(a.split)))), items, order: num(a.order) };
  }
  for (const [ym, h] of Object.entries(s?.history || {})) {
    if (/^\d{4}-\d{2}$/.test(ym) && h && typeof h === 'object') o.history[ym] = { a: num(h.a), b: num(h.b) };
  }
  return o;
}

function loadLocal() {
  try {
    const s = JSON.parse(localStorage.getItem(LOCAL_KEY));
    if (s && s.version === 2) return normalize(s);
  } catch (e) { /* illisible */ }
  try {
    const v1 = JSON.parse(localStorage.getItem(V1_KEY));
    if (v1 && Array.isArray(v1.expenses)) return fromV1(v1);
  } catch (e) { /* illisible */ }
  return defaultState();
}

function saveLocal() {
  try { localStorage.setItem(LOCAL_KEY, JSON.stringify(state)); } catch (e) { /* stockage indisponible */ }
}

let state = loadLocal();
let remote = null;          // connecteur Firestore une fois connecté
let ready = !firebaseConfig; // en mode partagé : vrai après le premier instantané serveur
const openAccounts = new Set();

/* ---------- Modifications : un même « patch » sert en local et dans Firestore ---------- */

function setIn(obj, keys, val) {
  let o = obj;
  for (let i = 0; i < keys.length - 1; i++) {
    if (typeof o[keys[i]] !== 'object' || o[keys[i]] === null) o[keys[i]] = {};
    o = o[keys[i]];
  }
  const last = keys[keys.length - 1];
  if (val === DEL) delete o[last]; else o[last] = clone(val);
}
function applyPatch(obj, p) { for (const [k, v] of Object.entries(p)) setIn(obj, k.split('.'), v); }

function patch(p, { lists = false } = {}) {
  applyPatch(state, p);
  saveLocal();
  if (remote) remote.push(p);
  renderHome();
  renderHistory();
  renderTotals();
  if (lists) renderLists();
}

/* ---------- Lecture ---------- */

const sorted = (obj) => Object.entries(obj).sort((x, y) => x[1].order - y[1].order).map(([id, v]) => ({ id, ...v }));
const nextOrder = (obj) => Object.values(obj).reduce((m, v) => Math.max(m, v.order), -1) + 1;
const nm = (p) => state.people[p].trim() || (p === 'a' ? 'Personne 1' : 'Personne 2');
const accName = (a) => a.name.trim() || 'Compte sans nom';
function accountOf(expId) {
  for (const [id, a] of Object.entries(state.accounts)) if (a.items.includes(expId)) return { id, ...a };
  return null;
}

/* ---------- Calcul ---------- */

function expenseShare(id, e, p) {
  if (!e.payers.includes(p)) return 0;
  if (e.payers.length === 1) return num(e.amount);
  const acc = accountOf(id);
  const r = acc ? acc.split / 100 : 0.5;
  return num(e.amount) * (p === 'a' ? r : 1 - r);
}
const incomeShare = (i, p) => (i.payers.includes(p) ? num(i.amount) / i.payers.length : 0);

function compute() {
  const r = { a: { in: 0, out: 0, lines: [] }, b: { in: 0, out: 0, lines: [] } };
  const accounts = sorted(state.accounts);
  const direct = Object.entries(state.expenses).filter(([id]) => !accountOf(id));
  for (const p of ['a', 'b']) {
    for (const acc of accounts) {
      const v = acc.items.reduce((t, id) => t + (state.expenses[id] ? expenseShare(id, state.expenses[id], p) : 0), 0);
      if (v > 0.004) r[p].lines.push({ name: accName(acc), value: v });
      r[p].out += v;
    }
    const d = direct.reduce((t, [id, e]) => t + expenseShare(id, e, p), 0);
    if (d > 0.004) r[p].lines.push({ name: 'Payé en direct', value: d });
    r[p].out += d;
    r[p].in = Object.values(state.incomes).reduce((t, i) => t + incomeShare(i, p), 0);
  }
  r.in = r.a.in + r.b.in;
  r.out = r.a.out + r.b.out;
  return r;
}

function salarySums() {
  const s = { a: 0, b: 0 };
  for (const i of Object.values(state.incomes)) if (i.salary) { s.a += incomeShare(i, 'a'); s.b += incomeShare(i, 'b'); }
  return { a: Math.round(s.a * 100) / 100, b: Math.round(s.b * 100) / 100 };
}
const historyPatch = () => ({ [`history.${state.month}`]: salarySums() });

/* ---------- Rendu : accueil ---------- */

function renderHome() {
  const r = compute();
  const solde = r.in - r.out;
  $('#home-month').textContent = `Solde ${deMois(state.month)}`;
  const big = $('#home-solde');
  big.textContent = r.in > 0 ? signed(solde) : eur(0);
  big.classList.toggle('neg', r.in > 0 && solde < 0);
  $('#home-in').textContent = r.in > 0 ? eur(r.in) : 'à renseigner';
  $('#home-out').textContent = eur(r.out);
  const ratio = r.in > 0 ? Math.min(100, (r.out / r.in) * 100) : 0;
  $('#flow-fill').style.width = ratio + '%';
  $('.flow-bar').classList.toggle('over', r.in > 0 && r.out > r.in);

  for (const p of ['a', 'b']) {
    const x = r[p];
    const lines = x.lines.length
      ? `<ul>${x.lines.map((l) => `<li><span>${esc(l.name)}</span><span>${eur(l.value)}</span></li>`).join('')}</ul>`
      : '<div class="empty">Rien à virer</div>';
    const reste = x.in - x.out;
    $(`#card-${p}`).innerHTML = `
      <div class="who">${esc(nm(p))}</div>
      <div class="v-label">À virer</div>
      <div class="amount">${eur(x.out)}</div>
      ${lines}
      <div class="v-foot">
        <div class="in"><span>Entrées</span><b>${x.in > 0 ? eur(x.in) : '—'}</b></div>
        <div><span>Reste</span><b class="${x.in > 0 && reste < 0 ? 'neg' : ''}">${x.in > 0 ? signed(reste) : '—'}</b></div>
      </div>`;
  }

  const accHtml = sorted(state.accounts).map((acc) => {
    const items = acc.items.map((id) => state.expenses[id]).filter(Boolean);
    const total = items.reduce((t, e) => t + (e.payers.length ? num(e.amount) : 0), 0);
    const n = items.length;
    return `<div class="acc-row">
      <div style="min-width:0">
        <div class="name">${esc(accName(acc))}</div>
        <div class="meta">${n} poste${n > 1 ? 's' : ''} · ${acc.split} / ${100 - acc.split}</div>
      </div>
      <div class="val">${eur(total)}</div>
    </div>`;
  }).join('');
  $('#home-accounts').innerHTML = accHtml || '<div class="acc-empty">Aucun compte. Ajoute-en un dans le profil.</div>';

  const unpaid = Object.values(state.expenses).filter((e) => !e.payers.length && num(e.amount) > 0).length;
  const notice = $('#home-notice');
  notice.hidden = !unpaid;
  if (unpaid) notice.textContent = `${unpaid} sortie${unpaid > 1 ? 's' : ''} sans payeur, non comptée${unpaid > 1 ? 's' : ''}. Choisis une pastille dans Postes.`;
}

/* ---------- Rendu : historique ---------- */

function renderHistory() {
  const months = new Set(Object.keys(state.history));
  months.add(state.month);
  const list = [...months].sort().reverse();
  const val = (ym) => (ym === state.month ? salarySums() : state.history[ym] || { a: 0, b: 0 });
  const max = Math.max(1, ...list.map((ym) => { const h = val(ym); return h.a + h.b; }));

  const rows = list.map((ym, i) => {
    const h = val(ym);
    const total = h.a + h.b;
    const prev = list[i + 1] ? val(list[i + 1]) : null;
    const prevTotal = prev ? prev.a + prev.b : 0;
    let delta = '';
    if (total > 0 && prevTotal > 0) {
      const d = ((total - prevTotal) / prevTotal) * 100;
      const r = Math.round(d * 10) / 10;
      delta = `<span class="h-delta ${r > 0 ? 'up' : r < 0 ? 'down' : ''}">${r > 0 ? '+' : r < 0 ? '−' : ''}${String(Math.abs(r)).replace('.', ',')} %</span>`;
    }
    return `<div class="h-row">
      <div class="h-top">
        <span class="h-month">${esc(ymLabel(ym))}${ym === state.month ? '<small>en cours</small>' : ''}</span>
        <span class="h-total ${total > 0 ? '' : 'none'}">${total > 0 ? eur(total) : 'Non renseigné'}</span>
      </div>
      ${total > 0 ? `<div class="h-bar"><span class="ha" style="width:${(h.a / max) * 100}%"></span><span class="hb" style="width:${(h.b / max) * 100}%"></span></div>
      <div class="h-sub"><span><i class="pin a"></i>${esc(nm('a'))} ${eur(h.a)}</span><span><i class="pin b"></i>${esc(nm('b'))} ${eur(h.b)}</span>${delta}</div>` : ''}
    </div>`;
  }).join('');
  $('#history-list').innerHTML = `<h3>Historique des salaires</h3>${rows}`;
}

/* ---------- Rendu : postes ---------- */

const payState = (x) => (x.payers.length === 2 ? 'both' : x.payers[0] || 'none');
const payCaption = (st, kind) => ({ a: nm('a'), b: nm('b'), both: kind === 'in' ? 'Commun' : 'Tous les deux', none: 'Personne' }[st]);
const ICON_X = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>';

function cardHtml(kind, x) {
  const st = payState(x);
  const isIn = kind === 'in';
  let right;
  if (isIn) {
    right = `<button type="button" class="chip ${x.salary ? 'on' : ''}" aria-pressed="${x.salary}">Salaire mensuel</button>`;
  } else {
    const acc = accountOf(x.id);
    right = `<span class="tag ${acc ? '' : 'none'}">${esc(acc ? accName(acc) : 'Aucun compte')}</span>`;
  }
  const todo = isIn && x.salary && !x.amount;
  return `<div class="ex ${isIn ? 'income' : ''}" data-id="${esc(x.id)}" data-kind="${kind}">
    <div class="ex-top">
      <input class="ex-label" type="text" value="${esc(x.label)}" placeholder="${isIn ? 'Nom de l\'entrée' : 'Nom du poste'}" aria-label="Nom" autocomplete="off">
      <label class="ex-amount-wrap">
        <input class="ex-amount ${todo ? 'todo' : ''}" type="text" inputmode="decimal" value="${esc(amountText(x.amount))}" placeholder="${todo ? 'à saisir' : '0'}" aria-label="Montant mensuel">
        <span>€</span>
      </label>
    </div>
    <div class="ex-bottom">
      <div class="payers" data-state="${st}">
        <button type="button" class="dot a" data-p="a" aria-label="${esc(nm('a'))}"></button>
        <button type="button" class="dot b" data-p="b" aria-label="${esc(nm('b'))}"></button>
        <span class="pay-cap">${esc(payCaption(st, kind))}</span>
      </div>
      ${right}
      <button type="button" class="icon-btn ex-del" aria-label="Supprimer">${ICON_X}</button>
    </div>
  </div>`;
}

function renderIncomes() { $('#income-list').innerHTML = sorted(state.incomes).map((x) => cardHtml('in', x)).join(''); }
function renderExpenses() { $('#expense-list').innerHTML = sorted(state.expenses).map((x) => cardHtml('out', x)).join(''); }

function renderTotals() {
  const sum = (o) => Object.values(o).reduce((t, x) => t + num(x.amount), 0);
  $('#seg-in').textContent = eur(sum(state.incomes));
  $('#seg-out').textContent = eur(sum(state.expenses));
  $('#postes-month').textContent = ymLabel(state.month);
}

/* ---------- Rendu : profil ---------- */

function accountHtml(acc) {
  const checks = sorted(state.expenses).map((e) => {
    const other = accountOf(e.id);
    const inThis = other && other.id === acc.id;
    const hint = other && !inThis ? `<small>dans ${esc(accName(other))}</small>` : '';
    return `<label class="check">
      <input type="checkbox" class="acc-item" value="${esc(e.id)}" ${inThis ? 'checked' : ''}>
      <span class="lbl">${esc(e.label.trim() || 'Sans nom')}${hint}</span>
      <span class="amt">${eur(num(e.amount))}</span>
    </label>`;
  }).join('');
  return `<div class="acc" data-id="${esc(acc.id)}">
    <div class="acc-head">
      <input class="acc-name" type="text" value="${esc(acc.name)}" placeholder="Nom du compte" aria-label="Nom du compte" autocomplete="off">
      <button type="button" class="icon-btn acc-del" aria-label="Supprimer le compte">${ICON_X}</button>
    </div>
    <div class="split">
      <div class="split-labels"><span class="la">${esc(nm('a'))} ${acc.split} %</span><span class="lb">${100 - acc.split} % ${esc(nm('b'))}</span></div>
      <input type="range" class="acc-split" min="0" max="100" step="5" value="${acc.split}" style="--p:${acc.split}%" aria-label="Répartition">
    </div>
    <details ${openAccounts.has(acc.id) ? 'open' : ''}>
      <summary><span>Sorties à virer sur ce compte · <b>${acc.items.length}</b></span></summary>
      <div class="checks">${checks || '<div class="check">Aucune sortie pour l\'instant.</div>'}</div>
    </details>
  </div>`;
}

function renderAccounts() {
  const list = $('#account-list');
  list.innerHTML = sorted(state.accounts).map(accountHtml).join('');
  $$('details', list).forEach((d) => {
    const id = d.closest('.acc').dataset.id;
    d.addEventListener('toggle', () => (d.open ? openAccounts.add(id) : openAccounts.delete(id)));
  });
}

function renderNames() {
  if (document.activeElement !== $('#name-a')) $('#name-a').value = state.people.a;
  if (document.activeElement !== $('#name-b')) $('#name-b').value = state.people.b;
}

// Ne pas redessiner une liste pendant qu'on y tape : on attend la fin de la saisie
let listsDirty = false;
const editing = () => {
  const el = document.activeElement;
  return el && el.matches('input') && el.closest('#income-list, #expense-list, #account-list');
};
function renderLists() {
  if (editing()) { listsDirty = true; return; }
  listsDirty = false;
  renderIncomes();
  renderExpenses();
  renderAccounts();
}
document.addEventListener('focusout', () => setTimeout(() => { if (listsDirty && !editing()) renderLists(); }, 0));

function renderAll() {
  renderNames();
  renderLists();
  renderTotals();
  renderHome();
  renderHistory();
  renderCloud();
}

/* ---------- Événements : entrées et sorties ---------- */

function bindList(listEl, kind) {
  const coll = kind === 'in' ? 'incomes' : 'expenses';

  listEl.addEventListener('input', (ev) => {
    const card = ev.target.closest('.ex');
    if (!card || !state[coll][card.dataset.id]) return;
    const id = card.dataset.id;
    if (ev.target.classList.contains('ex-label')) patch({ [`${coll}.${id}.label`]: ev.target.value });
    if (ev.target.classList.contains('ex-amount')) {
      const p = { [`${coll}.${id}.amount`]: num(ev.target.value) };
      if (kind === 'in' && state.incomes[id].salary) { applyPatch(state, p); Object.assign(p, historyPatch()); }
      patch(p);
    }
  });

  listEl.addEventListener('change', (ev) => {
    const card = ev.target.closest('.ex');
    if (!card) return;
    const x = state[coll][card.dataset.id];
    if (x && ev.target.classList.contains('ex-amount')) {
      ev.target.value = amountText(x.amount);
      ev.target.classList.toggle('todo', kind === 'in' && x.salary && !x.amount);
    }
    if (kind === 'out') renderAccounts();
  });

  listEl.addEventListener('click', (ev) => {
    const card = ev.target.closest('.ex');
    if (!card) return;
    const id = card.dataset.id;
    const x = state[coll][id];
    if (!x) return;

    const dot = ev.target.closest('.dot');
    if (dot) {
      const p = dot.dataset.p;
      const payers = x.payers.includes(p) ? x.payers.filter((y) => y !== p) : [...x.payers, p].sort();
      const pp = { [`${coll}.${id}.payers`]: payers };
      if (kind === 'in' && x.salary) { applyPatch(state, pp); Object.assign(pp, historyPatch()); }
      patch(pp);
      const st = payState(state[coll][id]);
      const box = card.querySelector('.payers');
      box.dataset.state = st;
      box.querySelector('.pay-cap').textContent = payCaption(st, kind);
      return;
    }

    const chip = ev.target.closest('.chip');
    if (chip) {
      const pp = { [`incomes.${id}.salary`]: !x.salary };
      applyPatch(state, pp);
      Object.assign(pp, historyPatch());
      patch(pp);
      chip.classList.toggle('on', state.incomes[id].salary);
      chip.setAttribute('aria-pressed', state.incomes[id].salary);
      return;
    }

    if (ev.target.closest('.ex-del')) {
      if (!confirm(`Supprimer « ${x.label.trim() || (kind === 'in' ? 'cette entrée' : 'ce poste')} » ?`)) return;
      const pp = { [`${coll}.${id}`]: DEL };
      if (kind === 'out') {
        const acc = accountOf(id);
        if (acc) pp[`accounts.${acc.id}.items`] = acc.items.filter((y) => y !== id);
      }
      if (kind === 'in' && x.salary) { applyPatch(state, pp); Object.assign(pp, historyPatch()); }
      patch(pp, { lists: true });
    }
  });
}
bindList($('#income-list'), 'in');
bindList($('#expense-list'), 'out');

function addItem(kind) {
  const coll = kind === 'in' ? 'incomes' : 'expenses';
  const id = uid();
  const item = kind === 'in'
    ? { label: '', amount: 0, payers: ['a'], salary: false, order: nextOrder(state.incomes) }
    : { label: '', amount: 0, payers: ['a', 'b'], order: nextOrder(state.expenses) };
  patch({ [`${coll}.${id}`]: item }, { lists: true });
  const input = $(`.ex[data-id="${id}"] .ex-label`);
  if (input) { input.focus(); input.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
}
$('#add-income').addEventListener('click', () => addItem('in'));
$('#add-expense').addEventListener('click', () => addItem('out'));

/* Segmentation Entrées / Sorties */
function setSegment(seg) {
  $$('.segment button').forEach((b) => b.classList.toggle('active', b.dataset.seg === seg));
  $$('.pane').forEach((p) => (p.hidden = p.dataset.pane !== seg));
  try { localStorage.setItem(SEG_KEY, seg); } catch (e) { /* rien */ }
}
$$('.segment button').forEach((b) => b.addEventListener('click', () => setSegment(b.dataset.seg)));
setSegment((() => { try { return localStorage.getItem(SEG_KEY) || 'in'; } catch (e) { return 'in'; } })());

/* ---------- Événements : profil ---------- */

for (const p of ['a', 'b']) {
  $(`#name-${p}`).addEventListener('input', (ev) => {
    patch({ [`people.${p}`]: ev.target.value });
    renderLists();
  });
}

const accList = $('#account-list');

accList.addEventListener('input', (ev) => {
  const card = ev.target.closest('.acc');
  const acc = card && state.accounts[card.dataset.id];
  if (!acc) return;
  const id = card.dataset.id;
  if (ev.target.classList.contains('acc-name')) patch({ [`accounts.${id}.name`]: ev.target.value });
  if (ev.target.classList.contains('acc-split')) {
    const v = Math.round(num(ev.target.value));
    patch({ [`accounts.${id}.split`]: v });
    ev.target.style.setProperty('--p', v + '%');
    card.querySelector('.la').textContent = `${nm('a')} ${v} %`;
    card.querySelector('.lb').textContent = `${100 - v} % ${nm('b')}`;
  }
});

accList.addEventListener('change', (ev) => {
  const card = ev.target.closest('.acc');
  const acc = card && state.accounts[card.dataset.id];
  if (!acc) return;
  if (ev.target.classList.contains('acc-name')) { renderExpenses(); renderAccounts(); return; }
  if (ev.target.classList.contains('acc-item')) {
    const expId = ev.target.value;
    const pp = {};
    for (const [aid, a] of Object.entries(state.accounts)) {
      if (aid !== card.dataset.id && a.items.includes(expId)) pp[`accounts.${aid}.items`] = a.items.filter((x) => x !== expId);
    }
    const mine = acc.items.filter((x) => x !== expId);
    if (ev.target.checked) mine.push(expId);
    pp[`accounts.${card.dataset.id}.items`] = mine;
    patch(pp);
    renderAccounts();
    renderExpenses();
  }
});

accList.addEventListener('click', (ev) => {
  if (!ev.target.closest('.acc-del')) return;
  const id = ev.target.closest('.acc').dataset.id;
  const acc = state.accounts[id];
  if (!acc) return;
  if (!confirm(`Supprimer « ${accName(acc)} » ? Ses sorties resteront dans la liste.`)) return;
  openAccounts.delete(id);
  patch({ [`accounts.${id}`]: DEL }, { lists: true });
});

$('#add-account').addEventListener('click', () => {
  const id = uid();
  openAccounts.add(id);
  patch({ [`accounts.${id}`]: { name: `Compte joint ${Object.keys(state.accounts).length + 1}`, split: 50, items: [], order: nextOrder(state.accounts) } }, { lists: true });
  const input = $(`.acc[data-id="${id}"] .acc-name`);
  if (input) { input.focus(); input.select(); input.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
});

/* ---------- Sauvegarde / restauration ---------- */

function replaceAll(next) {
  state = normalize(next);
  saveLocal();
  if (remote) remote.setAll(state);
  renderAll();
}

$('#export-data').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `ostel-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

$('#import-data').addEventListener('change', (ev) => {
  const file = ev.target.files && ev.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const s = JSON.parse(reader.result);
      let next;
      if (s && s.version === 2) next = s;
      else if (s && Array.isArray(s.expenses)) next = fromV1(s);
      else throw new Error('format');
      const who = remote ? ' Les deux téléphones seront mis à jour.' : '';
      if (confirm(`Remplacer les données actuelles par cette sauvegarde ?${who}`)) replaceAll(next);
    } catch (e) {
      alert('Ce fichier n\'est pas une sauvegarde Ostel valide.');
    } finally {
      ev.target.value = '';
    }
  };
  reader.readAsText(file);
});

$('#reset-data').addEventListener('click', () => {
  const who = remote ? ' Les données seront aussi effacées sur l\'autre téléphone.' : '';
  if (!confirm(`Revenir aux valeurs de départ ? Toutes les modifications seront perdues.${who}`)) return;
  openAccounts.clear();
  replaceAll(defaultState());
});

/* ---------- Début de mois : historique, remise à zéro, rappel ---------- */

function checkRollover() {
  if (!ready) return;
  const now = ymOf();
  if (state.month === now) return;
  const pp = {};
  const sums = salarySums();
  if (sums.a + sums.b > 0) pp[`history.${state.month}`] = sums; // on fige le mois qui se termine
  pp.month = now;
  if (state.history[now]) pp[`history.${now}`] = DEL;
  for (const [id, i] of Object.entries(state.incomes)) if (i.salary) pp[`incomes.${id}.amount`] = 0;
  patch(pp, { lists: true });
}

const reminderKey = () => `ostel-rappel-${state.month}`;

function maybeRemind() {
  if (!ready || !$('#auth').hidden) return;
  const salaries = sorted(state.incomes).filter((i) => i.salary);
  if (!salaries.length || salaries.every((i) => i.amount > 0)) return;
  try { if (localStorage.getItem(reminderKey())) return; } catch (e) { /* rien */ }
  openReminder(salaries);
}

function openReminder(salaries) {
  $('#modal-title').textContent = `Nouveau mois : ${ymMonth(state.month)}`;
  $('#modal-text').textContent = `Renseignez vos salaires ${deMois(state.month)}. Ils rejoindront l'historique.`;
  $('#modal-fields').innerHTML = salaries.map((i) => {
    const who = i.payers.length === 1 ? i.payers[0] : null;
    const label = i.label.trim() || 'Salaire';
    const owner = who ? nm(who) : 'Commun';
    return `<label class="modal-field" data-id="${esc(i.id)}">
      ${who ? `<span class="pin ${who}"></span>` : ''}
      <span class="lbl">${esc(label)} · ${esc(owner)}</span>
      <input type="text" inputmode="decimal" value="${esc(amountText(i.amount))}" placeholder="0">
      <span class="e">€</span>
    </label>`;
  }).join('');
  $('#modal').hidden = false;
}

function closeReminder() {
  try { localStorage.setItem(reminderKey(), '1'); } catch (e) { /* rien */ }
  $('#modal').hidden = true;
}

$('#modal-later').addEventListener('click', closeReminder);
$('#modal-save').addEventListener('click', () => {
  const pp = {};
  $$('.modal-field').forEach((f) => {
    if (state.incomes[f.dataset.id]) pp[`incomes.${f.dataset.id}.amount`] = num($('input', f).value);
  });
  applyPatch(state, pp);
  Object.assign(pp, historyPatch());
  patch(pp, { lists: true });
  closeReminder();
});

/* ---------- Languette historique ---------- */

const sheet = $('#sheet');
const handle = $('#sheet-handle');
const backdrop = $('#sheet-backdrop');

function setSheet(open) {
  sheet.classList.toggle('open', open);
  backdrop.classList.toggle('show', open);
  handle.setAttribute('aria-label', open ? 'Fermer l\'historique' : 'Ouvrir l\'historique');
  sheet.style.transform = '';
}

let drag = null;
handle.addEventListener('pointerdown', (ev) => {
  drag = { y: ev.clientY, moved: 0, open: sheet.classList.contains('open'), h: sheet.offsetHeight };
  sheet.classList.add('dragging');
  handle.setPointerCapture(ev.pointerId);
});
handle.addEventListener('pointermove', (ev) => {
  if (!drag) return;
  drag.moved = ev.clientY - drag.y;
  const peek = 30;
  const base = drag.open ? 0 : drag.h - peek;
  const y = Math.min(drag.h - peek, Math.max(0, base + drag.moved));
  sheet.style.transform = `translateY(${y}px)`;
});
function endDrag() {
  if (!drag) return;
  sheet.classList.remove('dragging');
  const { moved, open } = drag;
  drag = null;
  if (Math.abs(moved) < 6) setSheet(!open);          // simple appui
  else setSheet(open ? moved < 60 : moved < -40);    // glissé
}
handle.addEventListener('pointerup', endDrag);
handle.addEventListener('pointercancel', endDrag);
handle.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); setSheet(!sheet.classList.contains('open')); } });
backdrop.addEventListener('click', () => setSheet(false));

/* ---------- Navigation par swipe ---------- */

const pager = $('#pager');
const tabs = $$('.tabs button');
let current = 1;

function setActive(i) {
  current = i;
  document.body.dataset.screen = i;
  tabs.forEach((b, k) => b.classList.toggle('active', k === i));
  if (i !== 1) setSheet(false);
}
function go(i, smooth = true) {
  const left = i * pager.clientWidth;
  if (smooth) pager.scrollTo({ left, behavior: 'smooth' }); else pager.scrollLeft = left;
  setActive(i);
}
pager.addEventListener('scroll', () => {
  const i = Math.round(pager.scrollLeft / pager.clientWidth);
  if (i !== current && i >= 0 && i <= 2) setActive(i);
}, { passive: true });
tabs.forEach((b) => b.addEventListener('click', () => {
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  go(Number(b.dataset.go));
}));
window.addEventListener('resize', () => go(current, false));

/* ---------- Synchronisation : affichage ---------- */

let syncState = { mode: firebaseConfig ? 'cloud' : 'local', status: 'offline', user: null };

function setSync(status) {
  syncState.status = status;
  const el = $('#sync');
  if (syncState.mode !== 'cloud' || !syncState.user) { el.hidden = true; return; }
  el.hidden = false;
  el.dataset.state = status;
  el.textContent = { ok: 'Synchronisé', pending: 'Envoi…', offline: 'Hors ligne', error: 'Erreur' }[status];
  renderCloud();
}

function renderCloud() {
  const box = $('#cloud-box');
  if (syncState.mode === 'local') {
    box.innerHTML = `<div class="cloud-line">Mode local<small>Firebase n'est pas configuré : les données restent sur ce téléphone.</small></div>`;
    $('#foot-note').textContent = 'Les données restent sur ce téléphone. Rien n\'est envoyé en ligne.';
    return;
  }
  const u = syncState.user;
  const label = { ok: 'Synchronisé', pending: 'Envoi en cours…', offline: 'Hors ligne : les modifications partiront au retour du réseau', error: 'Erreur de synchronisation' }[syncState.status];
  box.innerHTML = `
    <div class="cloud-line">${esc(label)}<small>${u ? 'Connecté : ' + esc(u.email || 'compte Google') : ''}</small></div>
    <button type="button" class="row-btn danger" id="sign-out">Se déconnecter</button>`;
  $('#foot-note').textContent = 'Données partagées entre vos téléphones via Firebase.';
  const so = $('#sign-out');
  if (so && remote) so.addEventListener('click', () => { if (confirm('Se déconnecter de ce téléphone ?')) remote.signOut(); });
}

/* ---------- Firebase : connexion et synchronisation ---------- */

function authMsg(text, ok = false) {
  const m = $('#auth-msg');
  m.hidden = !text;
  m.textContent = text || '';
  m.classList.toggle('ok', ok);
}

const AUTH_ERRORS = {
  'auth/invalid-credential': 'Adresse ou mot de passe incorrect.',
  'auth/wrong-password': 'Mot de passe incorrect.',
  'auth/user-not-found': 'Aucun compte avec cette adresse. Utilise « Créer le compte ».',
  'auth/email-already-in-use': 'Ce compte existe déjà : connecte-toi.',
  'auth/weak-password': 'Mot de passe trop court (6 caractères minimum).',
  'auth/invalid-email': 'Adresse e-mail invalide.',
  'auth/too-many-requests': 'Trop de tentatives. Réessaie dans quelques minutes.',
  'auth/network-request-failed': 'Pas de connexion internet.',
  'auth/popup-closed-by-user': 'Connexion annulée.',
  'auth/unauthorized-domain': 'Ce domaine n\'est pas autorisé dans Firebase (Authentication → Paramètres → Domaines autorisés).',
};
const authError = (e) => AUTH_ERRORS[e && e.code] || `Erreur : ${(e && (e.code || e.message)) || 'inconnue'}`;

async function initRemote() {
  const base = `https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}/`;
  let A, F, S;
  try {
    [A, F, S] = await Promise.all([import(base + 'firebase-app.js'), import(base + 'firebase-auth.js'), import(base + 'firebase-firestore.js')]);
  } catch (e) {
    // hors ligne au tout premier lancement : on reste en local en attendant
    $('#auth').hidden = false;
    authMsg('Impossible de charger Firebase. Vérifie ta connexion puis relance l\'appli.');
    return;
  }

  const app = A.initializeApp(firebaseConfig);
  const auth = F.getAuth(app);
  auth.languageCode = 'fr';
  let db;
  try { db = S.initializeFirestore(app, { localCache: S.persistentLocalCache() }); } catch (e) { db = S.getFirestore(app); }
  const ref = S.doc(db, 'foyers', FOYER_ID);

  let pending = {};
  let timer = null;
  let unsub = null;

  const toFirestore = (v) => (v === DEL ? S.deleteField() : v);

  function flush() {
    clearTimeout(timer);
    timer = null;
    const p = pending;
    pending = {};
    const args = [];
    for (const [k, v] of Object.entries(p)) args.push(new S.FieldPath(...k.split('.')), toFirestore(v));
    if (!args.length) return;
    setSync('pending');
    S.updateDoc(ref, ...args).catch((e) => { console.error(e); setSync('error'); });
  }

  remote = {
    push(p) {
      for (const [k, v] of Object.entries(p)) {
        for (const pk of Object.keys(pending)) if (pk.startsWith(k + '.')) delete pending[pk];
        const anc = Object.keys(pending).find((pk) => k.startsWith(pk + '.'));
        if (anc && pending[anc] !== DEL && typeof pending[anc] === 'object') setIn(pending[anc], k.slice(anc.length + 1).split('.'), v);
        else pending[k] = clone(v);
      }
      clearTimeout(timer);
      timer = setTimeout(flush, 350);
    },
    setAll(s) {
      pending = {};
      clearTimeout(timer);
      setSync('pending');
      S.setDoc(ref, JSON.parse(JSON.stringify(s))).catch((e) => { console.error(e); setSync('error'); });
    },
    flush,
    signOut() {
      flush();
      if (unsub) unsub();
      F.signOut(auth);
    },
  };

  addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); else { checkRollover(); maybeRemind(); } });
  addEventListener('online', () => setSync(syncState.status === 'offline' ? 'ok' : syncState.status));
  addEventListener('offline', () => setSync('offline'));

  function startSync() {
    if (unsub) unsub();
    ready = false;
    unsub = S.onSnapshot(ref, { includeMetadataChanges: true }, (snap) => {
      if (!snap.exists()) {
        if (snap.metadata.fromCache) return; // on attend la réponse du serveur
        // Premier téléphone connecté : on crée le foyer avec les données de ce téléphone
        S.setDoc(ref, JSON.parse(JSON.stringify(state))).catch((e) => { console.error(e); setSync('error'); });
        return;
      }
      state = normalize(snap.data());
      applyPatch(state, pending); // garder les saisies pas encore envoyées
      saveLocal();
      setSync(snap.metadata.hasPendingWrites ? 'pending' : snap.metadata.fromCache && !navigator.onLine ? 'offline' : 'ok');
      renderAll();
      if (!snap.metadata.fromCache && !ready) {
        ready = true;
        checkRollover();
        maybeRemind();
      }
    }, (err) => {
      console.error(err);
      if (err.code === 'permission-denied') {
        showAuth('denied');
        authMsg(`Le compte ${auth.currentUser && auth.currentUser.email ? auth.currentUser.email + ' ' : ''}n'a pas accès au foyer. Vérifie l'adresse dans les règles Firestore.`);
      } else setSync('error');
    });
  }

  function showAuth(mode) {
    $('#auth').hidden = false;
    $('#auth-main').hidden = mode === 'verify';
    $('#auth-verify').hidden = mode !== 'verify' && mode !== 'denied';
    $('#auth-verified').hidden = mode !== 'verify';
    $('#auth-resend').hidden = mode !== 'verify';
    $('#auth-sub').textContent = mode === 'verify'
      ? 'Un lien de validation a été envoyé à ton adresse. Clique dessus, puis reviens ici.'
      : 'Connecte-toi pour retrouver les données du foyer sur tous vos téléphones.';
  }

  F.onAuthStateChanged(auth, (user) => {
    syncState.user = user;
    if (!user) {
      if (unsub) { unsub(); unsub = null; }
      remote && (pending = {});
      showAuth('login');
      setSync('offline');
      return;
    }
    const passwordOnly = user.providerData.every((p) => p.providerId === 'password');
    if (passwordOnly && !user.emailVerified) {
      showAuth('verify');
      return;
    }
    $('#auth').hidden = true;
    authMsg('');
    setSync(navigator.onLine ? 'pending' : 'offline');
    startSync();
  });

  F.getRedirectResult(auth).catch((e) => authMsg(authError(e)));

  $('#auth-google').addEventListener('click', async () => {
    authMsg('');
    const provider = new F.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    try {
      await F.signInWithPopup(auth, provider);
    } catch (e) {
      if (['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment', 'auth/cancelled-popup-request'].includes(e.code)) {
        F.signInWithRedirect(auth, provider);
      } else authMsg(authError(e));
    }
  });

  $('#auth-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    authMsg('');
    try { await F.signInWithEmailAndPassword(auth, $('#auth-email').value.trim(), $('#auth-pass').value); }
    catch (e) { authMsg(authError(e)); }
  });

  $('#auth-create').addEventListener('click', async () => {
    authMsg('');
    const email = $('#auth-email').value.trim();
    const pass = $('#auth-pass').value;
    if (!email || pass.length < 6) { authMsg('Saisis l\'adresse et un mot de passe de 6 caractères minimum.'); return; }
    try {
      const cred = await F.createUserWithEmailAndPassword(auth, email, pass);
      await F.sendEmailVerification(cred.user);
      authMsg('Compte créé. Valide ton adresse avec le lien reçu par e-mail.', true);
    } catch (e) { authMsg(authError(e)); }
  });

  $('#auth-forgot').addEventListener('click', async () => {
    const email = $('#auth-email').value.trim();
    if (!email) { authMsg('Saisis d\'abord ton adresse e-mail.'); return; }
    try { await F.sendPasswordResetEmail(auth, email); authMsg('E-mail de réinitialisation envoyé.', true); }
    catch (e) { authMsg(authError(e)); }
  });

  $('#auth-verified').addEventListener('click', async () => {
    if (!auth.currentUser) return;
    await auth.currentUser.reload();
    await auth.currentUser.getIdToken(true);
    if (auth.currentUser.emailVerified) {
      $('#auth').hidden = true;
      authMsg('');
      syncState.user = auth.currentUser;
      startSync();
    } else authMsg('L\'adresse n\'est pas encore validée. Vérifie tes e-mails (et les spams).');
  });
  $('#auth-resend').addEventListener('click', async () => {
    try { await F.sendEmailVerification(auth.currentUser); authMsg('E-mail renvoyé.', true); }
    catch (e) { authMsg(authError(e)); }
  });
  $('#auth-out').addEventListener('click', () => { authMsg(''); F.signOut(auth); });
}

/* ---------- Démarrage ---------- */

renderAll();
requestAnimationFrame(() => go(1, false));

if (firebaseConfig) {
  initRemote();
} else {
  checkRollover();
  maybeRemind();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { checkRollover(); maybeRemind(); } });
}

if ('serviceWorker' in navigator) {
  addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}
