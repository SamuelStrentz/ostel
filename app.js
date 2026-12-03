/* ============================================================
   Ostel — entrées, sorties, épargne et charges communes
   Données : localStorage (mode local) ou Firestore (mode partagé)
   ============================================================ */

import { firebaseConfig, FOYER_ID } from './firebase-config.js';
import { pdfText, parsePayslip } from './paie.js';

const LOCAL_KEY = 'ostel-v2';
const V1_KEY = 'ostel-v1';
const SEG_KEY = 'ostel-segment';
const VIEW_KEY = 'ostel-vue';
const FIREBASE_VERSION = '10.14.1';
const APP_VERSION = 'lot 12';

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
const lsGet = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* stockage indisponible */ } };

/* ---------- Mois ----------
   state.month = mois du budget (on vit en novembre)
   les salaires saisis sont les paies du mois précédent (octobre) */

const ymOf = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
function ymDate(ym) { const [y, m] = ym.split('-').map(Number); return new Date(y, m - 1, 1); }
const ymPrev = (ym) => { const d = ymDate(ym); d.setMonth(d.getMonth() - 1); return ymOf(d); };
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const ymLabel = (ym) => cap(new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' }).format(ymDate(ym)));
const ymMonth = (ym) => new Intl.DateTimeFormat('fr-FR', { month: 'long' }).format(ymDate(ym));
const deMois = (ym) => (/^[aeiou]/i.test(ymMonth(ym)) ? "d'" : 'de ') + ymMonth(ym);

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
    fiscalFormat: 2,
    mode: 'couple',
    month: ymOf(),
    people: { a: 'Samuel', b: 'Noémie' },
    incomes: {
      [uid()]: { label: 'Salaire', amount: 0, payers: ['a'], salary: true, order: 0 },
      [uid()]: { label: 'Salaire', amount: 0, payers: ['b'], salary: true, order: 1 },
    },
    expenses,
    pots: {},
    accounts: {
      [uid()]: { name: 'Compte joint 1', split: 60, items: ids.slice(0, 8), order: 0 },
      [uid()]: { name: 'Compte joint 2', split: 50, items: [ids[8]], order: 1 },
    },
    history: {},
  };
}

// Nouveau foyer : mode célibataire par défaut
function starterState(a) {
  const base = [['Loyer', 0], ['Électricité & gaz', 0], ['Eau', 0], ['Internet', 0], ['Assurance habitation', 0], ['Courses', 0]];
  const ids = base.map(() => uid());
  return {
    version: 2,
    fiscalFormat: 2,
    mode: 'solo',
    month: ymOf(),
    people: { a: a || '', b: '' },
    incomes: { [uid()]: { label: 'Salaire', amount: 0, payers: ['a'], salary: true, order: 0 } },
    expenses: Object.fromEntries(base.map(([label, amount], i) => [ids[i], { label, amount, payers: ['a'], order: i }])),
    pots: {},
    accounts: { [uid()]: { name: 'Compte courant', split: 100, items: ids, order: 0 } },
    history: {},
  };
}

function fromV1(s) {
  const d = defaultState();
  const expenses = {};
  (s.expenses || []).forEach((e, i) => { if (e && e.id) expenses[e.id] = { label: e.label, amount: e.amount, payers: e.payers, order: i }; });
  const accounts = {};
  (s.accounts || []).forEach((a, i) => { if (a && a.id) accounts[a.id] = { name: a.name, split: a.split, items: a.items, order: i }; });
  return normalize({ ...d, people: s.people || d.people, expenses, accounts });
}

const payersOf = (p) => [...new Set((Array.isArray(p) ? p : []).filter((x) => x === 'a' || x === 'b'))].sort();
const item = (e) => ({ label: str(e.label), amount: num(e.amount), payers: payersOf(e.payers), order: num(e.order) });

function cleanMonths(src) {
  const out = {};
  for (const [ym, row] of Object.entries(src || {})) {
    if (!/^\d{4}-\d{2}$/.test(ym) || !row || typeof row !== 'object') continue;
    const r = {};
    for (const k of ['sb', 'bf', 'bv', 'net', 'ni', 'pas', 'nap']) if (row[k] != null && row[k] !== '') r[k] = num(row[k]);
    out[ym] = r;
  }
  return out;
}

function normalize(s) {
  const o = {
    version: 2,
    month: typeof s?.month === 'string' && /^\d{4}-\d{2}$/.test(s.month) ? s.month : ymOf(),
    fiscalFormat: s?.fiscalFormat === 2 ? 2 : 1,
    // Foyers créés avant le mode célibataire : en couple s'il y a un second prénom
    mode: s?.mode === 'solo' || s?.mode === 'couple' ? s.mode : str(s?.people?.b).trim() ? 'couple' : 'solo',
    people: { a: str(s?.people?.a), b: str(s?.people?.b) },
    incomes: {}, expenses: {}, pots: {}, accounts: {}, history: {}, fiscal: { a: {}, b: {} },
  };
  // Bulletins du lot 7 (dans le foyer) : repris dans le document privé de chacun
  for (const p of ['a', 'b']) o.fiscal[p] = cleanMonths(s?.fiscal?.[p]);
  for (const [id, e] of Object.entries(s?.expenses || {})) if (e && typeof e === 'object') o.expenses[id] = item(e);
  for (const [id, e] of Object.entries(s?.incomes || {})) if (e && typeof e === 'object') o.incomes[id] = { ...item(e), salary: !!e.salary };
  for (const [id, e] of Object.entries(s?.pots || {})) {
    if (e && typeof e === 'object' && (e.owner === 'a' || e.owner === 'b')) o.pots[id] = { label: str(e.label), owner: e.owner, amount: num(e.amount), order: num(e.order) };
  }
  // Reprise de l'épargne du lot 3 (postes partagés) en petits comptes personnels
  for (const [id, e] of Object.entries(s?.savings || {})) {
    if (!e || typeof e !== 'object') continue;
    const payers = payersOf(e.payers);
    const acc = Object.values(s.accounts || {}).find((a) => Array.isArray(a.items) && a.items.includes(id));
    const r = acc ? num(acc.split) / 100 : 0.5;
    for (const p of payers) {
      const pid = payers.length === 2 ? `${id}${p}` : id;
      if (o.pots[pid]) continue;
      const amount = payers.length === 2 ? num(e.amount) * (p === 'a' ? r : 1 - r) : num(e.amount);
      o.pots[pid] = { label: str(e.label), owner: p, amount: Math.round(amount * 100) / 100, order: num(e.order) };
    }
  }
  const used = new Set();
  for (const [id, a] of Object.entries(s?.accounts || {})) {
    if (!a || typeof a !== 'object') continue;
    const items = (Array.isArray(a.items) ? a.items : []).filter((x) => o.expenses[x] && !used.has(x) && used.add(x));
    o.accounts[id] = { name: str(a.name), split: Math.min(100, Math.max(0, Math.round(num(a.split)))), items, order: num(a.order) };
  }
  for (const [ym, h] of Object.entries(s?.history || {})) {
    if (!/^\d{4}-\d{2}$/.test(ym) || !h || typeof h !== 'object') continue;
    const pots = {};
    for (const [k, v] of Object.entries(h.pots || {})) pots[k] = num(v);
    o.history[ym] = { a: num(h.a), b: num(h.b), sa: num(h.sa), sb: num(h.sb), pots };
  }
  return o;
}

function loadLocal() {
  try { const s = JSON.parse(lsGet(LOCAL_KEY)); if (s && s.version === 2) return normalize(s); } catch (e) { /* illisible */ }
  try { const v1 = JSON.parse(lsGet(V1_KEY)); if (v1 && Array.isArray(v1.expenses)) return fromV1(v1); } catch (e) { /* illisible */ }
  return normalize(defaultState());
}
const saveLocal = () => lsSet(LOCAL_KEY, JSON.stringify(state));

const firstRun = !lsGet(LOCAL_KEY) && !lsGet(V1_KEY);
let state = loadLocal();
let remote = null;
let ready = !firebaseConfig;

// État d'affichage (propre à chaque téléphone, jamais synchronisé)
const openAccounts = new Set();
const openOthers = new Set();
const unlockedItems = new Set();
const unlockedAccounts = new Set();
let potsUnlocked = false;

/* ---------- Modifications ---------- */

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

const COLL = { in: 'incomes', out: 'expenses' };
const sorted = (obj) => Object.entries(obj).sort((x, y) => x[1].order - y[1].order).map(([id, v]) => ({ id, ...v }));
const nextOrder = (obj) => Object.values(obj).reduce((m, v) => Math.max(m, v.order), -1) + 1;
const nm = (p) => state.people[p].trim() || (p === 'a' ? 'Personne 1' : 'Personne 2');
const accName = (a) => a.name.trim() || 'Compte sans nom';
const virable = (id) => state.expenses[id];
const potsOf = (p) => sorted(state.pots).filter((x) => x.owner === p);
function accountOf(itemId) {
  for (const [id, a] of Object.entries(state.accounts)) if (a.items.includes(itemId)) return { id, ...a };
  return null;
}

/* ---------- Calcul ---------- */

const solo = () => state.mode === 'solo';

function share(id, x, p) {
  if (solo()) return p === 'a' ? num(x.amount) : 0;
  if (!x.payers.includes(p)) return 0;
  if (x.payers.length === 1) return num(x.amount);
  const acc = accountOf(id);
  const r = acc ? acc.split / 100 : 0.5;
  return num(x.amount) * (p === 'a' ? r : 1 - r);
}
const incomeShare = (i, p) => (solo() ? (p === 'a' ? num(i.amount) : 0) : i.payers.includes(p) ? num(i.amount) / i.payers.length : 0);

function compute() {
  const r = {};
  const accounts = sorted(state.accounts);
  const directOut = Object.entries(state.expenses).filter(([id]) => !accountOf(id));
  for (const p of ['a', 'b']) {
    const x = { in: 0, out: 0, sav: 0, lines: [] };
    for (const acc of accounts) {
      const v = acc.items.reduce((t, id) => t + (state.expenses[id] ? share(id, state.expenses[id], p) : 0), 0);
      if (v > 0.004) x.lines.push({ name: accName(acc), value: v });
      x.out += v;
    }
    const dOut = directOut.reduce((t, [id, e]) => t + share(id, e, p), 0);
    if (dOut > 0.004) x.lines.push({ name: 'Payé en direct', value: dOut });
    x.out += dOut;
    x.sav = Object.values(state.pots).reduce((t, k) => t + (k.owner === p && !(solo() && p === 'b') ? num(k.amount) : 0), 0);
    x.virer = x.out;
    x.in = Object.values(state.incomes).reduce((t, i) => t + incomeShare(i, p), 0);
    x.reste = x.in - x.out;            // paie − charges
    x.vivre = x.in - x.out - x.sav;    // paie − charges − épargne
    r[p] = x;
  }
  r.in = r.a.in + r.b.in;
  r.out = r.a.out + r.b.out;
  r.sav = r.a.sav + r.b.sav;
  return r;
}

const r2 = (n) => Math.round(n * 100) / 100;
// Photo du mois : paies (a, b), épargne par personne (sa, sb) et par petit compte (pots)
function monthSums() {
  const s = { a: 0, b: 0, sa: 0, sb: 0, pots: {} };
  for (const i of Object.values(state.incomes)) if (i.salary) { s.a += incomeShare(i, 'a'); s.b += incomeShare(i, 'b'); }
  for (const [id, k] of Object.entries(state.pots)) {
    const v = num(k.amount);
    if (k.owner === 'a') s.sa += v; else s.sb += v;
    if (v) s.pots[id] = r2(v);
  }
  return { a: r2(s.a), b: r2(s.b), sa: r2(s.sa), sb: r2(s.sb), pots: s.pots };
}
const salarySums = monthSums;
const historyPatch = () => ({ [`history.${state.month}`]: monthSums() });
const pastMonths = () => Object.keys(state.history).filter((ym) => ym < state.month);
const potCumul = (id) => pastMonths().reduce((t, ym) => t + num(state.history[ym].pots?.[id]), 0) + num(state.pots[id]?.amount);
const savCumul = (p) => pastMonths().reduce((t, ym) => t + num(state.history[ym][p === 'a' ? 'sa' : 'sb']), 0) + Object.values(state.pots).reduce((t, k) => t + (k.owner === p ? num(k.amount) : 0), 0);

