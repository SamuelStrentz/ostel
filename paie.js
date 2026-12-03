/* ============================================================
   Ostel — lecture d'une fiche de paie PDF, sur le téléphone.
   Le fichier n'est jamais envoyé ni conservé : on en extrait le texte,
   on y repère les montants, puis on l'oublie.
   ============================================================ */

const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/';
let pdfjs = null;

async function loadPdfjs() {
  if (pdfjs) return pdfjs;
  pdfjs = await import(PDFJS + 'pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.mjs';
  return pdfjs;
}

// Texte du PDF, ligne par ligne
export async function pdfText(file, lib) {
  const pdf = lib || (await loadPdfjs());
  const data = new Uint8Array(await file.arrayBuffer());
  const doc = await pdf.getDocument({ data, isEvalSupported: false }).promise;
  let text = '';
  // Une fiche de paie tient sur la première page (la suivante est souvent un duplicata)
  const page = await doc.getPage(1);
  const content = await page.getTextContent();
  for (const it of content.items) text += it.str + (it.hasEOL ? '\n' : ' ');
  await doc.destroy();
  return text;
}

const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const NUM = '-?\\d{1,3}(?:[  \\u202f]?\\d{3})*(?:[.,]\\d{1,4})?';
const toNum = (s) => parseFloat(String(s).replace(/[   ]/g, '').replace(',', '.'));
const r2 = (n) => Math.round(n * 100) / 100;
const norm = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function lastMatch(text, re) {
  let m;
  let last = null;
  const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
  while ((m = g.exec(text))) last = m;
  return last;
}
const numbersIn = (s) => (s.match(new RegExp(NUM, 'g')) || []).map(toNum).filter((n) => isFinite(n));

// Repère les montants d'un bulletin de paie français
export function parsePayslip(raw) {
  const text = raw.replace(/\r/g, '');
  const flat = norm(text);
  const out = {};

  // Période
  const per = flat.match(/periode\s*:?\s*(?:du\s*)?(janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre)\s+(\d{4})/);
  if (per) {
    const i = MOIS.map(norm).indexOf(per[1]);
    out.ym = `${per[2]}-${String(i + 1).padStart(2, '0')}`;
  } else {
    const d = flat.match(/periode[^\n]*?\d{2}\/(\d{2})\/(\d{4})/);
    if (d) out.ym = `${d[2]}-${d[1]}`;
  }

  const pick = (re) => { const m = lastMatch(flat, re); return m ? toNum(m[1]) : null; };

  out.nap = pick(new RegExp(`net\\s+a\\s+payer(?!\\s+avant)(?:\\s+au\\s+salarie)?[^\\d\\n-]{0,12}(${NUM})`));
  out.net = pick(new RegExp(`net\\s+(?:a\\s+payer\\s+)?avant\\s+impot(?:\\s+sur\\s+le\\s+revenu)?[^\\d\\n]{0,12}(${NUM})`));
  const brut = pick(new RegExp(`(?:salaire|total)\\s+brut[^\\d\\n]{0,12}(${NUM})`));
  const base = pick(new RegExp(`(?:appointements?|salaire)\\s+de\\s+base[^\\d\\n]{0,12}(${NUM})`));
  out.ni = pick(new RegExp(`net\\s+imposable\\s*:?\\s*(${NUM})`));

  // Ligne du prélèvement à la source : base (net imposable), taux, montant
  const pasLine = text.split('\n').find((l) => /pr[ée]lev[ée]e?\s+[àa]\s+la\s+source|\bPAS\b/i.test(l) && numbersIn(l).length >= 2);
  if (pasLine) {
    const after = pasLine.replace(/^.*?(source|PAS)\b/i, '');
    const nums = numbersIn(after).map(Math.abs);
    if (nums.length >= 3) {
      out.pas = nums[nums.length - 1];
      if (!out.ni && nums[0] > 100) out.ni = nums[0];
      const taux = nums.find((n, i) => i > 0 && i < nums.length - 1 && n < 50);
      if (taux != null) out.tauxPas = taux;
    } else if (nums.length) out.pas = nums[nums.length - 1];
  }

  if (brut != null) {
    // Brut fixe = salaire de base ; brut variable = brut réel du mois (base + primes…)
    out.bv = r2(brut);
    out.bf = base != null ? r2(base) : r2(brut);
  }

  // Coût global (super brut) : en ligne, ou dans le tableau récapitulatif
  // (… net imposable, charges patronales, coût global …) où coût ≈ brut + charges patronales
  out.sb = pick(new RegExp(`co[uû]t\\s+(?:global|total(?:\\s+employeur)?)\\s*:?\\s*(${NUM})`));
  if (out.sb == null && brut != null) {
    const toks = numbersIn(text);
    outer: for (let i = 0; i < toks.length; i++) {
      const ch = toks[i];
      if (!(ch > 0)) continue;
      for (const gap of [1, 2]) {
        const cg = toks[i + gap];
        if (cg > brut && Math.abs(cg - (brut + ch)) < 2) { out.sb = cg; break outer; }
      }
    }
  }

  // Cohérence : net à payer ≈ net avant impôt − prélèvement
  if (out.nap == null && out.net != null && out.pas != null) out.nap = r2(out.net - out.pas);
  if (out.pas == null && out.net != null && out.nap != null && out.net >= out.nap) out.pas = r2(out.net - out.nap);

  for (const k of Object.keys(out)) if (out[k] == null || Number.isNaN(out[k])) delete out[k];
  return out;
}
