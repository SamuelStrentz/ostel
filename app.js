'use strict';

/* ============================================================
   Ostel — PWA sans base de données
   L'état est gardé dans le localStorage du téléphone.
   ============================================================ */

const KEY = 'ostel-v1';
const $ = (s, el = document) => el.querySelector(s);
const uid = () => Math.random().toString(36).slice(2, 10);

const EUR = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', minimumFractionDigits: 0, maximumFractionDigits: 2 });
const eur = (n) => EUR.format(Math.round(n * 100) / 100);

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function num(v) {
  if (typeof v === 'number') return isFinite(v) ? v : 0;
  const n = parseFloat(String(v ?? '').replace(/\s/g, '').replace(',', '.'));
  return isFinite(n) ? n : 0;
}
const amountText = (n) => (n ? String(Math.round(n * 100) / 100).replace('.', ',') : '');

/* ---------- État ---------- */

function defaultState() {
  const base = [
    ['Loyer', 1100],
    ['Électricité & gaz', 90],
    ['Eau', 50],
    ['Internet', 60],
    ['Croquettes du chien', 60],
    ['YouTube Premium Duo', 20],
    ['Assurance habitation', 30],
    ['Assurance voiture', 80],
    ['Courses', 400],
  ];
  const expenses = base.map(([label, amount]) => ({ id: uid(), label, amount, payers: ['a', 'b'] }));
  return {
    people: { a: 'Samuel', b: 'Noémie' },
    expenses,
    accounts: [
      { id: uid(), name: 'Compte joint 1', split: 60, items: expenses.slice(0, 8).map((e) => e.id) },
      { id: uid(), name: 'Compte joint 2', split: 50, items: [expenses[8].id] },
    ],
  };
}

function isValid(s) {
  return s && typeof s === 'object' && s.people && Array.isArray(s.expenses) && Array.isArray(s.accounts);
}

function sanitize(s) {
  const ids = new Set();
  s.expenses = s.expenses
    .filter((e) => e && e.id)
    .map((e) => {
      ids.add(e.id);
      const payers = Array.isArray(e.payers) ? e.payers.filter((p) => p === 'a' || p === 'b') : [];
      return { id: String(e.id), label: String(e.label ?? ''), amount: num(e.amount), payers: [...new Set(payers)] };
    });
  const used = new Set();
  s.accounts = s.accounts
    .filter((a) => a && a.id)
    .map((a) => ({
      id: String(a.id),
      name: String(a.name ?? ''),
      split: Math.min(100, Math.max(0, Math.round(num(a.split)))),
      // un poste ne peut être que dans un seul compte
      items: (Array.isArray(a.items) ? a.items : []).filter((id) => ids.has(id) && !used.has(id) && used.add(id)),
    }));
  s.people = { a: String(s.people.a ?? ''), b: String(s.people.b ?? '') };
  return s;
}

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (isValid(s)) return sanitize(s);
  } catch (e) { /* données illisibles : on repart des valeurs par défaut */ }
  return defaultState();
}

function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* stockage plein ou bloqué */ }
}

let state = load();
const openAccounts = new Set();

const nm = (p) => state.people[p].trim() || (p === 'a' ? 'Personne 1' : 'Personne 2');
const accountOf = (id) => state.accounts.find((a) => a.items.includes(id));
const expenseById = (id) => state.expenses.find((e) => e.id === id);

/* ---------- Calcul ---------- */

// Part d'un poste payée par une personne (p = 'a' ou 'b')
function share(e, p) {
  if (!e.payers.includes(p)) return 0;
  const amount = num(e.amount);
  if (e.payers.length === 1) return amount;
  const acc = accountOf(e.id);
  const ratioA = acc ? acc.split / 100 : 0.5;
  return amount * (p === 'a' ? ratioA : 1 - ratioA);
}