/* ---------- Rendu : accueil ---------- */

let view = lsGet(VIEW_KEY) || 'foyer';

function setView(v) {
  if (!['a', 'b', 'foyer'].includes(v)) return;
  if (solo()) v = 'a';
  if (v !== view) potsUnlocked = false;
  view = v;
  lsSet(VIEW_KEY, v);
  $$('#s-home .home-tabs button').forEach((b) => b.classList.toggle('active', b.dataset.view === v));
  $('#view-foyer').hidden = v !== 'foyer';
  $('#view-person').hidden = v === 'foyer';
  renderHome();
}
$$('#s-home .home-tabs button').forEach((b) => b.addEventListener('click', () => setView(b.dataset.view)));

function renderHome() {
  document.body.classList.toggle('solo', solo());
  if (solo() && view !== 'a') {
    view = 'a';
    $('#view-foyer').hidden = true;
    $('#view-person').hidden = false;
  }
  const r = compute();
  $('#tab-a').textContent = nm('a');
  $('#tab-b').textContent = nm('b');
  if (view === 'foyer') renderFoyer(r); else renderPerson(r, view);
}

function renderFoyer(r) {
  const solde = r.in - r.out - r.sav;
  $('#home-month').textContent = `Solde ${deMois(state.month)}`;
  const big = $('#home-solde');
  big.textContent = r.in > 0 ? signed(solde) : eur(0);
  big.classList.toggle('neg', r.in > 0 && solde < 0);
  $('#home-in').textContent = r.in > 0 ? eur(r.in) : 'à saisir';
  $('#home-out').textContent = eur(r.out);
  $('#home-sav').textContent = eur(r.sav);
  const base = Math.max(r.in, r.out + r.sav, 1);
  $('#flow-out').style.width = (r.in > 0 ? (r.out / base) * 100 : 0) + '%';
  $('#flow-sav').style.width = (r.in > 0 ? (r.sav / base) * 100 : 0) + '%';
  $('.flow-bar').classList.toggle('over', r.in > 0 && r.out + r.sav > r.in);

  $('#mini-people').innerHTML = ['a', 'b'].map((p) => {
    const x = r[p];
    const known = x.in > 0;
    return `<div class="mini-col">
      <button type="button" class="mini ${p}" data-view="${p}">
        <span class="who">${esc(nm(p))}</span>
        <span class="lbl">Charges fixes</span>
        <span class="val">${eur(x.out)}</span>
      </button>
      <button type="button" class="mini-sav" data-view="${p}"><span>Épargne</span><b>${eur(x.sav)}</b></button>
      <button type="button" class="mini-vivre ${known && x.vivre < 0 ? 'neg' : ''}" data-view="${p}">
        <span>Reste à vivre</span><b>${known ? signed(x.vivre) : 'paie à saisir'}</b>
      </button>
    </div>`;
  }).join('');
  $('#fold-total').textContent = eur(r.out);

  const accHtml = sorted(state.accounts).map((acc) => {
    const items = acc.items.map(virable).filter(Boolean);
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

  const unpaid = solo() ? 0 : Object.values(state.expenses).filter((e) => !e.payers.length && num(e.amount) > 0).length;
  const notice = $('#home-notice');
  notice.hidden = !unpaid;
  if (unpaid) notice.textContent = `${unpaid} poste${unpaid > 1 ? 's' : ''} sans payeur, non compté${unpaid > 1 ? 's' : ''}. Choisis une pastille dans Postes.`;
}
$('#mini-people').addEventListener('click', (ev) => { const b = ev.target.closest('[data-view]'); if (b) setView(b.dataset.view); });

let personBuilt = null;
const LOCK_SMALL = (open) => `<button type="button" class="icon-btn lock-btn pots-lock ${open ? 'open' : ''}" aria-label="${open ? 'Verrouiller' : 'Modifier les épargnes'}">${open ? ICON_UNLOCK : ICON_LOCK}</button>`;

function buildPerson(p) {
  personBuilt = p;
  $('#view-person').innerHTML = `
    <article class="person solo ${p}">
      <div class="who" id="pv-name"></div>
      <div class="v-label" id="pv-label"></div>
      <div class="amount" id="pv-virer"></div>
      <div id="pv-lines"></div>
    </article>
    <div class="stats">
      <div class="stat in"><span>Entrées</span><b id="pv-in"></b></div>
      <div class="stat"><span>Reste</span><small class="hint-s">entrées − charges</small><b id="pv-reste"></b></div>
      <div class="stat vivre wide"><div><span>Reste après épargne</span><small>entrées − charges − épargne</small></div><b id="pv-vivre"></b></div>
      <div class="stat sav wide"><div><span id="pv-sav-label">Part d'épargne</span><small id="pv-cumul"></small></div><b id="pv-sav"></b></div>
    </div>
    <div class="sec-head"><h2 class="h">Mes épargnes</h2><span id="pv-lock"></span></div>
    <div class="pots" id="pv-pots"></div>
    <h2 class="h" id="pv-in-title"></h2>
    <div class="card rows" id="pv-incomes"></div>`;
}

function potHtml(k) {
  const dis = potsUnlocked ? '' : 'disabled';
  return `<div class="pot" data-id="${esc(k.id)}">
    <input class="pot-name" type="text" value="${esc(k.label)}" placeholder="Nom" aria-label="Nom de l'épargne" autocomplete="off" ${dis}>
    <label class="pot-amt"><input class="pot-amount" type="text" inputmode="decimal" value="${esc(amountText(k.amount))}" placeholder="0" aria-label="Montant ce mois-ci" ${dis}><span>€</span></label>
    <small class="pot-cumul">Cumul ${eur(potCumul(k.id))}</small>
    <button type="button" class="icon-btn pot-del" aria-label="Supprimer">${ICON_X}</button>
  </div>`;
}

function renderPots(p) {
  const box = $('#pv-pots');
  if (!box) return;
  box.classList.toggle('edit', potsUnlocked);
  const pots = potsOf(p);
  box.innerHTML = pots.map(potHtml).join('')
    + (potsUnlocked ? '<button type="button" class="pot-add">+ Nouvelle épargne</button>' : '')
    + (!pots.length && !potsUnlocked ? '<p class="pots-empty">Aucune épargne. Déverrouille le cadenas pour en créer une.</p>' : '');
  $('#pv-lock').innerHTML = LOCK_SMALL(potsUnlocked);
}

function renderPerson(r, p) {
  if (personBuilt !== p || !$('#pv-pots')) buildPerson(p);
  const x = r[p];
  $('#pv-name').textContent = nm(p);
  $('#pv-label').textContent = `Charges fixes à virer en ${ymMonth(state.month)}`;
  $('#pv-virer').textContent = eur(x.virer);
  $('#pv-lines').innerHTML = x.lines.length
    ? `<ul>${x.lines.map((l) => `<li><span>${esc(l.name)}</span><span>${eur(l.value)}</span></li>`).join('')}</ul>`
    : '<div class="empty">Rien à virer</div>';
  $('#pv-in').textContent = x.in > 0 ? eur(x.in) : '—';
  const reste = $('#pv-reste');
  reste.textContent = x.in > 0 ? signed(x.reste) : '—';
  reste.classList.toggle('neg', x.in > 0 && x.reste < 0);
  const vivre = $('#pv-vivre');
  vivre.textContent = x.in > 0 ? signed(x.vivre) : '—';
  vivre.classList.toggle('neg', x.in > 0 && x.vivre < 0);
  $('#pv-sav-label').textContent = `Part d'épargne · ${ymMonth(state.month)}`;
  $('#pv-sav').textContent = eur(x.sav);
  $('#pv-cumul').textContent = `Cumul depuis le début : ${eur(savCumul(p))}`;
  $('#pv-in-title').textContent = `Entrées de ${nm(p)}`;

  if (editingPots()) {
    // pendant la saisie : on met juste à jour les cumuls
    $$('#pv-pots .pot').forEach((el) => { const c = el.querySelector('.pot-cumul'); if (c && state.pots[el.dataset.id]) c.textContent = `Cumul ${eur(potCumul(el.dataset.id))}`; });
  } else renderPots(p);

  const incomes = sorted(state.incomes).filter((i) => i.payers.includes(p));
  $('#pv-incomes').innerHTML = incomes.length
    ? incomes.map((i) => {
      const common = i.payers.length === 2;
      const label = i.label.trim() || 'Entrée';
      const tag = i.salary ? `paie ${deMois(ymPrev(state.month))}` : common ? 'commun, 50 %' : '';
      const val = i.salary && !i.amount ? '<b style="color:#c58f2a">à saisir</b>' : `<b>${eur(incomeShare(i, p))}</b>`;
      return `<div class="row"><span>${esc(label)}${tag ? `<small>${esc(tag)}</small>` : ''}</span>${val}</div>`;
    }).join('')
    : '<div class="empty">Aucune entrée.</div>';
}

const editingPots = () => { const el = document.activeElement; return el && el.matches('input') && el.closest('#pv-pots'); };

const viewPerson = $('#view-person');
viewPerson.addEventListener('input', (ev) => {
  const el = ev.target.closest('.pot');
  if (!el || !state.pots[el.dataset.id]) return;
  const id = el.dataset.id;
  if (ev.target.classList.contains('pot-name')) patch({ [`pots.${id}.label`]: ev.target.value });
  if (ev.target.classList.contains('pot-amount')) {
    const pp = { [`pots.${id}.amount`]: num(ev.target.value) };
    applyPatch(state, pp);
    Object.assign(pp, historyPatch());
    patch(pp);
  }
});
viewPerson.addEventListener('change', (ev) => {
  const el = ev.target.closest('.pot');
  if (el && ev.target.classList.contains('pot-amount') && state.pots[el.dataset.id]) ev.target.value = amountText(state.pots[el.dataset.id].amount);
});
viewPerson.addEventListener('click', (ev) => {
  if (ev.target.closest('.pots-lock')) { potsUnlocked = !potsUnlocked; renderPots(view); return; }
  if (ev.target.closest('.pot-add')) {
    const id = uid();
    potsUnlocked = true;
    patch({ [`pots.${id}`]: { label: '', owner: view, amount: 0, order: nextOrder(state.pots) } });
    renderPots(view);
    const input = $(`.pot[data-id="${id}"] .pot-name`);
    if (input) { input.focus(); input.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
    return;
  }
  const del = ev.target.closest('.pot-del');
  if (del) {
    const id = del.closest('.pot').dataset.id;
    const k = state.pots[id];
    if (!k || !confirm(`Supprimer l'épargne « ${k.label.trim() || 'sans nom'} » ? Son historique reste dans les totaux.`)) return;
    const pp = { [`pots.${id}`]: DEL };
    applyPatch(state, pp);
    Object.assign(pp, historyPatch());
    patch(pp);
    renderPots(view);
    return;
  }
  const pot = ev.target.closest('.pot');
  if (pot && !potsUnlocked) pulseLock(viewPerson.querySelector('.sec-head'));
});

/* ---------- Rendu : historique des paies ---------- */

function renderHistory() {
  const months = new Set(Object.keys(state.history));
  months.add(state.month);
  const list = [...months].sort().reverse();
  const val = (ym) => (ym === state.month ? monthSums() : state.history[ym] || { a: 0, b: 0, sa: 0, sb: 0 });
  const max = Math.max(1, ...list.map((ym) => { const h = val(ym); return h.a + h.b; }));

  const rows = list.map((ym, i) => {
    const h = val(ym);
    const total = h.a + h.b;
    const prev = list[i + 1] ? val(list[i + 1]) : null;
    const prevTotal = prev ? prev.a + prev.b : 0;
    let delta = '';
    if (total > 0 && prevTotal > 0) {
      const r = Math.round(((total - prevTotal) / prevTotal) * 1000) / 10;
      delta = `<span class="h-delta ${r > 0 ? 'up' : r < 0 ? 'down' : ''}">${r > 0 ? '+' : r < 0 ? '−' : ''}${String(Math.abs(r)).replace('.', ',')} %</span>`;
    }
    const current = ym === state.month;
    return `<div class="h-row ${current ? 'current' : ''}">
      <div class="h-top">
        <span class="h-month">${esc(ymLabel(ymPrev(ym)))}<small class="for">pour ${esc(ymMonth(ym))}${current ? ' · en cours' : ''}</small></span>
        <span class="h-total ${total > 0 ? '' : 'none'}">${total > 0 ? eur(total) : 'Non renseigné'}</span>
      </div>
      ${total > 0 ? `<div class="h-bar"><span class="ha" style="width:${(h.a / max) * 100}%"></span><span class="hb" style="width:${(h.b / max) * 100}%"></span></div>
      <div class="h-sub"><span><i class="pin a"></i>${esc(nm('a'))} ${eur(h.a)}</span><span><i class="pin b"></i>${esc(nm('b'))} ${eur(h.b)}</span>${delta}</div>` : ''}
      ${num(h.sa) + num(h.sb) > 0 ? `<div class="h-sav"><span>Épargne ${esc(ymMonth(ym))}</span><span>${esc(nm('a'))} <b>${eur(num(h.sa))}</b></span><span>${esc(nm('b'))} <b>${eur(num(h.sb))}</b></span><span class="t"><b>${eur(num(h.sa) + num(h.sb))}</b></span></div>` : ''}
    </div>`;
  }).join('');
  $('#history-list').innerHTML = `<h3>Historique des paies et de l'épargne</h3>${rows}`;
}

/* ---------- Rendu : postes ---------- */

const payState = (x) => (x.payers.length === 2 ? 'both' : x.payers[0] || 'none');
const payCaption = (st, kind) => ({ a: nm('a'), b: nm('b'), both: kind === 'in' ? 'Commun' : 'Tous les deux', none: 'Personne' }[st]);
const ICON_X = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>';
const ICON_LOCK = '<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
const ICON_UNLOCK = '<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 7.6-1.7"/></svg>';
const lockBtn = (open, cls) => `<button type="button" class="icon-btn lock-btn ${cls} ${open ? 'open' : ''}" aria-label="${open ? 'Verrouiller' : 'Déverrouiller'}" aria-pressed="${open}">${open ? ICON_UNLOCK : ICON_LOCK}</button>`;

function cardHtml(kind, x) {
  const st = payState(x);
  const open = unlockedItems.has(x.id);
  const dis = open ? '' : 'disabled';
  let right;
  if (kind === 'in') {
    right = `<button type="button" class="chip ${x.salary ? 'on' : ''}" aria-pressed="${x.salary}" ${dis}>Salaire mensuel</button>`;
  } else {
    const acc = accountOf(x.id);
    right = `<span class="tag ${acc ? '' : 'none'}">${esc(acc ? accName(acc) : 'Aucun compte')}</span>`;
  }
  const todo = kind === 'in' && x.salary && !x.amount;
  const ph = { in: 'Nom de l\'entrée', out: 'Nom du poste', sav: 'Nom de l\'épargne' }[kind];
  return `<div class="ex ${kind === 'in' ? 'income' : kind === 'sav' ? 'saving' : ''} ${open ? '' : 'locked'}" data-id="${esc(x.id)}" data-kind="${kind}">
    <div class="ex-top">
      <input class="ex-label" type="text" value="${esc(x.label)}" placeholder="${ph}" aria-label="Nom" autocomplete="off" ${dis}>
      <label class="ex-amount-wrap">
        <input class="ex-amount ${todo ? 'todo' : ''}" type="text" inputmode="decimal" value="${esc(amountText(x.amount))}" placeholder="${todo ? 'à saisir' : '0'}" aria-label="Montant mensuel" ${dis}>
        <span>€</span>
      </label>
      ${lockBtn(open, 'ex-lock')}
    </div>
    <div class="ex-bottom">
      <div class="payers" data-state="${st}">
        <button type="button" class="dot a" data-p="a" aria-label="${esc(nm('a'))}" ${dis}></button>
        <button type="button" class="dot b" data-p="b" aria-label="${esc(nm('b'))}" ${dis}></button>
        <span class="pay-cap">${esc(payCaption(st, kind))}</span>
      </div>
      ${right}
      <button type="button" class="icon-btn ex-del" aria-label="Supprimer">${ICON_X}</button>
    </div>
  </div>`;
}

function renderItems(kind, el) {
  const items = sorted(state[COLL[kind]]);
  if (solo()) { $(el).innerHTML = items.map((x) => cardHtml(kind, x)).join(''); return; }
  const groups = [
    { key: 'both', title: kind === 'in' ? 'Communes' : 'Charges communes' },
    { key: 'b', title: nm('b') },
    { key: 'a', title: nm('a') },
    { key: 'none', title: 'Sans payeur' },
  ];
  $(el).innerHTML = groups.map((g) => {
    const list = items.filter((x) => payState(x) === g.key);
    if (!list.length) return '';
    const total = list.reduce((t, x) => t + num(x.amount), 0);
    return `<div class="group g-${g.key}"><div class="group-head"><span>${esc(g.title)}</span><b>${eur(total)}</b></div>${list.map((x) => cardHtml(kind, x)).join('')}</div>`;
  }).join('');
}

function renderTotals() {
  const sum = (o) => Object.values(o).reduce((t, x) => t + num(x.amount), 0);
  $('#seg-in').textContent = eur(sum(state.incomes));
  $('#seg-out').textContent = eur(sum(state.expenses));
  $('#postes-month').textContent = `${ymLabel(state.month)} · paies ${deMois(ymPrev(state.month))}`;
}

/* ---------- Rendu : profil ---------- */

function checkHtml(x, acc, locked) {
  const other = accountOf(x.id);
  const inThis = other && other.id === acc.id;
  const hint = other && !inThis ? `<small>dans ${esc(accName(other))}</small>` : '';
  const kind = '';
  return `<label class="check">
    <input type="checkbox" class="acc-item" value="${esc(x.id)}" ${inThis ? 'checked' : ''} ${locked ? 'disabled' : ''}>
    <span class="lbl">${esc(x.label.trim() || 'Sans nom')}${kind}${hint}</span>
    <span class="amt">${eur(num(x.amount))}</span>
  </label>`;
}

function accountHtml(acc) {
  const open = unlockedAccounts.has(acc.id);
  const all = sorted(state.expenses);
  const mine = acc.items.map((id) => { const x = virable(id); return x ? { id, ...x } : null; }).filter(Boolean);
  const others = all.filter((x) => !acc.items.includes(x.id));
  const dis = open ? '' : 'disabled';
  return `<div class="acc ${open ? '' : 'locked'}" data-id="${esc(acc.id)}">
    <div class="acc-head">
      <input class="acc-name" type="text" value="${esc(acc.name)}" placeholder="Nom du compte" aria-label="Nom du compte" autocomplete="off" ${dis}>
      <button type="button" class="icon-btn acc-del" aria-label="Supprimer le compte">${ICON_X}</button>
      ${lockBtn(open, 'acc-lock')}
    </div>
    <div class="split">
      <div class="split-labels"><span class="la">${esc(nm('a'))} ${acc.split} %</span><span class="lb">${100 - acc.split} % ${esc(nm('b'))}</span></div>
      <input type="range" class="acc-split" min="0" max="100" step="5" value="${acc.split}" style="--p:${acc.split}%" aria-label="Répartition" ${dis}>
    </div>
    <details class="main" ${openAccounts.has(acc.id) ? 'open' : ''}>
      <summary><span>Postes virés sur ce compte · <b>${mine.length}</b></span></summary>
      <div class="checks">
        ${mine.length ? mine.map((x) => checkHtml(x, acc, !open)).join('') : '<div class="checks-empty">Aucun poste pour l\'instant.</div>'}
        ${others.length ? `<details class="others" ${openOthers.has(acc.id) ? 'open' : ''}>
          <summary><span>Autres postes · ${others.length}</span></summary>
          ${others.map((x) => checkHtml(x, acc, !open)).join('')}
        </details>` : ''}
      </div>
    </details>
  </div>`;
}

function renderAccounts() {
  const list = $('#account-list');
  list.innerHTML = sorted(state.accounts).map(accountHtml).join('');
  $$('details', list).forEach((d) => {
    const id = d.closest('.acc').dataset.id;
    const set = d.classList.contains('others') ? openOthers : openAccounts;
    d.addEventListener('toggle', () => (d.open ? set.add(id) : set.delete(id)));
  });
}

function renderMode() {
  const couple = !solo();
  $('#mode-toggle').checked = couple;
  $('#mode-sub').textContent = couple ? `Budget à deux avec ${nm('b')}, comptes joints et répartition.` : 'Désactivé : budget pour toi seul.';
}

$('#mode-toggle').addEventListener('change', (ev) => {
  if (ev.target.checked) {
    const pp = { mode: 'couple' };
    const mineOnly = Object.entries(state.expenses).filter(([, e]) => e.payers.length === 1 && e.payers[0] === 'a');
    if (mineOnly.length && confirm(`Partager les ${mineOnly.length} charges existantes à deux (50 / 50) ? Tu pourras ajuster ensuite avec les pastilles et les pourcentages.`)) {
      for (const [id] of mineOnly) pp[`expenses.${id}.payers`] = ['a', 'b'];
      for (const [id, a] of Object.entries(state.accounts)) if (a.split === 100) pp[`accounts.${id}.split`] = 50;
    }
    if (!Object.values(state.incomes).some((i) => i.salary && i.payers.includes('b'))) {
      pp[`incomes.${uid()}`] = { label: 'Salaire', amount: 0, payers: ['b'], salary: true, order: nextOrder(state.incomes) };
    }
    patch(pp, { lists: true });
    renderAll();
    if (!state.people.b.trim()) { const n = $('#name-b'); n.focus(); toast('Indique le prénom de ton conjoint'); }
  } else {
    if (!confirm('Repasser en mode célibataire ? Les données du conjoint sont gardées mais masquées, et tout est compté pour toi seul.')) { ev.target.checked = true; return; }
    patch({ mode: 'solo' }, { lists: true });
    renderAll();
  }
});

function renderNames() {
  renderMode();
  if (document.activeElement !== $('#name-a')) $('#name-a').value = state.people.a;
  if (document.activeElement !== $('#name-b')) $('#name-b').value = state.people.b;
}

let listsDirty = false;
const editing = () => {
  const el = document.activeElement;
  return el && el.matches('input') && el.closest('#income-list, #expense-list, #account-list');
};
function renderLists() {
  if (editing()) { listsDirty = true; return; }
  listsDirty = false;
  renderItems('in', '#income-list');
  renderItems('out', '#expense-list');
  renderAccounts();
}
document.addEventListener('focusout', () => setTimeout(() => { if (listsDirty && !editing()) renderLists(); }, 0));

function renderAll() {
  if (typeof renderFiscal === 'function' && !$('#fiscal').hidden) renderFiscal();
  renderNames();
  renderLists();
  renderTotals();
  renderHome();
  renderHistory();
  renderCloud();
}

/* ---------- Événements : postes ---------- */

function pulseLock(card) {
  const b = card.querySelector('.lock-btn');
  if (!b) return;
  b.classList.remove('pulse');
  void b.offsetWidth;
  b.classList.add('pulse');
}

function bindList(listEl, kind) {
  const coll = COLL[kind];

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
    if (kind !== 'in') renderAccounts();
  });

  listEl.addEventListener('click', (ev) => {
    const card = ev.target.closest('.ex');
    if (!card) return;
    const id = card.dataset.id;
    const x = state[coll][id];
    if (!x) return;

    if (ev.target.closest('.lock-btn')) {
      if (unlockedItems.has(id)) unlockedItems.delete(id); else unlockedItems.add(id);
      const html = cardHtml(kind, { id, ...x });
      card.outerHTML = html;
      return;
    }
    if (!unlockedItems.has(id)) { pulseLock(card); return; }

    const dot = ev.target.closest('.dot');
    if (dot) {
      const p = dot.dataset.p;
      const payers = x.payers.includes(p) ? x.payers.filter((y) => y !== p) : [...x.payers, p].sort();
      const pp = { [`${coll}.${id}.payers`]: payers };
      if (kind === 'in' && x.salary) { applyPatch(state, pp); Object.assign(pp, historyPatch()); }
      patch(pp);
      renderItems(kind, kind === 'in' ? '#income-list' : '#expense-list');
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
      const what = { in: 'cette entrée', out: 'ce poste', sav: 'cette épargne' }[kind];
      if (!confirm(`Supprimer « ${x.label.trim() || what} » ?`)) return;
      const pp = { [`${coll}.${id}`]: DEL };
      const acc = accountOf(id);
      if (acc) pp[`accounts.${acc.id}.items`] = acc.items.filter((y) => y !== id);
      if (kind === 'in' && x.salary) { applyPatch(state, pp); Object.assign(pp, historyPatch()); }
      unlockedItems.delete(id);
      patch(pp, { lists: true });
    }
  });
}
bindList($('#income-list'), 'in');
bindList($('#expense-list'), 'out');

function addItem(kind) {
  const coll = COLL[kind];
  const id = uid();
  const base = { label: '', amount: 0, order: nextOrder(state[coll]) };
  const it = kind === 'in' ? { ...base, payers: ['a'], salary: false } : { ...base, payers: solo() ? ['a'] : ['a', 'b'] };
  unlockedItems.add(id);
  patch({ [`${coll}.${id}`]: it }, { lists: true });
  const input = $(`.ex[data-id="${id}"] .ex-label`);
  if (input) { input.focus(); input.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
}
$('#add-income').addEventListener('click', () => addItem('in'));
$('#add-expense').addEventListener('click', () => addItem('out'));

function setSegment(seg) {
  $$('.segment button').forEach((b) => b.classList.toggle('active', b.dataset.seg === seg));
  $$('.pane').forEach((p) => (p.hidden = p.dataset.pane !== seg));
  lsSet(SEG_KEY, seg);
}
$$('.segment button').forEach((b) => b.addEventListener('click', () => setSegment(b.dataset.seg)));
setSegment(['in', 'out'].includes(lsGet(SEG_KEY)) ? lsGet(SEG_KEY) : 'in');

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
  if (!acc || !unlockedAccounts.has(card.dataset.id)) return;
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
  if (!acc || !unlockedAccounts.has(card.dataset.id)) return;
  if (ev.target.classList.contains('acc-name')) { renderLists(); return; }
  if (ev.target.classList.contains('acc-item')) {
    const itemId = ev.target.value;
    const pp = {};
    for (const [aid, a] of Object.entries(state.accounts)) {
      if (aid !== card.dataset.id && a.items.includes(itemId)) pp[`accounts.${aid}.items`] = a.items.filter((x) => x !== itemId);
    }
    const mine = acc.items.filter((x) => x !== itemId);
    if (ev.target.checked) mine.push(itemId);
    pp[`accounts.${card.dataset.id}.items`] = mine;
    patch(pp);
    renderLists();
  }
});

