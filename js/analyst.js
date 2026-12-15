// Analyst tools. The model (live mode) or the offline parser (snapshot mode) only
// chooses which tool to call with which arguments; the numbers come from engine.js.
import { optimize, sensitivity, comparisonRows, lastYearLanded, fmtCr, fmtINR, STATUS_LABEL } from './engine.js?v=5';

const scenarioProps = {
  strategy: { type: 'string', enum: ['split', 'single'], description: "'split' = cheapest eligible vendor per line; 'single' = best single vendor for everything." },
  qualified_only: { type: 'boolean', description: 'Only vendors that passed every must-pass questionnaire item.' },
  exclude_vendors: { type: 'array', items: { type: 'string' }, description: 'Vendor ids to exclude, e.g. ["E"].' },
  max_share_pct: { type: ['number', 'null'], description: 'Cap on any one vendor\'s share of total spend, in percent. null = no cap.' },
};

export const TOOLS = [
  { name: 'vendor_summary', description: 'Per vendor: coverage (lines quoted of 30), total landed value of quoted lines, qualification status, counts of review/assumed cells, warnings (expiry, injection, sum check).', input_schema: { type: 'object', properties: {}, additionalProperties: false } },
  { name: 'get_comparison', description: 'Normalized price matrix: ₹ per RFx unit, ex-GST, landed, with each cell\'s status, last year\'s landed price and the cheapest vendor. Filter by line ids, line group, or vendors.', input_schema: { type: 'object', properties: { lines: { type: 'array', items: { type: 'string' } }, group: { type: 'string', description: 'e.g. "3-ply box", "5-ply box", "Tapes & film"' }, vendors: { type: 'array', items: { type: 'string' } } }, additionalProperties: false } },
  { name: 'line_detail', description: 'Everything about one RFx line: each vendor\'s raw quote, source locator, transformation steps, assumptions, failed checks, alternatives and status.', input_schema: { type: 'object', properties: { line_id: { type: 'string' } }, required: ['line_id'], additionalProperties: false } },
  { name: 'qualification_status', description: 'Questionnaire results per vendor and question, with must-pass flags and certificate validity.', input_schema: { type: 'object', properties: {}, additionalProperties: false } },
  { name: 'optimize_award', description: 'Compute an award scenario: allocation per line, total, share per vendor, saving vs last year and vs the best single vendor, and which uncertain cells it relies on.', input_schema: { type: 'object', properties: scenarioProps, required: ['strategy'], additionalProperties: false } },
  { name: 'sensitivity_check', description: 'For an award scenario, replace each uncertain (review/assumed) cell with its alternative reading and report whether the award or total changes.', input_schema: { type: 'object', properties: scenarioProps, required: ['strategy'], additionalProperties: false } },
  { name: 'open_issues', description: 'All cells needing review, unresolved no-bids that need a clarification, and vendor-level flags (prompt injection, expiry, missing questionnaire).', input_schema: { type: 'object', properties: {}, additionalProperties: false } },
  { name: 'compare_last_year', description: 'Per line: last year\'s landed price vs the cheapest current landed price that is not awaiting review (optionally among a set of vendors), with % change and the unverified quotes left out.', input_schema: { type: 'object', properties: { vendors: { type: 'array', items: { type: 'string' } }, group: { type: 'string' } }, additionalProperties: false } },
  { name: 'render_table', description: 'Show a table to the buyer. Use values from earlier tool results only.', input_schema: { type: 'object', properties: { title: { type: 'string' }, columns: { type: 'array', items: { type: 'string' } }, rows: { type: 'array', items: { type: 'array', items: { type: ['string', 'number', 'null'] } } } }, required: ['columns', 'rows'], additionalProperties: false } },
  { name: 'render_chart', description: 'Show a bar or doughnut chart to the buyer. Use values from earlier tool results only.', input_schema: { type: 'object', properties: { title: { type: 'string' }, type: { type: 'string', enum: ['bar', 'doughnut', 'horizontalBar'] }, labels: { type: 'array', items: { type: 'string' } }, series: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, data: { type: 'array', items: { type: 'number' } } }, required: ['name', 'data'] } } }, required: ['type', 'labels', 'series'], additionalProperties: false } },
  { name: 'export_csv', description: 'Download a CSV for the buyer: the full comparison grid or the current award allocation.', input_schema: { type: 'object', properties: { what: { type: 'string', enum: ['comparison', 'award'] }, scenario: { type: 'object', properties: scenarioProps } }, required: ['what'], additionalProperties: false } },
];