function compute() {
  const res = { a: { total: 0, lines: [] }, b: { total: 0, lines: [] } };
  const direct = state.expenses.filter((e) => !accountOf(e.id));
  for (const p of ['a', 'b']) {
    for (const acc of state.accounts) {
      const v = acc.items.map(expenseById).filter(Boolean).reduce((t, e) => t + share(e, p), 0);
      if (v > 0.004) res[p].lines.push({ name: acc.name.trim() || 'Compte sans nom', value: v });
      res[p].total += v;
    }
    const d = direct.reduce((t, e) => t + share(e, p), 0);
    if (d > 0.004) res[p].lines.push({ name: 'Payé en direct', value: d });
    res[p].total += d;
  }
  return res;
}

/* ---------- Rendu : accueil ---------- */

function renderHome() {
  const r = compute();
  $('#home-total').textContent = eur(r.a.total + r.b.total);

  for (const p of ['a', 'b']) {
    const lines = r[p].lines.length
      ? `<ul>${r[p].lines.map((l) => `<li><span>${esc(l.name)}</span><span>${eur(l.value)}</span></li>`).join('')}</ul>`
      : '<div class="empty">Rien à virer</div>';
    $(`#card-${p}`).innerHTML = `
      <div class="who">${esc(nm(p))}</div>
      <div class="amount">${eur(r[p].total)}</div>
      ${lines}`;
  }

  const accHtml = state.accounts.map((acc) => {
    const items = acc.items.map(expenseById).filter(Boolean);
    const total = items.reduce((t, e) => t + (e.payers.length ? num(e.amount) : 0), 0);
    const n = items.length;
    return `<div class="acc-row">
      <div style="min-width:0">
        <div class="name">${esc(acc.name.trim() || 'Compte sans nom')}</div>
        <div class="meta">${n} poste${n > 1 ? 's' : ''} · ${acc.split} / ${100 - acc.split}</div>
      </div>
      <div class="val">${eur(total)}</div>
    </div>`;
  }).join('');
  $('#home-accounts').innerHTML = accHtml || '<div class="acc-empty">Aucun compte. Ajoute-en un dans le profil.</div>';

  const unpaid = state.expenses.filter((e) => !e.payers.length && num(e.amount) > 0).length;
  const notice = $('#home-notice');
  notice.hidden = !unpaid;
  if (unpaid) notice.textContent = `${unpaid} poste${unpaid > 1 ? 's' : ''} sans payeur, non compté${unpaid > 1 ? 's' : ''}. Choisis une pastille dans Postes.`;

  $('#postes-total').textContent = eur(state.expenses.reduce((t, e) => t + num(e.amount), 0));
}

/* ---------- Rendu : postes ---------- */

const payState = (e) => (e.payers.length === 2 ? 'both' : e.payers[0] || 'none');
const payCaption = (st) => ({ a: nm('a'), b: nm('b'), both: 'Tous les deux', none: 'Personne' }[st]);

const ICON_X = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>';

function expenseHtml(e) {
  const st = payState(e);
  const acc = accountOf(e.id);
  return `<div class="ex" data-id="${esc(e.id)}">
    <div class="ex-top">
      <input class="ex-label" type="text" value="${esc(e.label)}" placeholder="Nom du poste" aria-label="Nom du poste" autocomplete="off">
      <label class="ex-amount-wrap">
        <input class="ex-amount" type="text" inputmode="decimal" value="${esc(amountText(e.amount))}" placeholder="0" aria-label="Montant mensuel">
        <span>€</span>
      </label>
    </div>
    <div class="ex-bottom">
      <div class="payers" data-state="${st}">
        <button type="button" class="dot a" data-p="a" aria-label="Payé par ${esc(nm('a'))}"></button>
        <button type="button" class="dot b" data-p="b" aria-label="Payé par ${esc(nm('b'))}"></button>
        <span class="pay-cap">${esc(payCaption(st))}</span>
      </div>
      <span class="tag ${acc ? '' : 'none'}">${esc(acc ? acc.name.trim() || 'Compte sans nom' : 'Aucun compte')}</span>
      <button type="button" class="icon-btn ex-del" aria-label="Supprimer le poste">${ICON_X}</button>
    </div>
  </div>`;
}

