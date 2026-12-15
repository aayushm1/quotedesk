// Deterministic engine. No model calls here: every number the buyer sees is
// computed by these functions from the extracted records, the RFx and history.

export const fmtNum = (x, d = 2) => x == null || isNaN(x) ? '—' : new Intl.NumberFormat('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d }).format(x);
export const fmtINR = (x, d = 2) => x == null || isNaN(x) ? '—' : '₹' + fmtNum(x, d);
export function fmtCr(x) {
  if (x == null || isNaN(x)) return '—';
  const s = x < 0 ? '-' : ''; const a = Math.abs(x);
  if (a >= 1e7) return `${s}₹${(a / 1e7).toFixed(2)} Cr`;
  if (a >= 1e5) return `${s}₹${(a / 1e5).toFixed(2)} L`;
  return s + '₹' + fmtNum(a, 0);
}
const median = arr => { if (!arr.length) return null; const s = [...arr].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const daysBetween = (a, b) => Math.round((new Date(b) - new Date(a)) / 86400000);

export const STATUS_LABEL = { auto: 'Auto-accepted', assumed: 'Assumption applied', review: 'Needs review', confirmed: 'Buyer confirmed', nobid: 'No bid' };

const UNIT_LABEL = { per_piece: 'per piece', per_100: 'per 100 pcs', per_1000: "per 1000 pcs", per_pack: 'per pack', per_kg: 'per kg', per_roll: 'per roll', same_as_last_year: '"same as last year"', lot: 'lot price' };

// Turn one extracted price (or an alternative reading of it) into ₹ per RFx unit, ex-GST, landed.
export function computePrice(x, line, vid, rec, ctx) {
  const steps = [], assumptions = [];
  const S = ctx.settings;
  let price = x.price, unit = x.price_unit, cur = x.currency || rec.currency || 'INR';
  if (unit === 'same_as_last_year') {
    const h = ctx.history[line.id];
    if (!h || h.supplier !== vid) return { error: `"Same as last year", but ${h ? `last year's supplier for ${line.id} was Vendor ${h.supplier}` : 'there is no PO history for this line'}, so there is no price to carry over.`, needsClarification: true };
    price = h.price; cur = 'INR'; unit = line.uom === 'pc' ? 'per_piece' : line.uom === 'kg' ? 'per_kg' : 'per_roll';
    steps.push({ label: `Last year's PO ${h.po_ref}`, value: price });
    assumptions.push(`"Same as last year" resolved to last year's PO price ${fmtINR(h.price)} (${h.po_ref}).`);
  }
  if (price == null || isNaN(price)) return { error: 'No price given.' };
  if (!steps.length) steps.push({ label: `Quoted ${cur === 'USD' ? 'USD ' + price : fmtINR(price)} ${UNIT_LABEL[unit] || unit}`, value: price, cur });
  if (cur === 'USD') {
    price = price * S.fx_usd_inr;
    steps.push({ label: `× FX ${S.fx_usd_inr} ₹/USD (${S.fx_date})`, value: price });
    assumptions.push(`USD converted at ${S.fx_usd_inr} ₹/USD (rate as of ${S.fx_date}).`);
  }
  switch (unit) {
    case 'per_100': price /= 100; steps.push({ label: '÷ 100 (per 100 pcs → per piece)', value: price }); break;
    case 'per_1000': price /= 1000; steps.push({ label: '÷ 1000 (per 1000 pcs → per piece)', value: price }); break;
    case 'per_pack':
      if (!x.pack_size) return { error: 'Priced per pack but the pack size is unknown.', needsClarification: true };
      price /= x.pack_size; steps.push({ label: `÷ ${x.pack_size} (pack of ${x.pack_size} → per piece)`, value: price });
      assumptions.push(x.price_basis_note || `Pack of ${x.pack_size} assumed.`);
      break;
    case 'per_kg':
      if (line.uom === 'kg') break;
      if (!line.weight_kg) return { error: 'Priced per kg but the RFx has no board weight for this line.', needsClarification: true };
      price *= line.weight_kg; steps.push({ label: `× ${line.weight_kg} kg/pc (RFx board weight)`, value: price });
      assumptions.push(`Per-kg rate converted with the RFx board weight of ${line.weight_kg} kg per piece.`);
      break;
    case 'lot': return { error: 'Lot price covering several lines; cannot split per line without a basis.', needsClarification: true };
    default: break;
  }
  const gst = rec.terms?.gst || {};
  if (gst.treatment === 'inclusive') {
    const r = gst.rate_pct ?? ctx.rfx.terms.gst_rate_pct;
    price /= 1 + r / 100; steps.push({ label: `÷ ${(1 + r / 100).toFixed(2)} (remove ${r}% GST; quote was GST-inclusive)`, value: price });
  } else if (gst.treatment !== 'exclusive') {
    assumptions.push('GST treatment not stated; assumed exclusive (as on last year\'s PO).');
  }
  const preFreight = price;
  const fr = rec.terms?.freight || {};
  if (fr.treatment === 'included') steps.push({ label: 'Freight included (delivered)', value: price });
  else if (fr.treatment === 'extra_fixed_pct' && fr.pct != null) { price *= 1 + fr.pct / 100; steps.push({ label: `+ ${fr.pct}% freight (stated)`, value: price }); }
  else {
    const p = S.default_freight_pct;
    price *= 1 + p / 100; steps.push({ label: `+ ${p}% freight (estimate)`, value: price });
    assumptions.push(`Freight is "${fr.treatment || 'unknown'}" with no rate; added ${p}%, last year's freight-to-value ratio.`);
  }
  for (const d of rec.terms?.discounts || []) {
    if (!d.conditional) { price *= 1 - d.pct / 100; steps.push({ label: `− ${d.pct}% discount (${d.condition})`, value: price }); }
  }
  if (S.include_terms_cost) {
    const pay = rec.terms?.payment || {};
    const adv = (pay.advance_pct || 0) / 100, credit = pay.credit_days ?? S.baseline_credit_days;
    const wdays = (1 - adv) * credit;
    const diff = S.baseline_credit_days - wdays;
    if (Math.abs(diff) > 0.5) {
      price *= 1 + (S.cost_of_capital_pct / 100) * diff / 365;
      steps.push({ label: `${diff > 0 ? '+' : '−'} cost of capital: ${Math.abs(diff).toFixed(0)} days earlier payment than Net ${S.baseline_credit_days} at ${S.cost_of_capital_pct}%/yr`, value: price });
    }
  }
  return { landed: price, preFreight, steps, assumptions };
}

export function qualification(vid, rec, ctx) {
  const out = { status: 'pass', items: [] };
  if (!rec) return { status: 'incomplete', items: [] };
  const today = ctx.rfx.evaluation_date;
  for (const q of ctx.rfx.questionnaire) {
    const a = (rec.questionnaire || []).find(z => z.qid === q.id) || { status: 'not_answered', answer: '' };
    let st = a.status === 'yes' ? 'pass' : a.status === 'no' ? 'fail' : 'incomplete';
    let note = a.answer || 'Not answered';
    if (q.id === 'Q1' && st === 'pass') {
      const cert = (rec.attachments || []).find(t => /iso/i.test(t.kind || t.name));
      if (!cert) { st = 'incomplete'; note += ' — no certificate attached'; }
      else if (cert.valid_until && cert.valid_until < today) { st = 'fail'; note += ` — attached certificate EXPIRED on ${cert.valid_until}`; }
      else note += cert.valid_until ? ` — certificate valid to ${cert.valid_until}` : '';
    }
    const statusRaw = a.status;
    out.items.push({ q, status: st, raw: statusRaw, note, evidence: a.evidence });
    if (q.must_pass) {
      if (st === 'fail') out.status = 'fail';
      else if (st === 'incomplete' && out.status !== 'fail') out.status = 'incomplete';
    }
  }
  return out;
}

export function buildGrid(ctx) {
  const { rfx, vendors, extractions, decisions } = ctx;
  const cells = {}, vendorInfo = {};
  for (const line of rfx.lines) cells[line.id] = {};
  for (const v of vendors) {
    const rec = extractions[v.id];
    const info = vendorInfo[v.id] = { id: v.id, name: v.name, rec, flags: [...(rec?.flags || [])], warnings: [] };
    info.qual = qualification(v.id, rec, ctx);
    for (const line of rfx.lines) {
      const xs = (rec?.lines || []).filter(z => z.rfx_line_id === line.id);
      const x = xs[0];
      const cell = { line, vid: v.id, x, checks: [], alts: [], assumptions: [], steps: [] };
      cells[line.id][v.id] = cell;
      if (!x) { cell.status = 'nobid'; cell.reason = 'Not quoted by this vendor.'; continue; }
      if (xs.length > 1) cell.checks.push({ ok: false, name: 'Duplicate', detail: `${xs.length} vendor rows mapped to ${line.id}; the first is used.` });
      const r = computePrice(x, line, v.id, rec, ctx);
      if (r.error) { cell.status = 'nobid'; cell.reason = r.error; cell.needsClarification = !!r.needsClarification; continue; }
      Object.assign(cell, { landed: r.landed, preFreight: r.preFreight, steps: r.steps, assumptions: r.assumptions });
      for (const alt of x.alternatives || []) {
        const ar = computePrice({ ...x, price: alt.price ?? x.price, price_unit: alt.price_unit || x.price_unit }, line, v.id, rec, ctx);
        if (!ar.error && Math.abs(ar.landed - r.landed) > 1e-6) cell.alts.push({ landed: ar.landed, reason: alt.reason, kind: 'reading' });
        else if (ar.error) cell.alts.push({ landed: null, reason: alt.reason + ' (' + ar.error + ')', kind: 'reading' });
      }
      if (x.confidence != null && x.confidence < 0.75) cell.checks.push({ ok: false, name: 'Low confidence', detail: `Extractor confidence ${x.confidence.toFixed(2)}. ${x.price_basis_note || ''}` });
      if (x.verifier_note) cell.checks.push({ ok: false, name: 'Verifier disagreement', detail: x.verifier_note });
      if (x.spec_deviation) cell.checks.push({ ok: false, name: 'Spec deviation', detail: x.spec_deviation });
      if (x.price_unit === 'per_pack') cell.checks.push({ ok: false, name: 'Unit ambiguity', detail: x.price_basis_note || 'Priced per pack.' });
      const h = ctx.history[line.id];
      if (h) {
        const ratio = r.preFreight / h.price;
        if (ratio < 0.5 || ratio > 2) {
          cell.checks.push({ ok: false, name: 'Decimal-slip check', detail: `${ratio.toFixed(2)}× last year's ₹${h.price}. Looks like a misplaced decimal.` });
          cell.alts.push({ landed: r.landed * (ratio < 0.5 ? 10 : 0.1), reason: ratio < 0.5 ? 'If the decimal point was misplaced (×10)' : 'If the decimal point was misplaced (÷10)', kind: 'slip' });
        } else cell.checks.push({ ok: true, name: 'Decimal-slip check', detail: `${ratio.toFixed(2)}× last year's price.` });
      }
    }
    // Vendor-level checks
    if (rec?.stated_total?.amount) {
      let sum = 0;
      for (const line of rfx.lines) { const c = cells[line.id][v.id]; if (c.preFreight != null && rec.terms?.gst?.treatment !== 'inclusive') sum += c.preFreight * line.qty; }
      const st = rec.stated_total.amount;
      const diff = Math.abs(sum - st) / st;
      info.sumCheck = { ok: diff < 0.005, stated: st, computed: sum, diff, evidence: rec.stated_total.evidence };
    }
    const vu = rec?.vendor?.valid_until;
    if (vu) { const d = daysBetween(rfx.evaluation_date, vu); if (d <= 30) info.warnings.push(`Quote expires ${vu} (${d} days from evaluation date).`); }
    else if (rec) info.warnings.push('No quote validity stated.');
    if ((rec?.flags || []).some(f => f.type === 'prompt_injection')) info.injection = true;
  }
  // Cross-vendor outlier check (needs every vendor's price)
  for (const line of rfx.lines) {
    const row = cells[line.id];
    for (const vid of Object.keys(row)) {
      const c = row[vid]; if (c.landed == null) continue;
      const peers = Object.values(row).filter(z => z.vid !== vid && z.landed != null && !z.checks.some(k => !k.ok && k.name === 'Decimal-slip check')).map(z => z.landed);
      const m = median(peers);
      if (m == null) continue;
      c.peerMedian = m;
      const r = c.landed / m;
      if (r < 0.7) { c.checks.push({ ok: false, name: 'Outlier check', detail: `${Math.round((1 - r) * 100)}% below the median of other vendors (${fmtINR(m)}). Suspiciously good; confirm spec and price.` }); c.alts.push({ landed: m, reason: 'If the true price is in line with other vendors', kind: 'outlier' }); }
      else if (r > 1.5) c.checks.push({ ok: true, name: 'Outlier check', detail: `${Math.round((r - 1) * 100)}% above peer median (high, not a blocker).` });
      else c.checks.push({ ok: true, name: 'Outlier check', detail: `Within range of peers (median ${fmtINR(m)}).` });
    }
  }
  // Freight-assumption alternative and status
  for (const line of rfx.lines) for (const c of Object.values(cells[line.id])) {
    if (c.landed != null && c.assumptions.some(a => a.startsWith('Freight'))) c.alts.push({ landed: c.preFreight * (1 + 2 * ctx.settings.default_freight_pct / 100), reason: `If freight is double the estimate (${2 * ctx.settings.default_freight_pct}%)`, kind: 'freight' });
    const d = decisions[`${line.id}|${c.vid}`];
    c.decision = d;
    if (d) {
      if (d.action === 'nobid') { c.status = 'nobid'; c.reason = 'Marked no-bid by buyer. ' + (d.note || ''); c.landed = null; continue; }
      if (d.action === 'override') { c.origLanded = c.landed; c.landed = d.value; c.steps = [...c.steps, { label: `Buyer override: ${d.note || 'value set by buyer'}`, value: d.value }]; }
      if (d.action === 'alt' && c.alts[d.altIndex]) { c.origLanded = c.landed; c.landed = c.alts[d.altIndex].landed; c.steps = [...c.steps, { label: `Buyer chose alternative: ${c.alts[d.altIndex].reason}`, value: c.landed }]; }
      if (c.landed != null) { c.status = 'confirmed'; continue; }
    }
    if (c.status === 'nobid') continue;
    if (c.checks.some(k => !k.ok)) c.status = 'review';
    else if (c.assumptions.length) c.status = 'assumed';
    else c.status = 'auto';
  }
  for (const v of vendors) {
    const info = vendorInfo[v.id];
    const quoted = rfx.lines.filter(l => cells[l.id][v.id].landed != null);
    info.coverage = quoted.length;
    info.total = quoted.reduce((s, l) => s + cells[l.id][v.id].landed * l.qty, 0);
    info.review = rfx.lines.filter(l => cells[l.id][v.id].status === 'review').length;
    info.assumed = rfx.lines.filter(l => cells[l.id][v.id].status === 'assumed').length;
  }
  return { cells, vendorInfo, ctx };
}

export function lastYearLanded(ctx, line) {
  const h = ctx.history[line.id];
  return h ? h.price * (1 + (h.freight_pct || 0) / 100) : null;
}

export function eligibleVendors(grid, sc) {
  return Object.values(grid.vendorInfo).filter(v => !(sc.exclude || []).includes(v.id) && (!sc.qualifiedOnly || v.qual.status === 'pass')).map(v => v.id);
}

// Award optimizer. strategy 'split' = cheapest eligible vendor per line, subject to
// an optional cap on any one vendor's share of spend; 'single' = best single vendor.
export function optimize(grid, sc, override) {
  const { rfx } = grid.ctx;
  const elig = eligibleVendors(grid, sc);
  const price = (lid, vid) => override && override.lid === lid && override.vid === vid ? override.landed : grid.cells[lid][vid].landed;
  const res = { scenario: { ...sc, exclude: [...(sc.exclude || [])] }, eligible: elig, allocation: [], unassigned: [], byVendor: {}, notes: [] };
  const lines = rfx.lines;
  if (sc.strategy === 'single') {
    const totals = elig.map(vid => {
      const cov = lines.filter(l => price(l.id, vid) != null);
      return { vid, coverage: cov.length, total: cov.reduce((s, l) => s + price(l.id, vid) * l.qty, 0) };
    }).filter(t => t.coverage > 0).sort((a, b) => (b.coverage - a.coverage) || (a.total - b.total));
    res.singleRanking = totals;
    const best = totals[0];
    if (!best) { res.unassigned = lines.map(l => l.id); res.total = 0; return finish(res); }
    for (const l of lines) {
      const p = price(l.id, best.vid);
      if (p == null) res.unassigned.push(l.id);
      else res.allocation.push({ line: l, vid: best.vid, unit: p, total: p * l.qty, status: grid.cells[l.id][best.vid].status });
    }
    if (res.unassigned.length) res.notes.push(`Vendor ${best.vid} did not quote ${res.unassigned.join(', ')}; those lines need a second source.`);
    return finish(res);
  }
  const options = lines.map(l => ({ l, opts: elig.map(vid => ({ vid, p: price(l.id, vid) })).filter(o => o.p != null).sort((a, b) => a.p - b.p) }));
  const est = options.reduce((s, o) => s + (o.opts[0] ? o.opts[0].p * o.l.qty : 0), 0);
  const cap = sc.maxSharePct ? est * sc.maxSharePct / 100 * 1.0 : Infinity;
  const spent = {};
  // Assign lines with the highest regret (2nd best − best) first so the cap bites on cheap-to-move lines.
  const order = [...options].sort((a, b) => regret(b) - regret(a));
  for (const o of order) {
    if (!o.opts.length) { res.unassigned.push(o.l.id); continue; }
    let pick = o.opts.find(z => (spent[z.vid] || 0) + z.p * o.l.qty <= cap);
    if (!pick) { pick = o.opts[0]; res.notes.push(`${o.l.id}: every eligible vendor would exceed the ${sc.maxSharePct}% cap; assigned to the cheapest (${pick.vid}).`); }
    spent[pick.vid] = (spent[pick.vid] || 0) + pick.p * o.l.qty;
    res.allocation.push({ line: o.l, vid: pick.vid, unit: pick.p, total: pick.p * o.l.qty, status: grid.cells[o.l.id][pick.vid].status, cheapest: o.opts[0].vid, cheapestUnit: o.opts[0].p });
  }
  res.allocation.sort((a, b) => a.line.id.localeCompare(b.line.id));
  if (sc.maxSharePct) res.notes.push(`Share cap ${sc.maxSharePct}% applied with a regret-greedy heuristic (cap measured against the uncapped cheapest-per-line total of ${fmtCr(est)}).`);
  return finish(res);

  function regret(o) { return o.opts.length > 1 ? (o.opts[1].p - o.opts[0].p) * o.l.qty : Infinity; }
  function finish(r) {
    r.total = r.allocation.reduce((s, a) => s + a.total, 0);
    for (const a of r.allocation) { const b = r.byVendor[a.vid] ||= { total: 0, lines: [] }; b.total += a.total; b.lines.push(a.line.id); }
    for (const b of Object.values(r.byVendor)) b.share = r.total ? b.total / r.total : 0;
    r.lastYear = r.allocation.reduce((s, a) => s + (lastYearLanded(grid.ctx, a.line) || 0) * a.line.qty, 0);
    r.savingVsLastYear = r.lastYear - r.total;
    // Best single vendor on the same set of lines, for comparison.
    const set = r.allocation.map(a => a.line);
    let best = null;
    for (const vid of r.eligible) {
      if (set.every(l => price(l.id, vid) != null)) {
        const t = set.reduce((s, l) => s + price(l.id, vid) * l.qty, 0);
        if (!best || t < best.total) best = { vid, total: t };
      }
    }
    r.bestSingle = best;
    r.reliesOn = r.allocation.filter(a => a.status === 'review' || a.status === 'assumed').map(a => `${a.line.id}|${a.vid}`);
    return r;
  }
}

// Would the award change if an uncertain cell took its alternative value?
export function sensitivity(grid, sc) {
  const base = optimize(grid, sc);
  const elig = new Set(base.eligible);
  const results = [];
  for (const line of grid.ctx.rfx.lines) {
    for (const [vid, c] of Object.entries(grid.cells[line.id])) {
      if (!elig.has(vid) || c.landed == null || !(c.status === 'review' || c.status === 'assumed')) continue;
      for (const alt of c.alts) {
        if (alt.landed == null) continue;
        const r = optimize(grid, sc, { lid: line.id, vid, landed: alt.landed });
        const before = base.allocation.find(a => a.line.id === line.id)?.vid;
        const after = r.allocation.find(a => a.line.id === line.id)?.vid;
        const moved = base.allocation.filter(a => r.allocation.find(b => b.line.id === a.line.id)?.vid !== a.vid).map(a => a.line.id);
        results.push({ lid: line.id, vid, status: c.status, reason: alt.reason, base: c.landed, alt: alt.landed, before, after, moved, delta: r.total - base.total, changes: moved.length > 0 });
      }
    }
  }
  const flips = results.filter(r => r.changes);
  const robustLines = base.allocation.filter(a => !flips.some(f => f.moved.includes(a.line.id))).length;
  return { base, results, flips, robustLines, maxDelta: results.reduce((m, r) => Math.max(m, r.delta), 0) };
}

export function comparisonRows(grid, { vendors, lines } = {}) {
  const { rfx } = grid.ctx;
  const ls = lines ? rfx.lines.filter(l => lines.includes(l.id)) : rfx.lines;
  const vs = vendors || Object.keys(grid.vendorInfo);
  return ls.map(l => {
    const row = { line: l.id, description: l.description, uom: l.uom, qty: l.qty, last_year: lastYearLanded(grid.ctx, l) };
    let best = null;
    for (const v of vs) {
      const c = grid.cells[l.id][v];
      row[v] = c.landed == null ? null : +c.landed.toFixed(2);
      row[v + '_status'] = c.status;
      if (c.landed != null && (!best || c.landed < best.p)) best = { v, p: c.landed };
    }
    row.cheapest = best?.v || null;
    return row;
  });
}

export function scoreAgainstTruth(grid, truth) {
  const out = {};
  for (const [vid, lines] of Object.entries(truth.landed)) {
    let ok = 0, n = 0; const misses = [];
    for (const line of grid.ctx.rfx.lines) {
      const t = lines[line.id]; const c = grid.cells[line.id]?.[vid];
      if (!c) continue;
      const got = c.origLanded ?? c.landed;
      if (t == null && got == null) continue;
      n++;
      if (t != null && got != null && Math.abs(got - t) / t < 0.01) ok++;
      else misses.push({ lid: line.id, expected: t, got, status: c.status });
    }
    out[vid] = { ok, n, misses };
  }
  return out;
}