accList.addEventListener('click', (ev) => {
  const card = ev.target.closest('.acc');
  if (!card) return;
  const id = card.dataset.id;
  const acc = state.accounts[id];
  if (!acc) return;

  if (ev.target.closest('.acc-lock')) {
    if (unlockedAccounts.has(id)) unlockedAccounts.delete(id); else unlockedAccounts.add(id);
    renderAccounts();
    return;
  }
  if (!unlockedAccounts.has(id) && ev.target.closest('.split, .acc-head, .check')) { pulseLock(card); return; }

  if (ev.target.closest('.acc-del')) {
    if (!confirm(`Supprimer « ${accName(acc)} » ? Ses postes resteront dans la liste.`)) return;
    openAccounts.delete(id);
    unlockedAccounts.delete(id);
    patch({ [`accounts.${id}`]: DEL }, { lists: true });
  }
});

$('#add-account').addEventListener('click', () => {
  const id = uid();
  openAccounts.add(id);
  unlockedAccounts.add(id);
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

function toast(text) {
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = text;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 2200);
}

/* ---------- Début de mois : historique, remise à zéro, rappel ---------- */

function checkRollover() {
  if (!ready) return;
  const now = ymOf();
  if (state.month === now) return;
  const pp = {};
  const sums = monthSums();
  if (sums.a + sums.b + sums.sa + sums.sb > 0) pp[`history.${state.month}`] = sums;
  pp.month = now;
  if (state.history[now]) pp[`history.${now}`] = DEL;
  for (const [id, i] of Object.entries(state.incomes)) if (i.salary) pp[`incomes.${id}.amount`] = 0;
  for (const id of Object.keys(state.pots)) pp[`pots.${id}.amount`] = 0;
  patch(pp, { lists: true });
}

const reminderKey = () => `ostel-rappel-${state.month}`;

function maybeRemind() {
  if (!ready || !$('#auth').hidden || !$('#tuto').hidden) return;
  const salaries = sorted(state.incomes).filter((i) => i.salary);
  if (!salaries.length || salaries.every((i) => i.amount > 0)) return;
  if (lsGet(reminderKey())) return;
  openReminder(salaries);
}

function openReminder(salaries) {
  const paie = ymPrev(state.month);
  $('#modal-title').textContent = `Nouveau mois : ${ymMonth(state.month)}`;
  $('#modal-text').textContent = `Renseignez vos paies ${deMois(paie)}, qui font vivre le foyer en ${ymMonth(state.month)}.`;
  $('#modal-text').textContent = solo()
    ? `Renseigne ta paie ${deMois(paie)}, qui te fait vivre en ${ymMonth(state.month)}.`
    : $('#modal-text').textContent;
  $('#modal-fields').innerHTML = salaries.map((i) => {
    const who = solo() ? 'a' : i.payers.length === 1 ? i.payers[0] : null;
    const owner = who ? nm(who) : 'Commun';
    return `<label class="modal-field" data-id="${esc(i.id)}">
      ${who ? `<span class="pin ${who}"></span>` : ''}
      <span class="lbl">${esc(i.label.trim() || 'Salaire')} · ${esc(owner)}</span>
      <input type="text" inputmode="decimal" value="${esc(amountText(i.amount))}" placeholder="0">
      <span class="e">€</span>
    </label>`;
  }).join('') + (Object.keys(state.pots).length ? `<div class="modal-sub">Épargne ${esc(deMois(state.month))}</div>` + (solo() ? ['a'] : ['a', 'b']).flatMap((p) => potsOf(p).map((k) => `<label class="modal-field sav" data-pot="${esc(k.id)}">
      <span class="pin ${p}"></span>
      <span class="lbl">${esc(k.label.trim() || 'Épargne')} · ${esc(nm(p))}</span>
      <input type="text" inputmode="decimal" value="${esc(amountText(k.amount))}" placeholder="0">
      <span class="e">€</span>
    </label>`)).join('') : '');
  $('#modal').hidden = false;
}

function closeReminder() {
  lsSet(reminderKey(), '1');
  $('#modal').hidden = true;
}
$('#modal-later').addEventListener('click', closeReminder);
$('#modal-save').addEventListener('click', () => {
  const pp = {};
  $$('.modal-field').forEach((f) => {
    if (f.dataset.id && state.incomes[f.dataset.id]) pp[`incomes.${f.dataset.id}.amount`] = num($('input', f).value);
    if (f.dataset.pot && state.pots[f.dataset.pot]) pp[`pots.${f.dataset.pot}.amount`] = num($('input', f).value);
  });
  applyPatch(state, pp);
  Object.assign(pp, historyPatch());
  patch(pp, { lists: true });
  closeReminder();
});

/* ---------- Notification du 1er du mois ---------- */

const notifSupport = () => 'Notification' in window && 'serviceWorker' in navigator;

async function periodicSupport() {
  try {
    const reg = await navigator.serviceWorker.ready;
    if (!('periodicSync' in reg)) return false;
    const st = await navigator.permissions.query({ name: 'periodic-background-sync' });
    return st.state === 'granted';
  } catch (e) { return false; }
}

async function renderNotif() {
  const box = $('#notif-box');
  if (!notifSupport()) {
    box.innerHTML = '<div class="cloud-line">Non disponible<small>Ce navigateur ne gère pas les notifications. La fenêtre de rappel s\'ouvrira quand même au premier lancement du mois.</small></div>';
    return;
  }
  const perm = Notification.permission;
  const periodic = perm === 'granted' && (await periodicSupport());
  let line;
  if (perm === 'denied') line = 'Notifications bloquées<small>Autorise-les dans les réglages du navigateur pour ce site.</small>';
  else if (perm === 'granted' && periodic) line = 'Rappel activé<small>Une notification le 1er du mois (ou dans les jours qui suivent si le téléphone était inactif).</small>';
  else if (perm === 'granted') line = 'Notifications autorisées<small>Le rappel en arrière-plan demande l\'appli installée sur l\'écran d\'accueil (Chrome Android). Sinon, la fenêtre de rappel s\'ouvre à l\'ouverture de l\'appli.</small>';
  else line = 'Rappel désactivé<small>Reçois une notification le 1er de chaque mois pour saisir les paies.</small>';
  box.innerHTML = `<div class="cloud-line">${line}</div>
    ${perm !== 'denied' ? `<button type="button" class="row-btn" id="notif-on">${perm === 'granted' ? 'Tester la notification' : 'Activer le rappel'}</button>` : ''}`;
  const btn = $('#notif-on');
  if (btn) btn.addEventListener('click', enableNotif);
}

async function enableNotif() {
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') { renderNotif(); return; }
  try {
    const reg = await navigator.serviceWorker.ready;
    if ('periodicSync' in reg) await reg.periodicSync.register('ostel-rappel', { minInterval: 12 * 60 * 60 * 1000 });
    await reg.showNotification('Ostel', {
      body: 'Rappel activé : on te préviendra le 1er de chaque mois pour saisir les paies.',
      icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', tag: 'ostel-test',
    });
  } catch (e) { /* synchro périodique indisponible : la fenêtre de rappel reste active */ }
  renderNotif();
}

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
  if (Math.abs(moved) < 6) setSheet(!open);
  else setSheet(open ? moved < 60 : moved < -40);
}
handle.addEventListener('pointerup', endDrag);
handle.addEventListener('pointercancel', endDrag);
handle.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); setSheet(!sheet.classList.contains('open')); } });
backdrop.addEventListener('click', () => setSheet(false));