function renderExpenses() {
  $('#expense-list').innerHTML = state.expenses.map(expenseHtml).join('');
}

/* ---------- Rendu : profil ---------- */

function accountHtml(acc) {
  const checks = state.expenses.map((e) => {
    const other = accountOf(e.id);
    const inThis = other && other.id === acc.id;
    const hint = other && !inThis ? `<small>dans ${esc(other.name.trim() || 'Compte sans nom')}</small>` : '';
    return `<label class="check">
      <input type="checkbox" class="acc-item" value="${esc(e.id)}" ${inThis ? 'checked' : ''}>
      <span class="lbl">${esc(e.label.trim() || 'Sans nom')}${hint}</span>
      <span class="amt">${eur(num(e.amount))}</span>
    </label>`;
  }).join('');
  const count = acc.items.length;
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
      <summary><span>Postes à virer sur ce compte · <b>${count}</b></span></summary>
      <div class="checks">${checks || '<div class="check">Aucun poste pour l\'instant.</div>'}</div>
    </details>
  </div>`;
}

function renderAccounts() {
  const list = $('#account-list');
  list.innerHTML = state.accounts.map(accountHtml).join('');
  list.querySelectorAll('details').forEach((d) => {
    const id = d.closest('.acc').dataset.id;
    d.addEventListener('toggle', () => (d.open ? openAccounts.add(id) : openAccounts.delete(id)));
  });
}

function renderNames() {
  $('#name-a').value = state.people.a;
  $('#name-b').value = state.people.b;
}

function renderAll() {
  renderNames();
  renderExpenses();
  renderAccounts();
  renderHome();
}

function commit() {
  save();
  renderHome();
}

/* ---------- Événements : postes ---------- */

const exList = $('#expense-list');

exList.addEventListener('input', (ev) => {
  const card = ev.target.closest('.ex');
  if (!card) return;
  const e = expenseById(card.dataset.id);
  if (!e) return;
  if (ev.target.classList.contains('ex-label')) e.label = ev.target.value;
  if (ev.target.classList.contains('ex-amount')) e.amount = num(ev.target.value);
  commit();
});

// Libellés et montants : le profil se met à jour en fin de saisie
exList.addEventListener('change', (ev) => {
  const card = ev.target.closest('.ex');
  if (!card) return;
  if (ev.target.classList.contains('ex-amount')) {
    const e = expenseById(card.dataset.id);
    if (e) ev.target.value = amountText(e.amount);
  }
  renderAccounts();
});

exList.addEventListener('click', (ev) => {
  const card = ev.target.closest('.ex');
  if (!card) return;
  const e = expenseById(card.dataset.id);
  if (!e) return;

  const dot = ev.target.closest('.dot');
  if (dot) {
    const p = dot.dataset.p;
    e.payers = e.payers.includes(p) ? e.payers.filter((x) => x !== p) : [...e.payers, p].sort();
    const st = payState(e);
    const box = card.querySelector('.payers');
    box.dataset.state = st;
    box.querySelector('.pay-cap').textContent = payCaption(st);
    commit();
    return;
  }

  if (ev.target.closest('.ex-del')) {
    if (!confirm(`Supprimer « ${e.label.trim() || 'ce poste'} » ?`)) return;
    state.expenses = state.expenses.filter((x) => x.id !== e.id);
    state.accounts.forEach((a) => (a.items = a.items.filter((id) => id !== e.id)));
    save();
    renderAll();
  }
});

$('#add-expense').addEventListener('click', () => {
  const e = { id: uid(), label: '', amount: 0, payers: ['a', 'b'] };
  state.expenses.push(e);
  save();
  renderExpenses();
  renderAccounts();
  renderHome();
  const input = exList.querySelector(`.ex[data-id="${e.id}"] .ex-label`);
  if (input) { input.focus(); input.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
});

/* ---------- Événements : profil ---------- */

for (const p of ['a', 'b']) {
  $(`#name-${p}`).addEventListener('input', (ev) => {
    state.people[p] = ev.target.value;
    commit();
    renderExpenses();
    renderAccounts();
  });
}