const toSc = a => ({ strategy: a.strategy || 'split', qualifiedOnly: !!a.qualified_only, exclude: (a.exclude_vendors || []).map(s => s.toUpperCase().replace(/VENDOR\s*/, '')), maxSharePct: a.max_share_pct || null });
const r2 = x => x == null ? null : Math.round(x * 100) / 100;

export function awardSummary(grid, r) {
  return {
    scenario: r.scenario, eligible_vendors: r.eligible, total_landed: Math.round(r.total), total_display: fmtCr(r.total),
    last_year_same_lines: Math.round(r.lastYear), saving_vs_last_year: Math.round(r.savingVsLastYear), saving_vs_last_year_pct: r.lastYear ? +(100 * r.savingVsLastYear / r.lastYear).toFixed(1) : null,
    best_single_vendor: r.bestSingle ? { vendor: r.bestSingle.vid, total: Math.round(r.bestSingle.total), extra_cost_vs_this_award: Math.round(r.bestSingle.total - r.total) } : 'No single eligible vendor quoted every assigned line',
    share_by_vendor: Object.fromEntries(Object.entries(r.byVendor).map(([v, b]) => [v, { total: Math.round(b.total), share_pct: +(b.share * 100).toFixed(1), lines: b.lines.length }])),
    unassigned_lines: r.unassigned, notes: r.notes,
    relies_on_uncertain_cells: r.reliesOn.map(k => { const [l, v] = k.split('|'); return { line: l, vendor: v, status: grid.cells[l][v].status }; }),
    allocation: r.allocation.map(a => ({ line: a.line.id, vendor: a.vid, unit_price: r2(a.unit), qty: a.line.qty, total: Math.round(a.total), status: a.status })),
  };
}

export function sensitivitySummary(s) {
  return {
    award_total: Math.round(s.base.total), uncertain_cells_tested: new Set(s.results.map(r => r.lid + r.vid)).size, alternatives_tested: s.results.length,
    lines_robust: s.robustLines, lines_total: s.base.allocation.length,
    award_changes: s.flips.map(f => ({ line: f.lid, vendor: f.vid, status: f.status, alternative: f.reason, value_now: r2(f.base), alt_value: r2(f.alt), winner_now: f.before, winner_if_alt: f.after, lines_moved: f.moved, total_change: Math.round(f.delta) })),
    worst_case_total_increase: Math.round(s.maxDelta),
  };
}

export function issues(grid) {
  const out = { review_cells: [], clarifications_needed: [], vendor_flags: [] };
  for (const l of grid.ctx.rfx.lines) for (const c of Object.values(grid.cells[l.id])) {
    if (c.status === 'review') out.review_cells.push({ line: l.id, vendor: c.vid, value: r2(c.landed), failed_checks: c.checks.filter(k => !k.ok).map(k => `${k.name}: ${k.detail}`) });
    if (c.status === 'nobid' && c.needsClarification && !c.decision) out.clarifications_needed.push({ line: l.id, vendor: c.vid, reason: c.reason });
  }
  for (const v of Object.values(grid.vendorInfo)) {
    for (const f of v.flags) out.vendor_flags.push({ vendor: v.id, type: f.type, detail: f.detail });
    for (const w of v.warnings) out.vendor_flags.push({ vendor: v.id, type: 'warning', detail: w });
    if (v.qual.status !== 'pass') out.vendor_flags.push({ vendor: v.id, type: 'qualification', detail: `Qualification ${v.qual.status}: ` + v.qual.items.filter(i => i.q.must_pass && i.status !== 'pass').map(i => `${i.q.id} ${i.status} (${i.note})`).join('; ') });
  }
  return out;
}