/* ---------- Navigation par swipe ---------- */

const pager = $('#pager');
const tabs = $$('.tabs button');
let current = 1;

let relockTimer = null;
function relock() {
  // On reverrouille les écrans quittés (après stabilisation du swipe)
  if (current !== 0 && unlockedItems.size) { unlockedItems.clear(); renderLists(); }
  if (current !== 2 && unlockedAccounts.size) { unlockedAccounts.clear(); renderAccounts(); }
  if (current !== 1 && potsUnlocked) { potsUnlocked = false; if (view !== 'foyer') renderPots(view); }
}
function setActive(i) {
  if (i !== current) { clearTimeout(relockTimer); relockTimer = setTimeout(relock, 600); }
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
addEventListener('resize', () => go(current, false));

/* ---------- Synchronisation : affichage ---------- */

const syncState = { mode: firebaseConfig ? 'cloud' : 'local', status: 'offline', user: null, last: null };

function setSync(status) {
  syncState.status = status;
  if (status === 'ok') syncState.last = new Date();
  const el = $('#sync');
  if (syncState.mode !== 'cloud' || !syncState.user) { el.hidden = true; return; }
  el.hidden = false;
  el.dataset.state = status;
  el.textContent = { ok: 'Synchronisé', pending: 'Envoi…', offline: 'Hors ligne', error: 'Erreur' }[status];
  renderCloud();
}

const hhmm = (d) => d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

function renderCloud() {
  const box = $('#cloud-box');
  if (syncState.mode === 'local') {
    box.innerHTML = '<div class="cloud-line">Mode local<small>Firebase n\'est pas configuré : les données restent sur ce téléphone.</small></div>';
    $('#foot-note').textContent = `Les données restent sur ce téléphone. Rien n'est envoyé en ligne. · Ostel ${APP_VERSION}`;
    return;
  }
  const u = syncState.user;
  const label = { ok: 'Synchronisé', pending: 'Envoi en cours…', offline: 'Hors ligne : les modifications partiront au retour du réseau', error: 'Erreur de synchronisation' }[syncState.status];
  const last = syncState.last ? ` · dernière synchro à ${hhmm(syncState.last)}` : '';
  box.innerHTML = `
    <div class="cloud-line">${esc(label)}<small>${u ? 'Connecté : ' + esc(u.email || 'compte Google') : ''}${last}</small></div>
    <button type="button" class="row-btn" id="sync-now" ${u ? '' : 'disabled'}>Synchroniser maintenant</button>
    <button type="button" class="row-btn danger" id="sign-out">Se déconnecter</button>`;
  $('#foot-note').textContent = `Données partagées entre vos téléphones via Firebase. · Ostel ${APP_VERSION}`;
  $('#sync-now').addEventListener('click', async (ev) => {
    if (!remote) return;
    ev.target.disabled = true;
    ev.target.textContent = 'Synchronisation…';
    try { await remote.syncNow(); toast(`Synchronisé à ${hhmm(new Date())}`); }
    catch (e) { toast(navigator.onLine ? 'Échec de la synchronisation' : 'Pas de connexion internet'); renderCloud(); }
  });
  $('#sign-out').addEventListener('click', () => { if (remote && confirm('Se déconnecter de ce téléphone ?')) remote.signOut(); });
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
  'auth/operation-not-allowed': 'Ce mode de connexion n\'est pas activé dans Firebase (Authentication → Mode de connexion).',
};
const authError = (e) => AUTH_ERRORS[e && e.code] || `Erreur : ${(e && (e.code || e.message)) || 'inconnue'}`;

async function initRemote() {
  const base = `https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}/`;
  let A, F, S;
  try {
    [A, F, S] = await Promise.all([import(base + 'firebase-app.js'), import(base + 'firebase-auth.js'), import(base + 'firebase-firestore.js')]);
  } catch (e) {
    $('#auth').hidden = false;
    authMsg('Impossible de charger Firebase. Vérifie ta connexion puis relance l\'appli.');
    return;
  }

  const app = A.initializeApp(firebaseConfig);
  const auth = F.getAuth(app);
  auth.languageCode = 'fr';
  let db;
  try { db = S.initializeFirestore(app, { localCache: S.persistentLocalCache() }); } catch (e) { db = S.getFirestore(app); }
  const foyers = S.collection(db, 'foyers');

  let ref = null;          // document du foyer de l'utilisateur connecté
  let members = [];        // adresses autorisées sur ce foyer
  let pending = {};
  let timer = null;
  let unsub = null;
  const toFirestore = (v) => (v === DEL ? S.deleteField() : v);
  const myEmail = () => ((auth.currentUser && auth.currentUser.email) || '').toLowerCase();
  const savedKey = () => `ostel-foyer-${auth.currentUser ? auth.currentUser.uid : ''}`;

  function flush() {
    clearTimeout(timer);
    timer = null;
    if (!ref) return Promise.resolve();
    const p = pending;
    pending = {};
    const args = [];
    for (const [k, v] of Object.entries(p)) args.push(new S.FieldPath(...k.split('.')), toFirestore(v));
    if (!args.length) return Promise.resolve();
    setSync('pending');
    return S.updateDoc(ref, ...args).catch((e) => { console.error(e); setSync('error'); throw e; });
  }

  function receive(snap) {
    const raw = snap.data();
    members = Array.isArray(raw.members) ? raw.members : [];
    state = normalize(raw);
    applyPatch(state, pending);
    saveLocal();
    renderAll();
    renderMembers();
    if (raw.savings && !snap.metadata.fromCache) {
      const pp = { savings: DEL, pots: state.pots };
      for (const [id, a] of Object.entries(state.accounts)) pp[`accounts.${id}.items`] = a.items;
      remote.push(pp);
    }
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
      timer = setTimeout(() => flush().catch(() => {}), 350);
    },
    setAll(s) {
      if (!ref) return;
      pending = {};
      clearTimeout(timer);
      setSync('pending');
      S.setDoc(ref, { ...JSON.parse(JSON.stringify(s)), members }).catch((e) => { console.error(e); setSync('error'); });
    },
    async syncNow() {
      await flush();
      if (S.waitForPendingWrites) await S.waitForPendingWrites(db);
      const snap = await S.getDocFromServer(ref);
      if (snap.exists()) receive(snap);
      setSync('ok');
      checkRollover();
    },
    async invite(email) {
      await S.updateDoc(ref, { members: S.arrayUnion(email) });
    },
    async uninvite(email) {
      await S.updateDoc(ref, { members: S.arrayRemove(email) });
    },
    flush,
    signOut() {
      flush().catch(() => {});
      if (unsub) unsub();
      unsub = null;
      ref = null;
      F.signOut(auth);
    },
  };

  addEventListener('pagehide', () => flush().catch(() => {}));
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) flush().catch(() => {});
    else { checkRollover(); maybeRemind(); }
  });
  addEventListener('online', () => setSync(syncState.status === 'offline' ? 'ok' : syncState.status));
  addEventListener('offline', () => setSync('offline'));

  /* --- Membres du foyer (Profil) --- */
  function renderMembers() {
    const box = $('#members-box');
    $('#members-title').hidden = !ref;
    box.hidden = !ref;
    if (!ref) return;
    const me = myEmail();
    box.innerHTML = members.map((m) => `<div class="member"><span>${esc(m)}${m === me ? ' <small>(toi)</small>' : ''}</span>${m === me ? '' : `<button type="button" class="icon-btn member-del" data-email="${esc(m)}" aria-label="Retirer">${ICON_X}</button>`}</div>`).join('')
      + `<form class="invite" id="invite-form"><input type="email" id="invite-email" placeholder="Adresse du conjoint" autocomplete="off" required><button type="submit" class="btn primary">Inviter</button></form>`
      + '<p class="members-note">Chaque membre se connecte avec son adresse et voit les données de ce foyer.</p>';
  }
  $('#members-box').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const email = $('#invite-email').value.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { toast('Adresse e-mail invalide'); return; }
    try { await remote.invite(email); toast(`${email} peut maintenant se connecter`); }
    catch (e) { toast('Invitation impossible (connexion ?)'); }
  });
  $('#members-box').addEventListener('click', async (ev) => {
    const b = ev.target.closest('.member-del');
    if (!b) return;
    if (!confirm(`Retirer ${b.dataset.email} du foyer ? Cette adresse n'aura plus accès aux données.`)) return;
    try { await remote.uninvite(b.dataset.email); } catch (e) { toast('Impossible de retirer ce membre'); }
  });

  /* --- Reprise des bulletins rangés à part au lot 8 (foyers/<foyer>/fiscal/<a|b>) --- */
  async function recoverFiscal() {
    for (const p of ['a', 'b']) {
      try {
        const d = S.doc(ref, 'fiscal', p);
        const snap = await S.getDocFromServer(d);
        if (!snap.exists()) continue;
        const months = cleanMonths(snap.data().months);
        const pp = {};
        for (const [ym, row] of Object.entries(months)) {
          if (!state.fiscal[p][ym]) { pp[`fiscal.${p}.${ym}`] = row; continue; }
          for (const [k, v] of Object.entries(row)) if (state.fiscal[p][ym][k] == null) pp[`fiscal.${p}.${ym}.${k}`] = v;
        }
        if (Object.keys(pp).length) patch(pp);
        await S.deleteDoc(d).catch(() => {});
      } catch (e) { /* pas de document ou pas d'accès : rien à reprendre */ }
    }
  }

  /* --- Trouver le foyer de l'utilisateur --- */
  async function findFoyer() {
    const email = myEmail();
    const res = await S.getDocs(S.query(foyers, S.where('members', 'array-contains', email)));
    if (!res.empty) {
      const ids = res.docs.map((d) => d.id);
      const saved = lsGet(savedKey());
      return ids.includes(saved) ? saved : ids[0];
    }
    // Reprise du foyer créé avant le lot 6 (document unique, sans liste de membres)
    try {
      const legacy = S.doc(db, 'foyers', FOYER_ID);
      const snap = await S.getDocFromServer(legacy);
      if (snap.exists()) {
        await S.updateDoc(legacy, { members: S.arrayUnion(email) });
        return FOYER_ID;
      }
    } catch (e) { /* pas d'accès à l'ancien foyer : normal pour un nouveau couple */ }
    return null;
  }

  async function connect(retry = false) {
    showAuth('loading');
    let id = lsGet(savedKey());
    if (!id || retry) {
      try { id = await findFoyer(); }
      catch (e) {
        console.error(e);
        if (!id) { showAuth('foyer'); authMsg(navigator.onLine ? 'Impossible de vérifier ton foyer. Réessaie.' : 'Pas de connexion internet.'); return; }
      }
    }
    if (!id) { showAuth('foyer'); return; }
    lsSet(savedKey(), id);
    ref = S.doc(foyers, id);
    $('#auth').hidden = true;
    authMsg('');
    setSync(navigator.onLine ? 'pending' : 'offline');
    startSync();
  }

  function startSync() {
    if (unsub) unsub();
    ready = false;
    let retried = false;
    unsub = S.onSnapshot(ref, { includeMetadataChanges: true }, (snap) => {
      if (!snap.exists()) {
        if (snap.metadata.fromCache) return;
        lsSet(savedKey(), '');
        if (!retried) { retried = true; connect(true); }
        return;
      }
      receive(snap);
      setSync(snap.metadata.hasPendingWrites ? 'pending' : snap.metadata.fromCache && !navigator.onLine ? 'offline' : 'ok');
      if (!snap.metadata.fromCache && !ready) {
        ready = true;
        checkRollover();
        maybeRemind();
        recoverFiscal().then(migrateFiscalFormat);
      }
    }, (err) => {
      console.error(err);
      if (err.code === 'permission-denied') {
        // Retiré du foyer ou foyer mémorisé invalide : on cherche à nouveau
        if (unsub) unsub();
        unsub = null;
        ref = null;
        lsSet(savedKey(), '');
        renderMembers();
        connect(true);
      } else setSync('error');
    });
  }

  function showAuth(mode) {
    $('#auth').hidden = false;
    $('#auth-main').hidden = mode !== 'login';
    $('#auth-verify').hidden = mode !== 'verify';
    $('#auth-foyer').hidden = mode !== 'foyer';
    const sub = {
      login: 'Connecte-toi pour retrouver les données du foyer sur tous vos téléphones.',
      verify: 'Un lien de validation a été envoyé à ton adresse. Clique dessus, puis reviens ici.',
      foyer: 'Aucun foyer n\'est encore associé à ton adresse.',
      loading: 'Recherche de ton foyer…',
    }[mode];
    $('#auth-sub').textContent = sub;
    if (mode === 'foyer') $('#foyer-who').textContent = `Connecté : ${myEmail()}`;
  }

  $('#foyer-create').addEventListener('click', async () => {
    const a = $('#foyer-name-a').value.trim();
    if (!a) { authMsg('Indique au moins ton prénom.'); return; }
    authMsg('');
    try {
      const newRef = S.doc(foyers);
      const fresh = starterState(a);
      await S.setDoc(newRef, { ...fresh, members: [myEmail()] });
      state = normalize(fresh);
      saveLocal();
      lsSet(savedKey(), newRef.id);
      connect();
      setTimeout(() => openTuto(), 400);
    } catch (e) { console.error(e); authMsg('Création impossible. Vérifie ta connexion.'); }
  });
  $('#foyer-retry').addEventListener('click', () => { authMsg(''); connect(true); });
  $('#foyer-out').addEventListener('click', () => { authMsg(''); F.signOut(auth); });

  F.onAuthStateChanged(auth, (user) => {
    syncState.user = user;
    if (!user) {
      if (unsub) { unsub(); unsub = null; }
      ref = null;
      pending = {};
      members = [];
      renderMembers();
      showAuth('login');
      setSync('offline');
      return;
    }
    const passwordOnly = user.providerData.every((p) => p.providerId === 'password');
    if (passwordOnly && !user.emailVerified) { showAuth('verify'); return; }
    connect();
  });

  F.getRedirectResult(auth).catch((e) => authMsg(authError(e)));

  $('#auth-google').addEventListener('click', async () => {
    authMsg('');
    const provider = new F.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    try { await F.signInWithPopup(auth, provider); }
    catch (e) {
      if (['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment', 'auth/cancelled-popup-request'].includes(e.code)) F.signInWithRedirect(auth, provider);
      else authMsg(authError(e));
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
    if (auth.currentUser.emailVerified) { authMsg(''); syncState.user = auth.currentUser; connect(); }
    else authMsg('L\'adresse n\'est pas encore validée. Vérifie tes e-mails (et les spams).');
  });
  $('#auth-resend').addEventListener('click', async () => {
    try { await F.sendEmailVerification(auth.currentUser); authMsg('E-mail renvoyé.', true); }
    catch (e) { authMsg(authError(e)); }
  });
  $('#auth-out').addEventListener('click', () => { authMsg(''); F.signOut(auth); });
}