const accList = $('#account-list');

accList.addEventListener('input', (ev) => {
  const card = ev.target.closest('.acc');
  if (!card) return;
  const acc = state.accounts.find((a) => a.id === card.dataset.id);
  if (!acc) return;

  if (ev.target.classList.contains('acc-name')) {
    acc.name = ev.target.value;
    commit();
  }
  if (ev.target.classList.contains('acc-split')) {
    acc.split = Math.round(num(ev.target.value));
    ev.target.style.setProperty('--p', acc.split + '%');
    card.querySelector('.la').textContent = `${nm('a')} ${acc.split} %`;
    card.querySelector('.lb').textContent = `${100 - acc.split} % ${nm('b')}`;
    commit();
  }
});

accList.addEventListener('change', (ev) => {
  const card = ev.target.closest('.acc');
  if (!card) return;
  const acc = state.accounts.find((a) => a.id === card.dataset.id);
  if (!acc) return;

  if (ev.target.classList.contains('acc-name')) {
    renderExpenses();
    renderAccounts();
    return;
  }
  if (ev.target.classList.contains('acc-item')) {
    const id = ev.target.value;
    state.accounts.forEach((a) => (a.items = a.items.filter((x) => x !== id)));
    if (ev.target.checked) acc.items.push(id);
    save();
    renderAccounts();
    renderExpenses();
    renderHome();
  }
});

accList.addEventListener('click', (ev) => {
  if (!ev.target.closest('.acc-del')) return;
  const card = ev.target.closest('.acc');
  const acc = state.accounts.find((a) => a.id === card.dataset.id);
  if (!acc) return;
  if (!confirm(`Supprimer « ${acc.name.trim() || 'ce compte'} » ? Ses postes resteront dans la liste.`)) return;
  state.accounts = state.accounts.filter((a) => a.id !== acc.id);
  openAccounts.delete(acc.id);
  save();
  renderAll();
});

$('#add-account').addEventListener('click', () => {
  const acc = { id: uid(), name: `Compte joint ${state.accounts.length + 1}`, split: 50, items: [] };
  state.accounts.push(acc);
  openAccounts.add(acc.id);
  save();
  renderAccounts();
  renderExpenses();
  renderHome();
  const input = accList.querySelector(`.acc[data-id="${acc.id}"] .acc-name`);
  if (input) { input.focus(); input.select(); input.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
});

/* ---------- Sauvegarde / restauration ---------- */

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
      if (!isValid(s)) throw new Error('format');
      if (!confirm('Remplacer les données actuelles par cette sauvegarde ?')) return;
      state = sanitize(s);
      save();
      renderAll();
    } catch (e) {
      alert('Ce fichier n\'est pas une sauvegarde valide.');
    } finally {
      ev.target.value = '';
    }
  };
  reader.readAsText(file);
});

$('#reset-data').addEventListener('click', () => {
  if (!confirm('Revenir aux valeurs de départ ? Toutes les modifications seront perdues.')) return;
  state = defaultState();
  openAccounts.clear();
  save();
  renderAll();
});

/* ---------- Navigation par swipe ---------- */

const pager = $('#pager');
const tabs = [...document.querySelectorAll('.tabs button')];
let current = 1;

function setActive(i) {
  current = i;
  tabs.forEach((b, k) => b.classList.toggle('active', k === i));
}

function go(i, smooth = true) {
  const left = i * pager.clientWidth;
  if (smooth) pager.scrollTo({ left, behavior: 'smooth' });
  else pager.scrollLeft = left;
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

/* ---------- Démarrage ---------- */

renderAll();
requestAnimationFrame(() => go(1, false));

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}