// Execute a tool. `ui` receives render instructions (tables/charts/downloads).
export function runTool(name, args, grid, ui) {
  const rfx = grid.ctx.rfx;
  switch (name) {
    case 'vendor_summary':
      return Object.values(grid.vendorInfo).map(v => ({ vendor: v.id, name: v.name, lines_quoted: v.coverage, of: rfx.lines.length, total_landed_quoted_lines: Math.round(v.total), total_display: fmtCr(v.total), qualification: v.qual.status, review_cells: v.review, assumed_cells: v.assumed, warnings: v.warnings, prompt_injection_detected: !!v.injection, sum_check: v.sumCheck ? (v.sumCheck.ok ? 'matches stated total' : `MISMATCH: stated ${Math.round(v.sumCheck.stated)} vs computed ${Math.round(v.sumCheck.computed)}`) : 'no stated total' }));
    case 'get_comparison': {
      let lines = args.lines;
      if (args.group) lines = rfx.lines.filter(l => l.group.toLowerCase().includes(args.group.toLowerCase())).map(l => l.id);
      return comparisonRows(grid, { lines, vendors: args.vendors }).map(r => { const o = { ...r }; o.last_year = r2(o.last_year); return o; });
    }
    case 'line_detail': {
      const l = rfx.lines.find(x => x.id === (args.line_id || '').toUpperCase());
      if (!l) return { error: 'Unknown line id' };
      return { line: l, last_year_landed: r2(lastYearLanded(grid.ctx, l)), vendors: Object.values(grid.cells[l.id]).map(c => ({ vendor: c.vid, status: STATUS_LABEL[c.status], landed: r2(c.landed), quoted_text: c.x?.vendor_text, source: c.x?.source, steps: c.steps.map(s => `${s.label} → ${r2(s.value)}`), assumptions: c.assumptions, failed_checks: c.checks.filter(k => !k.ok).map(k => k.detail), alternatives: c.alts.map(a => ({ value: r2(a.landed), reason: a.reason })), reason: c.reason })) };
    }
    case 'qualification_status':
      return Object.values(grid.vendorInfo).map(v => ({ vendor: v.id, status: v.qual.status, items: v.qual.items.map(i => ({ q: i.q.id, must_pass: i.q.must_pass, result: i.status, answer: i.note })) }));
    case 'optimize_award': { const r = optimize(grid, toSc(args)); ui?.award?.(r); return awardSummary(grid, r); }
    case 'sensitivity_check': return sensitivitySummary(sensitivity(grid, toSc(args)));
    case 'open_issues': return issues(grid);
    case 'compare_last_year': {
      const vs = args.vendors?.length ? args.vendors : Object.keys(grid.vendorInfo);
      let ls = rfx.lines; if (args.group) ls = ls.filter(l => l.group.toLowerCase().includes(args.group.toLowerCase()));
      return ls.map(l => { const ly = lastYearLanded(grid.ctx, l); let best = null; const skipped = []; for (const v of vs) { const c = grid.cells[l.id][v]; const p = c?.landed; if (p == null) continue; if (c.status === 'review') { skipped.push(v); continue; } if (!best || p < best.p) best = { v, p }; } return { line: l.id, last_year: r2(ly), best_now: r2(best?.p), vendor: best?.v || null, change_pct: best && ly ? +(100 * (best.p - ly) / ly).toFixed(1) : null, unverified_quotes_left_out: skipped }; });
    }
    case 'render_table': ui?.table?.(args); return { shown: true };
    case 'render_chart': ui?.chart?.(args); return { shown: true };
    case 'export_csv': ui?.csv?.(args.what, args.scenario ? toSc(args.scenario) : null); return { downloaded: true };
    default: return { error: 'Unknown tool ' + name };
  }
}

// ---------------------------------------------------------------------------
// Offline parser: maps a question to tool calls with simple rules. It is a
// fallback for running the demo without a key, not a substitute for the model.
// ---------------------------------------------------------------------------
export function newContext() { return { qualifiedOnly: false, exclude: [], maxSharePct: null, strategy: 'split' }; }