/* ---------- Mode optimisation fiscale ---------- */

// Avant le lot 12, l'import rangeait la prime seule dans « brut variable ».
// Désormais brut variable = brut réel du mois (base + primes) : on convertit une fois.
function migrateFiscalFormat() {
  if (state.fiscalFormat === 2) return;
  const pp = { fiscalFormat: 2 };
  for (const p of ['a', 'b']) {
    for (const [ym, r] of Object.entries((state.fiscal && state.fiscal[p]) || {})) {
      if (r.bv != null && r.bf != null && r.bv < r.bf * 0.5) pp[`fiscal.${p}.${ym}.bv`] = Math.round((r.bf + r.bv) * 100) / 100;
    }
  }
  patch(pp);
}



const FIELDS = [
  { k: 'sb', label: 'Super brut' },
  { k: 'bf', label: 'Brut fixe' },
  { k: 'bv', label: 'Brut variable', simple: true },
  { k: 'net', label: 'Net' },
  { k: 'ni', label: 'Net imposable' },
  { k: 'pas', label: 'Prélevé à la source', simple: true },
  { k: 'nap', label: 'Net à payer', simple: true },
];
const ymNext = (ym) => { const d = ymDate(ym); d.setMonth(d.getMonth() + 1); return ymOf(d); };
const ymShort = (ym) => new Intl.DateTimeFormat('fr-FR', { month: 'short' }).format(ymDate(ym)).replace('.', '');
const pct = (n) => (n == null || !isFinite(n) ? '—' : `${String(Math.round(n * 1000) / 10).replace('.', ',')} %`);
const other = (p) => (p === 'a' ? 'b' : 'a');

let fiscalWho = lsGet('ostel-fiscal-qui') === 'b' ? 'b' : 'a';
let fiscalVue = lsGet('ostel-fiscal-vue') === 'detail' ? 'detail' : 'simple';
let fiscalUnlocked = false;
const openYears = new Map(); // année → ouverte ?

// Bulletins stockés dans le foyer (fiscal.<a|b>.<AAAA-MM>), accessibles aux deux profils
const fMonths = (p) => state.fiscal[p] || {};
const fStatus = () => 'mine';
const fWrite = (p, path, val) => patch({ [`fiscal.${p}.${path}`]: val });

// Paie saisie dans Ostel pour ce mois de paie (la paie d'octobre fait vivre novembre)
function appNap(p, payYm) {
  const budget = ymNext(payYm);
  const h = budget === state.month ? monthSums() : state.history[budget];
  const v = h ? num(h[p]) : 0;
  return v > 0 ? v : null;
}

function fiscalMonths(p) {
  const set = new Set(Object.keys(fMonths(p)));
  for (const ym of [...Object.keys(state.history), state.month]) if (appNap(p, ymPrev(ym))) set.add(ymPrev(ym));
  if (!set.size) set.add(ymPrev(state.month));
  return [...set].sort().reverse();
}

function fval(p, ym, k) {
  const row = fMonths(p)[ym];
  if (row && row[k] != null) return { v: num(row[k]), auto: false };
  if (k === 'nap') { const a = appNap(p, ym); if (a != null) return { v: a, auto: true }; }
  return { v: null, auto: false };
}
const rowOf = (p, ym) => Object.fromEntries(FIELDS.map((f) => [f.k, fval(p, ym, f.k).v]));
// Brut du mois = brut variable (base + primes) ; à défaut, le brut fixe (base)
const brutOf = (r) => (r.bv != null ? num(r.bv) : r.bf != null ? num(r.bf) : null);
// Variations du mois (primes, heures sup…) = brut variable − brut fixe
const variaOf = (r) => (r.bv != null && r.bf != null ? r.bv - r.bf : null);

/* --- Statistiques --- */

function yearStats(p) {
  const years = {};
  for (const ym of fiscalMonths(p)) {
    const r = rowOf(p, ym);
    if (!Object.values(r).some((v) => v != null)) continue;
    (years[ym.slice(0, 4)] ||= []).push({ ym, r, brut: brutOf(r), netp: r.net != null ? r.net : r.nap != null && r.pas != null ? r.nap + r.pas : null });
  }
  const out = [];
  for (const y of Object.keys(years).sort().reverse()) {
    const rows = years[y];
    const has = (...ks) => (x) => ks.every((k) => (k === 'brut' ? x.brut != null : k === 'netp' ? x.netp != null : x.r[k] != null));
    const sum = (f, filter) => rows.filter(filter).reduce((t, x) => t + num(f(x)), 0);
    const ratio = (n, d, ...ks) => { const den = sum(d, has(...ks)); return den > 0 ? sum(n, has(...ks)) / den : null; };
    const tot = (k) => (rows.some(has(k)) ? sum((x) => (k === 'brut' ? x.brut : x.r[k]), has(k)) : null);
    const cnt = (k) => rows.filter(has(k)).length;
    const s = {
      year: y, rows, months: rows.length,
      brut: tot('brut'), nap: tot('nap'), pas: tot('pas'), ni: tot('ni'), sb: tot('sb'), net: tot('net'),
      base: rows.some((x) => variaOf(x.r) != null) ? rows.reduce((t, x) => t + (variaOf(x.r) != null ? x.r.bf : 0), 0) : null,
      varia: rows.some((x) => variaOf(x.r) != null) ? rows.reduce((t, x) => t + num(variaOf(x.r)), 0) : null,
      moyNap: cnt('nap') ? tot('nap') / cnt('nap') : null,
      moyBrut: cnt('brut') ? tot('brut') / cnt('brut') : null,
      // Taux de PAS : sur le net imposable si connu, sinon sur le net avant impôt
      tauxPas: ratio((x) => x.r.pas, (x) => x.r.ni, 'pas', 'ni') ?? ratio((x) => x.r.pas, (x) => x.netp, 'pas', 'netp'),
      napBrut: ratio((x) => x.r.nap, (x) => x.brut, 'nap', 'brut'),
      cotis: (() => { const r = ratio((x) => x.r.net, (x) => x.brut, 'net', 'brut'); return r == null ? null : 1 - r; })(),
      patron: (() => { const r = ratio((x) => x.r.sb, (x) => x.brut, 'sb', 'brut'); return r == null ? null : r - 1; })(),
      deltaSb: rows.some(has('sb', 'brut')) ? sum((x) => x.r.sb - x.brut, has('sb', 'brut')) : null,
      partEtat: (() => { const r = ratio((x) => x.r.nap, (x) => x.r.sb, 'nap', 'sb'); return r == null ? null : 1 - r; })(),
      variable: ratio((x) => variaOf(x.r), (x) => x.r.bv, 'bv', 'bf'),
      best: rows.filter(has('nap')).sort((m, n) => n.r.nap - m.r.nap)[0] || null,
    };
    out.push(s);
  }
  out.forEach((s, i) => {
    const prev = out[i + 1];
    s.evoNap = prev && prev.moyNap && s.moyNap ? s.moyNap / prev.moyNap - 1 : null;
    s.evoBrut = prev && prev.moyBrut && s.moyBrut ? s.moyBrut / prev.moyBrut - 1 : null;
  });
  return out;
}

/* --- Simulation d'impôt (personne seule, 1 part) ---
   Barème 2026 sur les revenus 2025 (dernier connu), abattement de 10 %, décote. */
const BAREME = [[11600, 0], [29579, 0.11], [84577, 0.30], [181917, 0.41], [Infinity, 0.45]];
const ABAT_MIN = 509, ABAT_MAX = 14555, DECOTE_SEUIL = 1982, DECOTE_BASE = 897, DECOTE_TAUX = 0.4525, RECOUVREMENT = 61;

function simulerImpot(ni) {
  const abat = Math.min(ni, Math.min(ABAT_MAX, Math.max(ABAT_MIN, ni * 0.1)));
  const rni = Math.max(0, Math.floor(ni - abat));
  let brut = 0, prev = 0, tmi = 0;
  for (const [plafond, taux] of BAREME) {
    if (rni > prev) { brut += (Math.min(rni, plafond) - prev) * taux; if (taux) tmi = taux; }
    prev = plafond;
  }
  brut = Math.round(brut);
  const decote = brut < DECOTE_SEUIL ? Math.min(brut, Math.max(0, Math.round(DECOTE_BASE - DECOTE_TAUX * brut))) : 0;
  let net = Math.max(0, brut - decote);
  const sousSeuil = net > 0 && net < RECOUVREMENT;
  if (sousSeuil) net = 0;
  return { abat: Math.round(abat), rni, brut, decote, net, tmi, sousSeuil, taux: ni > 0 ? net / ni : 0 };
}