export function plan(question, ctx, grid) {
  const q = question.toLowerCase();
  const ids = Object.keys(grid.vendorInfo);
  // Vendor letters count only as capitals ("Vendor C", "B and D"); names need a whole-word match.
  const vendorRe = new RegExp(`\\b[Vv]endors?\\s+(${ids.join('|')})\\b|\\b(${ids.join('|')})\\b(?=\\s*(?:'s|and|,|or|\\)|$|\\?))|(?<=(?:\\band|\\bor|,|&)\\s+)(${ids.join('|')})\\b`, 'g');
  const named = new Set();
  for (const m of question.matchAll(vendorRe)) named.add(m[1] || m[2] || m[3]);
  for (const v of Object.values(grid.vendorInfo)) { const w = v.name.toLowerCase().split(' ')[0]; if (w.length >= 4 && new RegExp(`\\b${w}\\b`).test(q)) named.add(v.id); }
  const changes = [];
  // Vendor letters must be written in capitals ("exclude E"), so "without a cap" is not read as vendor A.
  const lettersAfter = re => { const m = question.match(re); if (!m) return []; const clause = question.slice(m.index + m[0].length).split(/[.;?!]| but | then /i)[0]; return [...clause.matchAll(/\b([A-Z])\b/g)].map(z => z[1]).filter(v => ids.includes(v)); };
  for (const v of lettersAfter(/\b(exclude|excluding|without|except|drop|remove|leave out|ignore)\b\s*(vendors?)?/i)) if (!ctx.exclude.includes(v)) { ctx.exclude.push(v); changes.push(`excluding ${v}`); }
  for (const v of lettersAfter(/\b(include|add back|bring back|allow)\b\s*(vendors?)?/i)) if (ctx.exclude.includes(v)) { ctx.exclude = ctx.exclude.filter(z => z !== v); changes.push(`including ${v} again`); }
  if (/(reset|clear) (the )?(constraints|filters)|start over/.test(q)) { Object.assign(ctx, newContext()); changes.push('constraints reset'); }
  if (/(qualif|cleared|passed|pass)\w*.{0,30}(questionnaire|quality)|quality questionnaire|only qualified|qualified vendors|qualified only/.test(q)) { if (!ctx.qualifiedOnly) changes.push('qualified vendors only'); ctx.qualifiedOnly = true; }
  if (/(all vendors|regardless of (the )?questionnaire|ignore the questionnaire|including unqualified|unqualified vendors too)/.test(q)) { if (ctx.qualifiedOnly) changes.push('all vendors'); ctx.qualifiedOnly = false; }
  const cap = q.match(/(cap|max(?:imum)?|no more than|at most|limit|more than)\D{0,30}?(\d{1,2})\s*%/);
  if (cap) { ctx.maxSharePct = +cap[2]; changes.push(`cap ${cap[2]}% per vendor`); }
  if (/(no|remove|without|drop|lift) (a |the |any )?cap/.test(q)) { ctx.maxSharePct = null; changes.push('no cap'); }
  if (/(single|one|sole)[\s-](vendor|supplier|source)/.test(q)) { ctx.strategy = 'single'; changes.push('single vendor'); }
  if (/split|per line|cheapest per line|multi.?vendor|cherry/.test(q)) { ctx.strategy = 'split'; }
  const sc = { strategy: ctx.strategy, qualified_only: ctx.qualifiedOnly, exclude_vendors: [...ctx.exclude], max_share_pct: ctx.maxSharePct };
  const line = q.match(/\bl\s?-?(\d{1,2})\b|\bline\s*(\d{1,2})\b/);
  const calls = [];
  const intent = (re) => re.test(q);
  if (line) calls.push(['line_detail', { line_id: 'L' + String(line[1] || line[2]).padStart(2, '0') }]);
  else if (intent(/why/) && intent(/exclud|disqualif|not qualif|fail|reject|left out/)) calls.push(['qualification_status', {}]);
  else if (intent(/export|csv|download|excel/)) calls.push(['export_csv', { what: intent(/award|allocation|split/) ? 'award' : 'comparison', scenario: sc }]);
  else if (intent(/sensitiv|uncertain|how sure|confiden|robust|trust|what could change|risk/)) calls.push(['sensitivity_check', sc]);
  else if (intent(/issue|red flag|flag|problem|inject|suspicious|anomal|watch out|before (we )?award/)) calls.push(['open_issues', {}]);
  else if (intent(/what if|split|award|recommend|cheapest per line|allocat|scenario|cap|single vendor|one vendor|exclude|without|now |instead|go with|best option|should we/) || changes.length) { calls.push(['optimize_award', sc]); calls.push(['sensitivity_check', sc]); }
  else if (intent(/missing|no.?bid|didn.?t quote|not quote|coverage|gaps?|27 of/)) calls.push(['vendor_summary', {}]);
  else if (intent(/questionnaire|qualif|certif|iso|fsc|capacity|disqualif/)) calls.push(['qualification_status', {}]);
  else if (intent(/last year|vs ly|inflation|increase|compared to last|price change/)) calls.push(['compare_last_year', { vendors: named.size ? [...named] : undefined, group: groupOf(q) }]);
  else if (intent(/issue|review|flag|problem|inject|suspicious|wrong|anomal/)) calls.push(['open_issues', {}]);
  else if (intent(/compare|cheapest|rank|total|which vendor|lowest|price|chart|plot|cost/)) {
    if (groupOf(q) || named.size) calls.push(['get_comparison', { group: groupOf(q), vendors: named.size ? [...named] : undefined }]);
    else calls.push(['vendor_summary', {}]);
  }
  return { calls, changes, ctx: { ...ctx, exclude: [...ctx.exclude] } };
}
function groupOf(q) {
  if (/3.?ply/.test(q) && /die.?cut|mailer|tray/.test(q)) return '3-ply die-cut';
  if (/3.?ply/.test(q)) return '3-ply';
  if (/5.?ply/.test(q)) return '5-ply';
  if (/7.?ply/.test(q)) return '7-ply';
  if (/tape|film/.test(q)) return 'Tapes';
  if (/partition|pad/.test(q)) return 'Partitions';
  if (/roll/.test(q)) return 'Rolls';
  return undefined;
}