function openTax(p, s) {
  const months = s.rows.filter((x) => x.r.ni != null || x.netp != null);
  if (!months.length) { toast('Renseigne au moins un net imposable'); return; }
  const niOf = (x) => (x.r.ni != null ? x.r.ni : x.netp);
  const approx = months.some((x) => x.r.ni == null);
  const n = months.length;
  const niSaisi = months.reduce((t, x) => t + niOf(x), 0);
  const niAn = n >= 12 ? niSaisi : (niSaisi / n) * 12;
  const pasRows = s.rows.filter((x) => x.r.pas != null);
  const pasSaisi = pasRows.reduce((t, x) => t + x.r.pas, 0);
  const pasAn = pasRows.length >= 12 || !pasRows.length ? pasSaisi : (pasSaisi / pasRows.length) * 12;
  const t = simulerImpot(niAn);
  const solde = t.net - pasAn;
  const line = (l, v, cls = '') => `<div class="tax-line ${cls}"><span>${l}</span><b>${v}</b></div>`;
  $('#tax-title').textContent = `Impôt ${s.year} de ${nm(p)}`;
  $('#tax-body').innerHTML = `
    <p class="tax-intro">${n >= 12 ? '12 mois saisis.' : `Basé sur ${n} mois saisi${n > 1 ? 's' : ''}, projeté sur 12 mois.`}${approx ? ' Net imposable manquant sur certains mois : estimé avec le net avant impôt.' : ''}</p>
    ${line('Salaire net imposable annuel', eur(Math.round(niAn)))}
    ${line('Abattement forfaitaire de 10 %', '− ' + eur(t.abat))}
    ${line('Revenu imposable', eur(t.rni), 'sub')}
    ${line('Impôt brut (barème)', eur(t.brut))}
    ${t.decote ? line('Décote', '− ' + eur(t.decote)) : ''}
    ${line('Impôt sur le revenu estimé', eur(t.net), 'total')}
    ${t.sousSeuil ? '<p class="tax-note">Moins de 61 € : l\'impôt n\'est pas mis en recouvrement.</p>' : ''}
    ${line('Taux moyen / tranche marginale', `${pct(t.taux)} · ${Math.round(t.tmi * 100)} %`)}
    ${line('Déjà prélevé à la source', '− ' + eur(Math.round(pasAn)))}
    <div class="tax-result ${solde > 0 ? 'due' : 'back'}">
      <span>${Math.abs(solde) < 1 ? 'Rien à régulariser' : solde > 0 ? 'Reste à payer' : 'Remboursement estimé'}</span>
      <b>${Math.abs(solde) < 1 ? '0 €' : eur(Math.round(Math.abs(solde)))}</b>
      <small>régularisation l'été ${Number(s.year) + 1}</small>
    </div>
    <p class="tax-note">Estimation pour une personne seule (1 part), salaires uniquement, avec le barème 2026 (revenus 2025), le dernier connu. Couple marié ou pacsé, enfants, frais réels, autres revenus ou réductions d'impôt ne sont pas pris en compte.</p>`;
  $('#tax-modal').hidden = false;
}
$('#tax-close').addEventListener('click', () => { $('#tax-modal').hidden = true; });

/* --- Rendu --- */

function renderFiscalChart(p) {
  const known = fiscalMonths(p);
  const months = [];
  if (known.length) {
    let ym = known[0];
    const stop = known[known.length - 1];
    while (months.length < 24) { months.unshift(ym); if (ym <= stop) break; ym = ymPrev(ym); }
  }
  const pts = months.map((ym) => ({ ym, nap: rowOf(p, ym).nap }));
  const vals = pts.map((x) => x.nap).filter((v) => v != null);
  const box = $('#fiscal-chart');
  if (vals.length < 2) { box.innerHTML = '<p class="fempty">Renseigne au moins deux mois pour voir la courbe.</p>'; return; }
  const W = 340, H = 160, L = 40, R = 8, T = 12, B = 22;
  // Axe des ordonnées : graduations « rondes » autour des valeurs
  const lo = Math.min(...vals), hi = Math.max(...vals);
  const span = Math.max(hi - lo, hi * 0.1, 100);
  const rough = span / 3;
  const mag = 10 ** Math.floor(Math.log10(rough));
  const tick = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((t) => t >= rough) || 10 * mag;
  const min = Math.max(0, Math.floor((lo - span * 0.15) / tick) * tick);
  const max = Math.ceil((hi + span * 0.1) / tick) * tick;
  const ticks = [];
  for (let v = min; v <= max + 0.001; v += tick) ticks.push(v);
  const kfmt = (v) => (v >= 1000 ? `${String(Math.round(v / 100) / 10).replace('.', ',')} k` : String(Math.round(v)));
  const x = (i) => L + (pts.length === 1 ? 0 : (i * (W - L - R)) / (pts.length - 1));
  const y = (v) => T + (1 - (v - min) / (max - min)) * (H - T - B);
  const line = (key) => {
    const segs = []; let cur = [];
    pts.forEach((pt, i) => { if (pt[key] == null) { if (cur.length) segs.push(cur); cur = []; } else cur.push(`${x(i).toFixed(1)},${y(pt[key]).toFixed(1)}`); });
    if (cur.length) segs.push(cur);
    return segs.map((sg) => (sg.length > 1 ? `<polyline points="${sg.join(' ')}"/>` : '')).join('')
      + pts.map((pt, i) => (pt[key] == null ? '' : `<circle cx="${x(i).toFixed(1)}" cy="${y(pt[key]).toFixed(1)}" r="2.4"/>`)).join('');
  };
  const step = Math.ceil(pts.length / 6);
  const showLast = (pts.length - 1) % step === 0 || (pts.length - 1) % step >= step / 2;
  const labels = pts.map((pt, i) => (i % step === 0 || (i === pts.length - 1 && showLast)
    ? `<text x="${x(i).toFixed(1)}" y="${H - 6}" text-anchor="${i === 0 ? 'start' : i === pts.length - 1 ? 'end' : 'middle'}">${ymShort(pt.ym)}${pt.ym.endsWith('-01') || i === 0 ? ' ' + pt.ym.slice(2, 4) : ''}</text>` : '')).join('');
  const last = [...pts].reverse().find((pt) => pt.nap != null);
  box.innerHTML = `
    <div class="fchart-legend"><span class="ln"><i></i>Net à payer (€)</span>${last ? `<b>${eur(last.nap)} <small>${esc(ymShort(last.ym))}</small></b>` : ''}</div>
    <svg viewBox="0 0 ${W} ${H}" class="fsvg" role="img" aria-label="Évolution du net à payer">
      <g class="grid">${ticks.map((v) => `<line x1="${L}" x2="${W - R}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/>`).join('')}</g>
      <g class="yl">${ticks.map((v) => `<text x="${L - 6}" y="${(y(v) + 3).toFixed(1)}" text-anchor="end">${kfmt(v)}</text>`).join('')}</g>
      <line x1="${L}" x2="${L}" y1="${T}" y2="${H - B}" class="axis"/>
      <line x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}" class="axis"/>
      <g class="s-nap">${line('nap')}</g>
      <g class="xl">${labels}</g>
    </svg>`;
}

function renderFiscalStats(p) {
  const st = yearStats(p);
  const cur = ymOf().slice(0, 4);
  const detail = fiscalVue === 'detail';
  const evo = (v, what) => (v == null ? '<small>vs année précédente</small>' : `<small class="${v > 0 ? 'up' : v < 0 ? 'down' : ''}">${what}</small>`);
  const signedPct = (v) => (v == null ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${pct(Math.abs(v))}`);
  const cell = (label, value, sub = '', cls = '') => `<div class="fs ${cls}"><span>${label}</span><b>${value}</b>${sub}</div>`;
  $('#fiscal-stats').innerHTML = st.length ? st.map((s) => {
    const open = openYears.has(s.year) ? openYears.get(s.year) : s.year === cur;
    const cells = detail ? [
      cell('Brut cumulé', s.brut != null ? eur(s.brut) : '—', s.brut != null ? `<small>${s.varia != null ? `base ${eur(s.base)} + variations ${s.varia >= 0 ? '' : '−'}${eur(Math.abs(s.varia))} · ` : ''}${s.rows.filter((x) => x.brut != null).length} mois</small>` : ''),
      cell('Net à payer cumulé', s.nap != null ? eur(s.nap) : '—', s.moyNap ? `<small>${eur(s.moyNap)} / mois</small>` : ''),
      cell('Taux de prélèvement', pct(s.tauxPas), s.pas != null ? `<small>${eur(s.pas)} prélevés</small>` : '<small>PAS / net imposable</small>'),
      cell('Net à payer / brut', pct(s.napBrut), '<small>ce qui arrive vraiment</small>'),
      cell('Cotisations salariales', pct(s.cotis), '<small>1 − net / brut</small>'),
      cell('Charges patronales', pct(s.patron), '<small>super brut / brut − 1</small>'),
      cell('Écart super brut / brut', s.deltaSb != null ? eur(s.deltaSb) : '—', '<small>payé par l\'employeur, jamais vu</small>'),
      cell('Part prélevée', pct(s.partEtat), s.partEtat != null ? `<small>sur 100 € payés par l'employeur, tu touches ${Math.round((1 - s.partEtat) * 100)} €</small>` : '<small>1 − net à payer / super brut</small>', 'etat'),
      cell('Part variable', pct(s.variable), '<small>du brut</small>'),
      cell('Évolution du brut', signedPct(s.evoBrut), evo(s.evoNap, `net à payer ${signedPct(s.evoNap)}`)),
    ] : [
      cell('Net à payer cumulé', s.nap != null ? eur(s.nap) : '—', s.moyNap ? `<small>${eur(s.moyNap)} / mois en moyenne</small>` : ''),
      cell('Évolution du net', signedPct(s.evoNap), '<small>moyenne mensuelle vs année précédente</small>'),
      cell('Taux de prélèvement', pct(s.tauxPas), s.pas != null ? `<small>${eur(s.pas)} prélevés</small>` : '<small>à la source</small>'),
      cell('Meilleur mois', s.best ? eur(s.best.r.nap) : '—', s.best ? `<small>${esc(ymLabel(s.best.ym))}</small>` : ''),
    ];
    return `<details class="card fyear" data-year="${s.year}" ${open ? 'open' : ''}>
      <summary class="fyear-head"><b>${s.year}</b><span>${s.nap != null ? eur(s.nap) + ' · ' : ''}${s.months} mois</span></summary>
      <div class="fgrid">${cells.join('')}</div>
      ${s.year === cur ? `<button type="button" class="btn tax-btn" data-year="${s.year}">Simuler mes impôts ${s.year}</button>` : ''}
    </details>`;
  }).join('') : '<p class="fempty">Aucune donnée pour l\'instant.</p>';
  $$('#fiscal-stats details').forEach((d) => d.addEventListener('toggle', () => openYears.set(d.dataset.year, d.open)));
  $$('#fiscal-stats .tax-btn').forEach((b) => b.addEventListener('click', () => openTax(p, st.find((s) => s.year === b.dataset.year))));
}

const editingFiscal = () => { const el = document.activeElement; return el && el.matches('input') && el.closest('#fiscal-table'); };
const canEdit = (p) => fStatus(p) === 'mine' && fiscalUnlocked;

// Variations du mois (primes, heures sup…) : brut variable − brut fixe
function calcCell(p, ym) {
  const v = variaOf(rowOf(p, ym));
  const txt = v == null ? '—' : `${v > 0.004 ? '+' : v < -0.004 ? '−' : ''}${amountText(Math.abs(v)) || '0'}`;
  return `<td class="f-calc ${v < -0.004 ? 'warn' : ''}" title="Brut variable − brut fixe">${esc(txt)}</td>`;
}

function renderFiscalTable(p) {
  const months = fiscalMonths(p);
  const cols = FIELDS.filter((f) => fiscalVue === 'detail' || f.simple);
  const edit = canEdit(p);
  const dis = edit ? '' : 'disabled';
  const rows = months.map((ym) => {
    const linked = appNap(p, ym) != null;
    const cells = cols.map((f) => {
      const { v, auto } = fval(p, ym, f.k);
      const td = `<td><input class="f-in ${auto ? 'auto' : ''} ${f.k === 'nap' ? 'nap' : ''}" data-k="${f.k}" type="text" inputmode="decimal" value="${v != null ? esc(amountText(v) || '0') : ''}" placeholder="—" aria-label="${esc(f.label)} ${esc(ymLabel(ym))}" ${dis}></td>`;
      return f.k === 'bv' && fiscalVue === 'detail' ? td + calcCell(p, ym) : td;
    }).join('');
    const del = edit && !linked ? `<button type="button" class="icon-btn f-del" aria-label="Supprimer la ligne">${ICON_X}</button>` : '';
    return `<tr data-ym="${ym}" class="${ym.endsWith('-01') ? 'year-start' : ''}"><th class="c-m">${esc(cap(ymShort(ym)))}</th><th class="c-y">${ym.slice(0, 4)}</th>${cells}<td class="c-del">${del}</td></tr>`;
  }).join('');
  const wrap = $('#fiscal-table');
  wrap.classList.toggle('locked', !edit);
  wrap.innerHTML = `<table class="ftable ${fiscalVue}">
    <thead><tr><th class="c-m">Mois</th><th class="c-y">Année</th>${cols.map((f) => `<th>${f.label}</th>${f.k === 'bv' && fiscalVue === 'detail' ? '<th class="h-calc">Variations</th>' : ''}`).join('')}<th class="c-del"></th></tr></thead>
    <tbody>${rows}</tbody></table>`;
  const before = ymPrev(months[months.length - 1]);
  const label = `${ymMonth(before)} ${before.slice(0, 4)}`;
  $('#fiscal-add').textContent = `+ Ajouter ${label}`;
  $('#fiscal-import').textContent = `Importer ${label}`;
  $('#fiscal-import').dataset.ym = before;
  $('#fiscal-actions').hidden = !edit;
  const mine = fStatus(p) === 'mine';
  $('#fiscal-lock').innerHTML = mine ? `<button type="button" class="icon-btn lock-btn fiscal-lock ${fiscalUnlocked ? 'open' : ''}" aria-label="${fiscalUnlocked ? 'Verrouiller' : 'Modifier les bulletins'}">${fiscalUnlocked ? ICON_UNLOCK : ICON_LOCK}</button>` : '';
  $('#fiscal-hint').textContent = edit
      ? 'Une ligne par mois de paie. Le net à payer en bleu vient d\'Ostel : saisis une valeur pour le remplacer.'
      : 'Verrouillé : touche le cadenas pour saisir ou importer un bulletin.';
}

function renderFiscal({ table = true } = {}) {
  if ($('#fiscal').hidden) return;
  if (solo()) fiscalWho = 'a';
  const p = fiscalWho;
  $('#fw-a').textContent = nm('a');
  $('#fw-b').textContent = nm('b');
  $$('.fiscal-who button').forEach((b) => b.classList.toggle('active', b.dataset.who === p));
  $$('.vue-toggle button').forEach((b) => b.classList.toggle('active', b.dataset.vue === fiscalVue));
  renderFiscalChart(p);
  renderFiscalStats(p);
  if (table && !editingFiscal()) renderFiscalTable(p);
}

/* --- Ouverture, identité, navigation --- */

function openFiscal() {
  const page = $('#fiscal');
  page.hidden = false;
  document.body.classList.add('fiscal-open');
  $('#fiscal-body').scrollTop = 0;
  fiscalUnlocked = false;
  const w = $('#fwelcome');
  if (solo()) fiscalWho = 'a';
  $('#fw-title').textContent = `Bienvenue ${nm(fiscalWho)}`;
  w.classList.remove('done', 'play');
  void w.offsetWidth;
  w.classList.add('play');
  clearTimeout(openFiscal.t);
  openFiscal.t = setTimeout(() => w.classList.add('done'), 2300);
  renderFiscal();
  history.pushState({ fiscal: true }, '');
}
function closeFiscal(fromPop = false) {
  if ($('#fiscal').hidden) return;
  $('#fiscal').hidden = true;
  fiscalUnlocked = false;
  document.body.classList.remove('fiscal-open');
  if (!fromPop && history.state && history.state.fiscal) history.back();
}
$('#open-fiscal').addEventListener('click', openFiscal);
$('#fiscal-back').addEventListener('click', () => closeFiscal());
addEventListener('popstate', () => closeFiscal(true));
$('#fwelcome').addEventListener('click', () => $('#fwelcome').classList.add('done'));
$$('.fiscal-who button').forEach((b) => b.addEventListener('click', () => {
  fiscalWho = b.dataset.who;
  lsSet('ostel-fiscal-qui', fiscalWho);
  fiscalUnlocked = false;
  renderFiscal();
}));
$$('.vue-toggle button').forEach((b) => b.addEventListener('click', () => {
  fiscalVue = b.dataset.vue;
  lsSet('ostel-fiscal-vue', fiscalVue);
  renderFiscal();
}));
/* --- Saisie --- */

const ftable = $('#fiscal-table');
ftable.addEventListener('input', (ev) => {
  const inp = ev.target.closest('.f-in');
  if (!inp || !canEdit(fiscalWho)) return;
  const ym = inp.closest('tr').dataset.ym;
  const raw = inp.value.trim();
  inp.classList.remove('auto');
  fWrite(fiscalWho, `${ym}.${inp.dataset.k}`, raw === '' ? DEL : num(raw));
  const calc = inp.closest('tr').querySelector('.f-calc');
  if (calc) calc.outerHTML = calcCell(fiscalWho, ym);
  renderFiscal({ table: false });
});
ftable.addEventListener('change', (ev) => {
  const inp = ev.target.closest('.f-in');
  if (!inp) return;
  const ym = inp.closest('tr').dataset.ym;
  const { v, auto } = fval(fiscalWho, ym, inp.dataset.k);
  inp.value = v != null ? amountText(v) || '0' : '';
  inp.classList.toggle('auto', auto);
});
ftable.addEventListener('click', (ev) => {
  const del = ev.target.closest('.f-del');
  if (!del || !canEdit(fiscalWho)) return;
  const ym = del.closest('tr').dataset.ym;
  if (!confirm(`Supprimer la ligne ${ymLabel(ym)} ?`)) return;
  fWrite(fiscalWho, ym, DEL);
  renderFiscal();
});
$('#fiscal-lock').addEventListener('click', (ev) => {
  if (!ev.target.closest('.fiscal-lock')) return;
  fiscalUnlocked = !fiscalUnlocked;
  renderFiscal();
});
$('#fiscal-add').addEventListener('click', () => {
  if (!canEdit(fiscalWho)) return;
  const months = fiscalMonths(fiscalWho);
  const ym = ymPrev(months[months.length - 1]);
  fWrite(fiscalWho, ym, {});
  renderFiscal();
  const cell = $(`#fiscal-table tr[data-ym="${ym}"] .f-in`);
  if (cell) cell.scrollIntoView({ block: 'center', behavior: 'smooth' });
});

/* --- Import d'une fiche de paie PDF (lue sur le téléphone, jamais conservée) --- */

let pendingImport = null;
$('#fiscal-import').addEventListener('click', () => { if (canEdit(fiscalWho)) $('#fiscal-file').click(); });
$('#fiscal-file').addEventListener('change', async (ev) => {
  const input = ev.target;
  const file = input.files && input.files[0];
  input.value = ''; // on lâche le fichier tout de suite
  if (!file) return;
  const target = $('#fiscal-import').dataset.ym;
  const btn = $('#fiscal-import');
  btn.disabled = true;
  btn.textContent = 'Lecture du bulletin…';
  let found;
  try {
    found = parsePayslip(await pdfText(file));
  } catch (e) {
    console.error(e);
    toast(navigator.onLine ? 'Impossible de lire ce PDF' : 'Connexion nécessaire pour lire le PDF');
    btn.disabled = false;
    renderFiscalTable(fiscalWho);
    return;
  }
  btn.disabled = false;
  renderFiscalTable(fiscalWho);
  const values = FIELDS.filter((f) => found[f.k] != null);
  if (!values.length) { toast('Aucun montant reconnu sur ce bulletin'); return; }
  const ym = found.ym || target;
  const existing = fMonths(fiscalWho)[ym];
  pendingImport = { p: fiscalWho, ym, values: Object.fromEntries(values.map((f) => [f.k, found[f.k]])) };
  $('#imp-title').textContent = `Bulletin ${ymMonth(ym)} ${ym.slice(0, 4)}`;
  $('#imp-text').textContent = [
    found.ym && found.ym !== target ? `Ce bulletin concerne ${ymLabel(found.ym)}, pas ${ymLabel(target)} : il sera rangé sur son mois.` : '',
    existing && Object.keys(existing).length ? 'Les valeurs déjà saisies pour ce mois seront remplacées.' : '',
    'Vérifie les montants reconnus :',
  ].filter(Boolean).join(' ');
  $('#imp-list').innerHTML = values.map((f) => `<div class="tax-line"><span>${f.label}</span><b>${eur(found[f.k])}</b></div>`).join('')
    + (found.tauxPas != null ? `<div class="tax-line sub"><span>Taux de prélèvement</span><b>${pct(found.tauxPas / 100)}</b></div>` : '')
    + (FIELDS.length > values.length ? `<p class="tax-note">Non trouvé : ${FIELDS.filter((f) => found[f.k] == null).map((f) => f.label.toLowerCase()).join(', ')}.</p>` : '');
  $('#imp-modal').hidden = false;
});
$('#imp-cancel').addEventListener('click', () => { pendingImport = null; $('#imp-modal').hidden = true; });
$('#imp-ok').addEventListener('click', () => {
  if (!pendingImport) return;
  const { p, ym, values } = pendingImport;
  pendingImport = null;
  fWrite(p, ym, values);
  $('#imp-modal').hidden = true;
  renderFiscal();
  toast(`${cap(ymMonth(ym))} ${ym.slice(0, 4)} rempli`);
  const row = $(`#fiscal-table tr[data-ym="${ym}"]`);
  if (row) row.scrollIntoView({ block: 'center', behavior: 'smooth' });
});

/* ---------- Tutoriel guidé ---------- */

const tuto = $('#tuto');
const track = $('#tuto-track');
const slides = $$('.tuto-slide', track);
let tutoIndex = 0;
$('#tuto-dots').innerHTML = slides.map((_, i) => `<span data-i="${i}"></span>`).join('');

function tutoGo(i, smooth = true) {
  tutoIndex = Math.max(0, Math.min(slides.length - 1, i));
  track.scrollTo({ left: tutoIndex * track.clientWidth, behavior: smooth ? 'smooth' : 'auto' });
  tutoSync();
}
function tutoSync() {
  $$('#tuto-dots span').forEach((d, k) => d.classList.toggle('on', k === tutoIndex));
  $('#tuto-next').textContent = tutoIndex === slides.length - 1 ? 'C\'est parti' : 'Suivant';
  slides.forEach((sl, k) => sl.classList.toggle('active', k === tutoIndex));
}
function openTuto() {
  tuto.hidden = false;
  requestAnimationFrame(() => tutoGo(0, false));
}
function closeTuto() {
  tuto.hidden = true;
  lsSet('ostel-tuto', '1');
  maybeRemind();
}
track.addEventListener('scroll', () => {
  const i = Math.round(track.scrollLeft / track.clientWidth);
  if (i !== tutoIndex) { tutoIndex = i; tutoSync(); }
}, { passive: true });
$('#tuto-next').addEventListener('click', () => (tutoIndex === slides.length - 1 ? closeTuto() : tutoGo(tutoIndex + 1)));
$('#tuto-skip').addEventListener('click', closeTuto);
$('#tuto-dots').addEventListener('click', (ev) => { const d = ev.target.closest('[data-i]'); if (d) tutoGo(Number(d.dataset.i)); });
$('#open-tuto').addEventListener('click', openTuto);

/* ---------- Démarrage ---------- */

setView(['a', 'b', 'foyer'].includes(view) ? view : 'foyer');
renderAll();
requestAnimationFrame(() => go(1, false));
if (!firebaseConfig && firstRun && !lsGet('ostel-tuto')) openTuto();

if (firebaseConfig) {
  initRemote();
} else {
  migrateFiscalFormat();
  checkRollover();
  maybeRemind();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { checkRollover(); maybeRemind(); } });
}

if ('serviceWorker' in navigator) {
  addEventListener('load', () => navigator.serviceWorker.register('./sw.js').then(renderNotif).catch(() => renderNotif()));
} else renderNotif();
