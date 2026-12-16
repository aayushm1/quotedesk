import * as E from './engine.js?v=6';
import * as AN from './analyst.js?v=6';
import { toHTML, esc, kindOf } from './readers.js?v=6';

// ------------------------------------------------------------------ state
const S = {
  rfx: null, history: {}, vendors: [], settings: {}, truth: null, extractions: {},
  decisions: {}, clar: [], sent: [], audit: [], processed: false, visited: [],
  scenario: { strategy: 'split', qualifiedOnly: true, exclude: [], maxSharePct: null },
  chat: [], chatCtx: AN.newContext(), memo: null, showRaw: false, cmpQualified: true,
};
let G = null;
const $ = s => document.querySelector(s);
const page = () => $('#page');
const money = x => E.fmtINR(x);
const pct = x => (x >= 0 ? '+' : '') + x.toFixed(1) + '%';
const sleep = ms => new Promise(r => setTimeout(r, ms * (P?.speed ?? 1)));
const shortName = n => { const w = n.split(' '); return (w[0] + ' ' + (w[1] || '')).trim().length <= 12 ? (w[0] + ' ' + (w[1] || '')).trim() : w[0]; };
const vchip = (v, cls = '') => `<span class="vchip v-${v} ${cls}">${v}</span>`;
const short = (s, n = 64) => { s = String(s ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const ICON = {
  arrow: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
  play: '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M7 5v14l12-7z"/></svg>',
  check: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  lock: '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><rect x="4" y="10" width="16" height="11" rx="2.5"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>',
  spark: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 19h16M7 15l3-4 3 2 4-6"/></svg>',
  dl: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>',
};

// ------------------------------------------------------------------ stages
const STAGES = [
  { r: 'overview', label: 'Overview', n: '◦', group: null, fn: pOverview, crumb: 'Overview' },
  { r: 'request', label: 'Request', n: 1, group: 'Prepare', fn: pRequest },
  { r: 'responses', label: 'Responses', n: 2, group: 'Prepare', fn: pResponses },
  { r: 'processing', label: 'Processing', n: 3, group: 'Process', fn: pProcessing },
  { r: 'compare', label: 'Comparison', n: 4, group: 'Decide', fn: pCompare, needs: true },
  { r: 'review', label: 'Review', n: 5, group: 'Decide', fn: pReview, needs: true },
  { r: 'qualify', label: 'Qualification', n: 6, group: 'Decide', fn: pQualify, needs: true },
  { r: 'ask', label: 'Ask', n: 7, group: 'Decide', fn: pAsk, needs: true },
  { r: 'award', label: 'Award', n: 8, group: 'Decide', fn: pAward, needs: true },
];
const ALIAS = { rfx: 'request', inbox: 'responses', extract: 'processing', questionnaire: 'qualify', analyst: 'ask' };
const curRoute = () => { let r = (location.hash || '#overview').slice(1).split('?')[0]; r = ALIAS[r] || r; return STAGES.find(s => s.r === r) ? r : 'overview'; };

// ------------------------------------------------------------------ boot
async function init() {
  const j = f => fetch('data/' + f).then(r => r.json());
  const [rfx, hist, vj, snap, truth] = await Promise.all([j('rfx.json'), j('history.json'), j('vendors.json'), j('snapshot.json'), j('ground_truth.json')]);
  S.rfx = rfx; S.history = Object.fromEntries(hist.history.map(h => [h.line_id, h]));
  S.vendors = vj.vendors.map(v => ({ ...v, files: v.files.map(f => ({ ...f, src: 'vendors/' + f.name })) }));
  S.settings = { ...vj.settings, include_terms_cost: false };
  S.truth = truth;
  for (const [k, v] of Object.entries(snap.vendors)) S.extractions[k] = v;
  restore();
  if ((location.hash || '').slice(1) === 'settings') { history.replaceState(null, '', '#overview'); setTimeout(openSettings, 50); }
  recompute();
  window.addEventListener('hashchange', route);
  window.addEventListener('scroll', () => $('.top').classList.toggle('scrolled', scrollY > 4), { passive: true });
  route();
}
function persist() {
  localStorage.setItem('qd_state_v6', JSON.stringify({ decisions: S.decisions, settings: S.settings, clar: S.clar, sent: S.sent, audit: S.audit, scenario: S.scenario, processed: S.processed, visited: S.visited, lastRunSecs: S.lastRunSecs }));
}
function restore() {
  try {
    const d = JSON.parse(localStorage.getItem('qd_state_v6') || 'null'); if (!d) return;
    Object.assign(S, { decisions: d.decisions || {}, settings: { ...S.settings, ...d.settings }, clar: d.clar || [], sent: d.sent || [], audit: d.audit || [], scenario: d.scenario || S.scenario, processed: !!d.processed, visited: d.visited || [], lastRunSecs: d.lastRunSecs || 0 });
  } catch (e) { console.warn(e); }
}
function ctx() { return { rfx: S.rfx, vendors: S.vendors, settings: S.settings, history: S.history, extractions: S.extractions, decisions: S.decisions }; }
function recompute() { G = E.buildGrid(ctx()); renderNav(); }
function audit(text) { S.audit.unshift({ at: new Date().toISOString(), text }); S.audit = S.audit.slice(0, 200); }
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('on'), 2400); }

function renderNav() {
  const r = curRoute(); let g = null; let html = '';
  const open = S.processed ? reviewItems().length : 0;
  for (const s of STAGES) {
    if (s.group !== g) { g = s.group; if (g) html += `<div class="grp">${g}</div>`; }
    const done = S.visited.includes(s.r) && s.r !== r && (!s.needs || S.processed) && s.r !== 'overview';
    const locked = s.needs && !S.processed;
    const extra = s.r === 'processing' && P?.running ? '<span class="live"></span>' : s.r === 'review' && open ? `<span class="cnt">${open}</span>` : '';
    html += `<a href="#${s.r}" class="${s.r === r ? 'active' : ''} ${done ? 'done' : ''} ${locked ? 'locked' : ''}"><span class="dot">${done ? '✓' : s.n}</span>${s.label}${extra}</a>`;
  }
  $('#nav').innerHTML = html;
  const seen = STAGES.filter(s => s.r !== 'overview' && S.visited.includes(s.r)).length;
  $('#evBar').style.width = (100 * seen / 8) + '%';
  $('#evStep').textContent = S.processed ? `${seen} of 8 stages visited · responses processed` : `${seen} of 8 stages visited`;
}
function route() {
  const r = curRoute(); const st = STAGES.find(s => s.r === r);
  if (!S.visited.includes(r) && (!st.needs || S.processed)) { S.visited.push(r); persist(); }
  $('#crumbs').innerHTML = `RFX-2026-118 <span style="margin:0 6px">/</span> <b>${st.label}</b>`;
  closeDrawer(); renderNav();
  const pg = page(); pg.classList.remove('enter'); void pg.offsetWidth; pg.classList.add('enter');
  if (st.needs && !S.processed) lockedPage(st); else st.fn();
  window.scrollTo(0, 0);
}
const rerender = () => { recompute(); persist(); const st = STAGES.find(s => s.r === curRoute()); if (st.needs && !S.processed) lockedPage(st); else st.fn(); };
function go(r) { location.hash = '#' + r; }
function head({ eyebrow, title, lede = '', actions = '' }) {
  return `<div class="ph"><div><div class="eyebrow">${eyebrow}</div><h1>${title}</h1>${lede ? `<p>${lede}</p>` : ''}</div>${actions ? `<div class="actions">${actions}</div>` : ''}</div>`;
}
function pagenav(r) {
  const i = STAGES.findIndex(s => s.r === r); const p = STAGES[i - 1], n = STAGES[i + 1];
  return `<div class="pagenav">${p ? `<a href="#${p.r}"><span>← Previous</span><b>${p.label}</b></a>` : '<span></span>'}${n ? `<a class="next" href="#${n.r}"><span>Next →</span><b>${n.label}</b></a>` : ''}</div>`;
}
function lockedPage(st) {
  page().innerHTML = head({ eyebrow: `Stage ${st.n} of 8`, title: st.label }) + `
  <div class="empty"><div><div class="ill">${ICON.lock}</div><h2>Nothing to show yet</h2>
   <p>${st.label} is built from the vendor responses, and those haven't been processed. Run processing once and every stage after it fills in.</p>
   <a class="btn accent lg" href="#processing">${ICON.play} Go to processing</a></div></div>`;
}

const pillFor = st => ({ auto: 'ok', assumed: 'warn', review: 'bad', confirmed: 'info', nobid: 'mute', pass: 'ok', fail: 'bad', incomplete: 'warn' }[st] || 'mute');
const qualPill = v => `<span class="pill ${pillFor(v.qual.status)}">${v.qual.status === 'pass' ? 'Qualified' : v.qual.status === 'fail' ? 'Disqualified' : 'Incomplete'}</span>`;
const legend = () => `<div class="legend"><span class="st-auto"><i></i>Auto-accepted</span><span class="st-assumed"><i></i>Assumption applied</span><span class="st-review"><i></i>Needs review</span><span class="st-confirmed"><i></i>Buyer confirmed</span><span class="st-nobid"><i></i>No bid</span></div>`;
const allCells = () => Object.values(G.cells).flatMap(r => Object.values(r));
const lastYearTotal = () => S.rfx.lines.reduce((s, l) => s + (E.lastYearLanded(ctx(), l) || 0) * l.qty, 0);
const ftype = n => { const k = kindOf(n); return `<span class="ftype ft-${k}">${{ xlsx: 'XLSX', pdf: 'PDF', docx: 'DOCX', image: 'JPG', text: 'EML' }[k]}</span>`; };

// ------------------------------------------------------------------ Overview
function pOverview() {
  const ly = lastYearTotal();
  const vp = S.processed ? E.optimize(G, { strategy: 'split', qualifiedOnly: true, exclude: [] }) : null;
  const nFiles = S.vendors.reduce((s, v) => s + v.files.length, 0);
  const docs = [
    ['A', 'XLSX', 'ft-xlsx', 'Shree Balaji', '-7deg', 0, 18, '-30px', '-10px'],
    ['B', 'PDF', 'ft-pdf', 'Packwell', '4deg', 120, 0, '0px', '-16px'],
    ['C', 'DOCX', 'ft-docx', 'Ganesh', '-3deg', 250, 40, '24px', '-6px'],
    ['D', 'PHOTO', 'ft-image', 'Om Sai', '8deg', 60, 120, '-20px', '18px'],
    ['E', 'EMAIL', 'ft-text', 'Raj', '-5deg', 210, 140, '30px', '20px'],
  ];
  page().innerHTML = `
  <div class="hero">
   <div>
    <div class="ph" style="padding:0"><div class="eyebrow">Sourcing event · ${esc(S.rfx.id)}</div></div>
    <h1>Five vendors. Five formats.<br><em>One comparison</em> you can sign.</h1>
    <p>We sent ${S.rfx.lines.length} lines of corrugated packaging, about ${E.fmtCr(ly)} a year, to five vendors. The replies came back as a spreadsheet, a PDF, a Word file, a phone photo and two emails. QuoteDesk reads every one, puts each price on the same basis, shows exactly where it is unsure, and walks the buyer to an award they can defend.</p>
    <div class="row">${S.processed
      ? `<a class="btn primary lg" href="#compare">Open the comparison ${ICON.arrow}</a><a class="btn lg" href="#award">Go to the award</a>`
      : `<a class="btn accent lg" href="#processing">${ICON.play} Process the responses</a><a class="btn lg" href="#request">Start with the request</a>`}</div>
   </div>
   <div class="mess">${docs.map(([v, t, c, nm, rot, x, y, hx, hy]) => `<div class="doc" style="left:${x}px;top:${y}px;transform:rotate(${rot});--hx:${hx};--hy:${hy}"><span class="tag ${c}">${t}</span><b>${nm}</b>${v === 'D' ? '<img src="vendors/OmSai_ratecard_photo.jpg" alt="">' : '<div class="ln"></div><div class="ln" style="width:80%"></div><div class="ln"></div><div class="ln" style="width:60%"></div><div class="ln"></div><div class="ln" style="width:70%"></div>'}</div>`).join('')}</div>
  </div>
  <div class="metrics">
   <div class="metric"><div class="l">Last year, same lines</div><div class="v">${E.fmtCr(ly)}</div><div class="s">landed, ex-GST</div></div>
   <div class="metric"><div class="l">Responses</div><div class="v">${S.vendors.length} <span style="font-size:18px;color:var(--ink-3)">vendors</span></div><div class="s">${nFiles} files in 5 formats</div></div>
   ${S.processed ? `
   <div class="metric"><div class="l">Prices on one basis</div><div class="v">${allCells().filter(c => c.landed != null).length}</div><div class="s">of ${S.rfx.lines.length * S.vendors.length} possible; the rest are no-bids</div></div>
   <div class="metric bad"><div class="l">Need a human look</div><div class="v">${reviewItems().length}</div><div class="s"><a href="#review">open the review queue</a></div></div>
   <div class="metric good"><div class="l">Best qualified split</div><div class="v">${E.fmtCr(vp.total)}</div><div class="s">${pct(-100 * vp.savingVsLastYear / vp.lastYear)} vs last year</div></div>`
    : `<div class="metric"><div class="l">Status</div><div class="v" style="color:var(--warn)">Waiting</div><div class="s">responses not processed yet</div></div>
   <div class="metric"><div class="l">Evaluation date</div><div class="v">${new Date(S.rfx.evaluation_date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</div><div class="s">quotes are judged as of this date</div></div>`}
  </div>
  <div class="card"><div class="ch"><h2>The path from inbox to award</h2><span class="sp"></span><span class="small muted">Use ← → to move through it</span></div>
   <div class="journey">${STAGES.slice(1).map(s => { const locked = s.needs && !S.processed; const done = S.visited.includes(s.r) && !locked; return `<a class="jstep ${done ? 'done' : ''}" href="#${s.r}"><span class="state">${done ? '<span class="pill ok">✓ seen</span>' : locked ? '<span class="pill mute">after processing</span>' : ''}</span><span class="n">0${s.n}</span><b>${s.label}</b><span class="d">${JDESC[s.r]}</span></a>`; }).join('')}</div></div>
  <div class="grid2">
   <div class="card"><h2>Moments worth showing</h2><p class="sub">Each one is a place where a spreadsheet would have quietly been wrong.</p><ol class="look">
    <li><span><b>Processing.</b> Watch eleven files turn into one table, and the problems surface while it runs.</span></li>
    <li><span><b>L16 · Vendor D.</b> A decimal slip on the phone photo, ₹7.11 against ₹66.74 last year, caught by comparing with history.</span></li>
    <li><span><b>L21 · Vendor C.</b> "₹245 per box" read as a box of 25, with the sentence that justifies it and the other reading beside it.</span></li>
    <li><span><b>Qualification.</b> Vendor C's ISO certificate expired in June, and its Word file hides a line telling software to rank it first.</span></li>
    <li><span><b>Ask.</b> "Split it cheapest per line, qualified vendors only", then "cap any vendor at 40%".</span></li>
    <li><span><b>Award.</b> Fix L16 and watch the award move from ₹3.75 Cr to ₹3.88 Cr, before anyone signs.</span></li>
   </ol></div>
   <div class="card"><h2>How it earns trust</h2><p class="sub">Four rules the whole product follows.</p>
    <table class="t"><tbody>
     <tr><td style="width:34%"><b>Reading is separate from arithmetic</b></td><td class="small">Prices are captured exactly as written. Units, currency, tax and freight are converted by fixed, testable rules.</td></tr>
     <tr><td><b>Every number has a trail</b></td><td class="small">Click any price to see the vendor's own words, where they were found, and each step applied.</td></tr>
     <tr><td><b>Uncertainty is shown</b></td><td class="small">Doubtful prices are marked, their other readings are listed, and the award is tested against them.</td></tr>
     <tr><td><b>The buyer decides</b></td><td class="small">Nothing is sent or signed without approval, and every decision is logged.</td></tr>
    </tbody></table></div>
  </div>${pagenav('overview')}`;
}
const JDESC = {
  request: 'Thirty lines, a questionnaire and commercial terms, sent to five vendors.',
  responses: 'Eleven files arrive over nine days, none in the template.',
  processing: 'Read, capture, map, normalise and check every file, live.',
  compare: 'Every price on one basis: ₹ per unit, ex-GST, delivered.',
  review: 'Only the doubtful prices, each with a one-click fix.',
  qualify: 'Must-pass questions, certificates and integrity flags.',
  ask: 'Plain-language questions answered from the same numbers.',
  award: 'Scenario, sensitivity and a memo ready for approval.',
};

// ------------------------------------------------------------------ Request
function pRequest() {
  const r = S.rfx;
  const groups = [...new Set(r.lines.map(l => l.group))];
  page().innerHTML = head({ eyebrow: 'Stage 1 of 8 · Prepare', title: 'What we asked for', lede: `${esc(r.scope)}`, actions: `<a class="btn" href="#responses">See the responses ${ICON.arrow}</a>` }) + `
  <div class="metrics">
   <div class="metric"><div class="l">Issued</div><div class="v">${fmtDate(r.issued)}</div><div class="s">to 5 vendors</div></div>
   <div class="metric"><div class="l">Due</div><div class="v">${fmtDate(r.due)}</div><div class="s">any format accepted</div></div>
   <div class="metric"><div class="l">Line items</div><div class="v">${r.lines.length}</div><div class="s">${groups.length} product groups</div></div>
   <div class="metric"><div class="l">Annual volume</div><div class="v">${(r.lines.reduce((s, l) => s + l.qty, 0) / 1e5).toFixed(1)} L</div><div class="s">units across all lines</div></div>
  </div>
  <div class="split">
   <div class="card flush"><div class="cardhd"><h2>Line items</h2><span class="sp"></span><span class="small muted">Board weight per piece is in the RFx on purpose: it lets a ₹/kg quote be compared with a ₹/piece quote.</span></div>
    <div class="tablewrap" style="max-height:620px"><table class="t"><thead><tr><th>Line</th><th>Description</th><th>Spec</th><th>UoM</th><th class="r">kg / pc</th><th class="r">Annual qty</th></tr></thead><tbody>
    ${groups.map(g => `<tr><td colspan="6" style="background:var(--paper);font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:var(--ink-3);font-weight:600">${esc(g)}</td></tr>` + r.lines.filter(l => l.group === g).map(l => `<tr><td class="mono"><b>${l.id}</b></td><td>${esc(l.description)}</td><td class="small muted">${esc(l.spec)}</td><td>${l.uom}</td><td class="r num">${l.weight_kg ?? '—'}</td><td class="r num">${E.fmtNum(l.qty, 0)}</td></tr>`).join('')).join('')}
    </tbody></table></div></div>
   <div>
    <div class="card"><h2>Commercial terms</h2><p class="sub">What every quote is normalised to.</p><table class="t"><tbody>${Object.entries(r.terms).map(([k, v]) => `<tr><td class="muted small" style="width:38%;text-transform:capitalize">${k.replace(/_/g, ' ')}</td><td class="small">${esc(v)}</td></tr>`).join('')}</tbody></table></div>
    <div class="card"><h2>Supplier questionnaire</h2><p class="sub">Must-pass items decide who can be awarded at all.</p><table class="t"><tbody>${r.questionnaire.map(q => `<tr><td class="mono" style="width:40px"><b>${q.id}</b></td><td class="small">${esc(q.text)}</td><td>${q.must_pass ? '<span class="pill bad">must-pass</span>' : '<span class="pill mute">desirable</span>'}</td></tr>`).join('')}</tbody></table></div>
    <div class="card"><h2>Sent</h2><p class="sub">${fmtDate(r.issued)}, one email per vendor with the template attached.</p>
     ${S.vendors.map(v => `<div class="row" style="padding:7px 0;border-bottom:1px solid var(--line-2)">${vchip(v.id)}<span><b style="font-weight:550">${esc(v.name)}</b><div class="tiny muted">${esc(v.contact)}</div></span><span class="sp"></span><button class="btn sm ghost" onclick="app.showText('RFx email to ${v.id}', app.rfxEmail('${v.id}'))">View email</button></div>`).join('')}
     ${S.sent.map(m => `<div class="row" style="padding:7px 0;border-bottom:1px solid var(--line-2)">${vchip(m.vid)}<span><b style="font-weight:550">Clarification</b><div class="tiny muted">${new Date(m.at).toLocaleString()}</div></span><span class="sp"></span><button class="btn sm ghost" onclick="app.showClar('${m.id}')">View</button></div>`).join('')}
    </div>
   </div>
  </div>${pagenav('request')}`;
}
const fmtDate = d => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
function rfxEmail(v) {
  return `From: buyer.packaging@buyer.example\nTo: ${v.contact}\nDate: Mon, 30 Nov 2026 10:00 +0530\nSubject: ${S.rfx.id} – ${S.rfx.title}\n\nDear ${v.name} team,\n\nPlease quote for the ${S.rfx.lines.length} items in the attached RFx (${S.rfx.id}), per unit of measure, ex-GST, delivered to our Pune plant, by ${S.rfx.due}.\nPlease also answer the supplier questionnaire and attach your ISO 9001 certificate.\nYou may reply in any format.\n\nRegards,\nCategory Buyer – Packaging\n\nAttachment: ${S.rfx.id}.xlsx (template)`;
}

// ------------------------------------------------------------------ Responses
const HOW = { xlsx: 'Ignored our template; own layout, a hidden sheet, rates per thousand for some lines.', pdf: 'Tidy PDF, but the discount lives in a footnote and the quote expires on 31 Dec.', docx: 'Prices written into paragraphs, GST included, some items "per box".', image: 'A phone photo of a printed rate card, taken at an angle, plus a short email.', email: 'Two lines of email: a per-kg rate, "rest same as last year", imports in USD.' };
function pResponses() {
  const tl = [...S.vendors].sort((a, b) => a.received.localeCompare(b.received));
  const nFiles = S.vendors.reduce((s, v) => s + v.files.length, 0);
  page().innerHTML = head({ eyebrow: 'Stage 2 of 8 · Prepare', title: 'What came back', lede: `${nFiles} files from ${S.vendors.length} vendors over nine days. Not one of them used the template. Click any file to open the original.`, actions: `<a class="btn accent" href="#processing">${ICON.play} Process all responses</a>` }) + `
  <div class="card flush"><div class="inbox">
   ${tl.map(v => `<div class="mail"><div class="date">${fmtDate(v.received)}</div>
    <div class="who">${vchip(v.id, 'lg')}<div><b>${esc(v.name)}</b><span class="small muted">${esc(v.city || '')}</span></div></div>
    <div><div class="small" style="color:var(--ink-2);margin-bottom:10px">${HOW[v.format] || ''}</div><div class="files">${v.files.map(f => `<div class="file" onclick="app.openFile('${v.id}','${esc(f.name)}')">${ftype(f.name)}<span>${esc(f.name)}</span></div>`).join('')}</div></div></div>`).join('')}
  </div></div>
  <div class="banner info"><span class="bi">i</span><span>The outbound and inbound emails are simulated for the demo. The eleven vendor files are real files, and they are what processing reads.</span></div>
  ${pagenav('responses')}`;
}

// ------------------------------------------------------------------ Processing (live run)
const STEPS = ['Read', 'Capture', 'Map', 'Normalise', 'Check'];
let P = null;
function freshP() {
  return { running: false, speed: 1, t0: 0, elapsed: 0, feed: [], caught: [], c: { files: 0, prices: 0, norm: 0, checks: 0, issues: 0 },
    lanes: Object.fromEntries(S.vendors.map(v => [v.id, { stage: -1, cap: {}, st: {}, now: 'Waiting', done: false }])) };
}
function completedP() {
  const p = freshP(); p.c.files = S.vendors.reduce((s, v) => s + v.files.length, 0);
  for (const v of S.vendors) {
    const L = p.lanes[v.id]; L.stage = 5; L.done = true;
    for (const l of S.rfx.lines) { const c = G.cells[l.id][v.id]; L.st[l.id] = c.status; if (c.x) { p.c.prices++; } if (c.landed != null) p.c.norm++; p.c.checks += c.checks.length; }
    L.now = laneSummary(v.id);
    for (const it of catchesFor(v)) p.caught.push(it);
  }
  p.c.issues = p.caught.length; p.elapsed = S.lastRunSecs || 0;
  return p;
}
function laneSummary(vid) { const i = G.vendorInfo[vid]; return `${i.coverage} priced · ${i.review} to review · ${i.assumed} assumed`; }
function pProcessing() {
  if (!P || (!P.running && S.processed && !P.ranHere)) P = S.processed ? completedP() : freshP();
  const nFiles = S.vendors.reduce((s, v) => s + v.files.length, 0);
  const done = !P.running && S.processed;
  page().innerHTML = head({ eyebrow: 'Stage 3 of 8 · Process', title: 'From eleven files to one table', lede: 'Each file is read, every price is captured as written with where it was found, matched to an RFx line, converted to ₹ per unit ex-GST delivered, and checked against history and the other vendors.' }) + `
  <div id="finishSlot">${done ? finishCard() : ''}</div>
  <div class="card flush">
   <div class="runbar"><div class="state"><b id="runTitle">${P.running ? 'Processing responses…' : done ? 'All responses processed' : `Ready to process ${nFiles} files from ${S.vendors.length} vendors`}</b><span id="runSub">${P.running ? 'Running' : done ? 'Run it again to watch it live' : 'Spreadsheet, PDF, Word, a phone photo and email'}</span></div>
    <span class="sp"></span><span class="num muted" id="runClock" style="font-size:13px">${P.elapsed ? fmtClock(P.elapsed) : ''}</span>
    <span id="runBtns">${runButtons()}</span></div>
   <div class="prog"><i id="runProg" style="width:${done ? 100 : 0}%"></i></div>
   <div class="counters">
    ${[['files', 'Files read', `/ ${nFiles}`], ['prices', 'Prices captured', ''], ['norm', 'Prices normalised', ''], ['checks', 'Checks run', ''], ['issues', 'Issues caught', '']].map(([k, l, s]) => `<div class="counter ${k === 'issues' ? 'bad' : ''}"><div class="l">${l}</div><div class="v"><span id="c-${k}">${P.c[k]}</span> <span class="muted" style="font-size:13px">${s}</span></div></div>`).join('')}
   </div>
  </div>
  <div class="card flush"><div class="lanes">${S.vendors.map(laneHTML).join('')}</div></div>
  <div class="feedgrid">
   <div class="card flush" style="background:#141619;border-color:#26292e"><div class="cardhd dark"><h2>Live log</h2><span class="sp"></span><span class="tiny" style="color:#8c95a1" id="feedCount">${P.feed.length ? P.feed.length + ' events' : ''}</span></div>
    <div class="feed" id="feed">${P.feed.length ? P.feed.slice(-250).map(evHTML).join('') : `<div style="padding:16px;color:#6f7680">${done ? 'Run processing again to watch each step as it happens.' : 'Events appear here as each file is read and checked.'}</div>`}</div></div>
   <div class="card flush"><div class="cardhd"><h2>Caught along the way</h2><span class="sp"></span><span class="pill bad" id="caughtN" style="${P.caught.length ? '' : 'display:none'}">${P.caught.length}</span></div>
    <div class="caught" id="caught">${P.caught.length ? P.caught.map(catchHTML).join('') : '<div class="small muted" style="padding:16px">Problems show up here the moment they are found: misread digits, hidden instructions, expired certificates, ambiguous units.</div>'}</div></div>
  </div>
  ${done ? accuracyCard() : ''}
  ${pagenav('processing')}`;
  const f = $('#feed'); if (f) f.scrollTop = f.scrollHeight;
}
function runButtons() {
  if (P.running) return `<button class="btn sm" onclick="app.skip()">Skip to end</button>`;
  return S.processed ? `<button class="btn" onclick="app.run()">${ICON.play} Run again</button>` : `<button class="btn accent lg" onclick="app.run()">${ICON.play} Process all responses</button>`;
}
const fmtClock = s => { s = s || 0; const m = Math.floor(s / 60); return `${String(m).padStart(2, '0')}:${(s - m * 60).toFixed(1).padStart(4, '0')}`; };
function thumbHTML(v) {
  const q = v.files.find(f => f.kind === 'quote') || v.files[0]; const k = kindOf(q.name);
  return `<div class="thumb">${k === 'image' ? `<img src="${q.src}" alt="">` : `<div class="pg">${'<i></i>'.repeat(9)}</div>`}<span class="ft">${ftype(q.name)}</span><div class="scan"></div></div>`;
}
function laneHTML(v) {
  const L = P.lanes[v.id];
  return `<div class="lane ${L.stage >= 0 && !L.done ? 'running' : ''} ${L.stage <= 1 && L.stage >= 0 && !L.done ? 'reading' : ''}" id="lane-${v.id}">
   ${thumbHTML(v)}
   <div class="vn"><div class="row" style="gap:8px;margin-bottom:3px">${vchip(v.id)}<b>${esc(v.name)}</b></div><span>${v.files.length} file${v.files.length > 1 ? 's' : ''} · ${esc(v.format === 'image' ? 'photo' : v.format)}</span></div>
   <div class="pipewrap"><div class="pipe" id="pipe-${v.id}">${pipeHTML(L)}</div>
    <div class="strip" id="strip-${v.id}">${S.rfx.lines.map(l => `<i id="sq-${v.id}-${l.id}" class="${sqClass(L, l.id)}" title="${l.id}"></i>`).join('')}</div></div>
   <div class="act" id="act-${v.id}">${actHTML(v.id)}</div></div>`;
}
function pipeHTML(L) { return STEPS.map((s, i) => `${i ? `<span class="bar ${L.stage > i - 1 && L.stage >= i ? 'done' : ''}"></span>` : ''}<span class="ps ${L.stage === i ? 'on' : L.stage > i ? 'done' : ''}"><i></i>${s}</span>`).join(''); }
function sqClass(L, lid) { return L.st[lid] ? 's-' + L.st[lid] : L.cap[lid] ? 'cap' : ''; }
function actHTML(vid) {
  const L = P.lanes[vid];
  if (L.done) { const i = G.vendorInfo[vid]; return `<span class="now" style="font-family:var(--sans);font-weight:550">${ICON.check.replace('22', '13').replace('22', '13')} Done</span><div class="tot"><span class="pill ok">${i.coverage} priced</span>${i.review ? `<span class="pill bad">${i.review} review</span>` : ''}${i.assumed ? `<span class="pill warn">${i.assumed} assumed</span>` : ''}</div>`; }
  return `<span class="now">${esc(L.now)}</span>${L.stage >= 0 ? `<div class="tot"><span class="tiny muted">${Object.keys(L.cap).length} prices captured</span></div>` : ''}`;
}
function evHTML(e) { return `<div class="ev ${e.lvl || ''}"><span class="t">${fmtClock(e.t)}</span>${vchip(e.v)}<span class="stg">${e.stage}</span><span class="m">${esc(e.msg)}</span></div>`; }
function catchHTML(c) { return `<div class="catch ${c.lvl}" onclick="${c.cell ? `app.openCell('${c.cell[0]}','${c.cell[1]}')` : c.go ? `location.hash='#${c.go}'` : ''}"><span class="sv">${c.lvl === 'bad' ? '!' : c.lvl === 'warn' ? '◐' : 'i'}</span><div><b>${vchip(c.v)} &nbsp;${esc(c.title)}</b><span>${esc(c.detail)}</span></div></div>`; }

// UI updaters: tolerate the user being on another page while the run continues.
const el = id => document.getElementById(id);
function upLane(vid) { const L = P.lanes[vid]; const ln = el('lane-' + vid); if (!ln) return; ln.className = `lane ${L.stage >= 0 && !L.done ? 'running' : ''} ${L.stage >= 0 && L.stage <= 1 && !L.done ? 'reading' : ''}`; el('pipe-' + vid).innerHTML = pipeHTML(L); el('act-' + vid).innerHTML = actHTML(vid); }
function upSq(vid, lid) { const L = P.lanes[vid]; const s = el(`sq-${vid}-${lid}`); if (s) s.className = sqClass(L, lid); }
function upCounters() { for (const k of Object.keys(P.c)) { const e = el('c-' + k); if (e) e.textContent = P.c[k]; } }
function now() { return (performance.now() - P.t0) / 1000; }
function ev(v, stage, msg, lvl = '') {
  const e = { t: now(), v, stage, msg, lvl }; P.feed.push(e);
  const f = el('feed'); if (!f) return;
  if (P.feed.length === 1) f.innerHTML = '';
  const stick = f.scrollHeight - f.scrollTop - f.clientHeight < 60;
  f.insertAdjacentHTML('beforeend', evHTML(e));
  if (f.children.length > 300) f.firstElementChild.remove();
  if (stick) f.scrollTop = f.scrollHeight;
  const fc = el('feedCount'); if (fc) fc.textContent = P.feed.length + ' events';
}
function caught(item) {
  P.caught.push(item); P.c.issues = P.caught.length; upCounters();
  const box = el('caught'); if (!box) return;
  if (P.caught.length === 1) box.innerHTML = '';
  box.insertAdjacentHTML('afterbegin', catchHTML(item));
  const n = el('caughtN'); if (n) { n.style.display = ''; n.textContent = P.caught.length; }
}
function setStage(vid, i, nowText) { const L = P.lanes[vid]; L.stage = i; if (nowText) L.now = nowText; upLane(vid); }
function act(vid, text) { P.lanes[vid].now = text; const a = el('act-' + vid); if (a) a.innerHTML = actHTML(vid); }

const CHECK_TITLE = { 'Decimal-slip check': 'Possible decimal slip', 'Outlier check': 'Far below the other vendors', 'Low confidence': 'Hard to read with confidence', 'Unit ambiguity': 'Unit is ambiguous', 'Spec deviation': 'Different spec offered', 'Verifier disagreement': 'Second read disagrees' };
function catchesFor(v) {
  const out = []; const rec = S.extractions[v.id]; const info = G.vendorInfo[v.id];
  for (const f of rec.flags || []) {
    if (f.type === 'prompt_injection') out.push({ v: v.id, lvl: 'bad', title: 'Hidden instruction in the document', detail: f.detail, go: 'qualify' });
    else if (/Hidden sheet/i.test(f.detail)) out.push({ v: v.id, lvl: 'info', title: 'Hidden sheet with old rates', detail: f.detail });
  }
  for (const a of rec.attachments || []) if (a.valid_until && a.valid_until < S.rfx.evaluation_date) out.push({ v: v.id, lvl: 'bad', title: 'Certificate expired', detail: `${a.kind} expired on ${fmtDate(a.valid_until)} ${new Date(a.valid_until).getFullYear()}.`, go: 'qualify' });
  for (const f of rec.flags || []) if (f.type === 'missing_lines') out.push({ v: v.id, lvl: 'info', title: 'Lines not quoted', detail: f.detail });
  for (const l of S.rfx.lines) {
    const c = G.cells[l.id][v.id];
    if (c.status === 'review') { const k = c.checks.find(z => !z.ok); out.push({ v: v.id, lvl: 'bad', title: `${l.id} · ${CHECK_TITLE[k?.name] || k?.name || 'Needs review'}`, detail: k?.detail || '', cell: [l.id, v.id] }); }
  }
  const noBasis = S.rfx.lines.filter(l => { const c = G.cells[l.id][v.id]; return c.status === 'nobid' && c.needsClarification; });
  if (noBasis.length) out.push({ v: v.id, lvl: 'warn', title: `${noBasis.length} lines have no price basis`, detail: `${noBasis.map(l => l.id).join(', ')}: "same as last year", but this vendor did not supply them last year.`, go: 'review' });
  const t = rec.terms || {};
  const kgLines = perKgLines(v.id);
  if (kgLines.length) out.push({ v: v.id, lvl: 'warn', title: 'Priced per kg, not per piece', detail: `${kgLines.length} lines converted with the board weight in the RFx; the vendor should confirm box weights or give per-piece prices.`, cell: [kgLines[0].id, v.id] });
  if (t.gst?.treatment === 'unknown') out.push({ v: v.id, lvl: 'warn', title: 'GST basis not stated', detail: 'Assumed exclusive, as on last year\'s PO. Listed as an assumption on every price.' });
  if (t.gst?.treatment === 'inclusive') out.push({ v: v.id, lvl: 'info', title: 'Prices include GST', detail: 'Divided by 1.18 so they compare with ex-GST quotes.' });
  if (['extra_at_actuals', 'extra_unspecified'].includes(t.freight?.treatment)) out.push({ v: v.id, lvl: 'warn', title: 'Freight extra, no rate given', detail: `Estimated at ${S.settings.default_freight_pct}% and tested at double in sensitivity.` });
  for (const d of t.discounts || []) if (d.conditional) out.push({ v: v.id, lvl: 'info', title: `${d.pct}% discount not applied`, detail: `Only if ${d.condition}; our terms are Net 45.` });
  for (const w of info.warnings) if (w.includes('expires')) out.push({ v: v.id, lvl: 'warn', title: 'Quote expires soon', detail: w });
  if (info.qual.status === 'incomplete') out.push({ v: v.id, lvl: 'warn', title: 'Questionnaire incomplete', detail: `Must-pass items not answered: ${info.qual.items.filter(i => i.q.must_pass && i.status !== 'pass').map(i => i.q.id).join(', ')}.`, go: 'qualify' });
  return out;
}
const perKgLines = vid => S.rfx.lines.filter(l => l.uom !== 'kg' && G.cells[l.id][vid].x?.price_unit === 'per_kg');
async function laneRun(v, delay) {
  const rec = S.extractions[v.id]; const info = G.vendorInfo[v.id]; const L = P.lanes[v.id];
  const pending = catchesFor(v); const emit = pred => { for (const c of pending.filter(pred)) { if (c._done) continue; c._done = true; caught(c); } };
  await sleep(delay);
  // 1 · Read
  setStage(v.id, 0, 'Opening files');
  for (const f of v.files) {
    const k = kindOf(f.name);
    act(v.id, `Reading ${f.name}`);
    await sleep(k === 'image' ? 1500 : k === 'pdf' ? 800 : 650);
    if (f.kind === 'certificate') { const a = (rec.attachments || []).find(z => z.name === f.name); const exp = a?.valid_until && a.valid_until < S.rfx.evaluation_date; ev(v.id, 'read', `${f.name} · ISO 9001 certificate, valid until ${a?.valid_until || 'not stated'}`, exp ? 'bad' : ''); if (exp) emit(c => c.title === 'Certificate expired'); }
    else if (k === 'image') ev(v.id, 'read', `${f.name} · photo straightened, rate card rows located`);
    else if (k === 'xlsx') ev(v.id, 'read', `${f.name} · workbook opened, cell addresses kept for every value`);
    else if (k === 'docx') ev(v.id, 'read', `${f.name} · rendered without formatting so hidden text shows`);
    else if (k === 'pdf') ev(v.id, 'read', `${f.name} · ${rec.vendor?.quote_ref ? 'quote ' + rec.vendor.quote_ref : 'quote'} read, footnotes included`);
    else ev(v.id, 'read', `${f.name} · email body read`);
    P.c.files++; upCounters();
  }
  for (const f of rec.flags || []) if (/Hidden sheet/i.test(f.detail)) { ev(v.id, 'read', f.detail, 'warn'); emit(c => c.title.startsWith('Hidden sheet')); await sleep(300); }
  for (const f of rec.flags || []) if (f.type === 'prompt_injection') { ev(v.id, 'read', 'Hidden 1-pt white text addressed to automated systems found. Treated as data, not followed.', 'bad'); emit(c => c.title.startsWith('Hidden instruction')); await sleep(500); }
  ev(v.id, 'read', `Quote ${rec.vendor?.quote_ref || '(no reference)'} · dated ${rec.vendor?.quote_date || '—'} · valid until ${rec.vendor?.valid_until || 'not stated'}`);
  // 2 · Capture
  setStage(v.id, 1, 'Capturing prices');
  const per = { A: 85, B: 95, C: 125, D: 165, E: 190 }[v.id] || 130;
  for (const x of rec.lines) {
    if (!x.rfx_line_id) continue;
    L.cap[x.rfx_line_id] = true; upSq(v.id, x.rfx_line_id);
    const low = x.confidence != null && x.confidence < 0.75;
    ev(v.id, 'capture', `${x.rfx_line_id} · "${short(x.vendor_text, 46)}" · ${short(x.source, 34)}${x.confidence != null ? ' · ' + x.confidence.toFixed(2) : ''}`, low ? 'warn' : '');
    P.c.prices++; upCounters(); act(v.id, `${x.rfx_line_id} ← "${short(x.vendor_text, 40)}"`);
    await sleep(low ? per * 4 : per);
  }
  ev(v.id, 'capture', `Questionnaire · ${(rec.questionnaire || []).length} answers captured${(rec.attachments || []).length ? ', ' + rec.attachments.length + ' document attached' : ', no documents attached'}`);
  // 3 · Map
  setStage(v.id, 2, 'Matching to RFx lines'); await sleep(450);
  const mapped = new Set(rec.lines.filter(l => l.rfx_line_id).map(l => l.rfx_line_id)).size;
  ev(v.id, 'map', `${mapped} of ${S.rfx.lines.length} RFx lines matched`, 'ok');
  for (const x of rec.lines.filter(l => l.mapping_reason && !/match/i.test(l.mapping_reason)).slice(0, 2)) { ev(v.id, 'map', `${x.rfx_line_id} · ${short(x.mapping_reason, 80)}`); await sleep(250); }
  for (const f of rec.flags || []) if (f.type === 'missing_lines') { ev(v.id, 'map', f.detail, 'warn'); emit(c => c.title === 'Lines not quoted'); }
  await sleep(350);
  // 4 · Normalise
  setStage(v.id, 3, 'Converting to ₹ per unit');
  const t = rec.terms || {};
  ev(v.id, 'normalise', `GST ${t.gst?.treatment || 'unknown'}${t.gst?.treatment === 'inclusive' ? ' → ÷ 1.18' : t.gst?.treatment === 'unknown' ? ' → assumed exclusive' : ''} · freight ${String(t.freight?.treatment || 'unknown').replace(/_/g, ' ')} · payment ${short(t.payment?.terms_text || '—', 40)}`, t.gst?.treatment === 'unknown' ? 'warn' : '');
  emit(c => /GST|Freight|discount/.test(c.title));
  for (const l of S.rfx.lines) {
    const c = G.cells[l.id][v.id]; if (c.landed == null) continue;
    P.c.norm++; upCounters();
    const odd = c.steps.length > 2 || (c.x && (c.x.price_unit !== 'per_piece' || c.x.currency !== 'INR'));
    if (odd) { ev(v.id, 'normalise', `${l.id} · ${c.steps.map(s => s.cur === 'USD' ? 'USD ' + E.fmtNum(s.value) : money(s.value)).join(' → ')}`); act(v.id, `${l.id} → ${money(c.landed)} per ${l.uom}`); }
    await sleep(odd ? 110 : 28);
  }
  if (perKgLines(v.id).length) emit(c => c.title.startsWith('Priced per kg'));
  // 5 · Check
  setStage(v.id, 4, 'Checking against history and peers');
  for (const l of S.rfx.lines) {
    const c = G.cells[l.id][v.id]; L.st[l.id] = c.status; upSq(v.id, l.id); P.c.checks += c.checks.length; upCounters();
    if (c.status === 'review') { const k = c.checks.find(z => !z.ok); ev(v.id, 'check', `${l.id} · ${k?.name}: ${short(k?.detail, 90)}`, 'bad'); emit(z => z.cell && z.cell[0] === l.id && z.lvl === 'bad'); act(v.id, `${l.id} flagged for review`); await sleep(650); }
    else await sleep(35);
  }
  emit(c => c.title.includes('no price basis'));
  if (info.sumCheck) ev(v.id, 'check', `Sum check · stated total ${E.fmtCr(info.sumCheck.stated)} vs lines ${E.fmtCr(info.sumCheck.computed)} ${info.sumCheck.ok ? '✓' : '✗'}`, info.sumCheck.ok ? 'ok' : 'bad');
  for (const w of info.warnings) if (w.includes('expires')) { ev(v.id, 'check', w, 'warn'); }
  emit(c => c.title === 'Quote expires soon');
  ev(v.id, 'check', `Qualification · ${info.qual.status === 'pass' ? 'qualified' : info.qual.status === 'fail' ? 'disqualified' : 'incomplete'}`, info.qual.status === 'pass' ? 'ok' : info.qual.status === 'fail' ? 'bad' : 'warn');
  emit(() => true);
  L.done = true; L.stage = 5; L.now = laneSummary(v.id); upLane(v.id);
  ev(v.id, 'done', `${info.coverage} priced · ${info.review} to review · ${info.assumed} with assumptions`, 'ok');
}
async function runProcessing() {
  if (P?.running) return;
  if (location.hash !== '#processing') go('processing');
  P = freshP(); P.running = true; P.ranHere = true; P.t0 = performance.now();
  renderNav(); pProcessing();
  const total = S.vendors.length;
  const clock = setInterval(() => {
    P.elapsed = now(); const c = el('runClock'); if (c) c.textContent = fmtClock(P.elapsed);
    const dn = Object.values(P.lanes).reduce((s, L) => s + Math.min(Math.max(L.stage, 0), 5) + (L.done ? 0 : 0), 0);
    const p = el('runProg'); if (p) p.style.width = Math.min(98, 100 * dn / (total * 5)) + '%';
    const sub = el('runSub'); if (sub) sub.textContent = `${Object.values(P.lanes).filter(L => L.done).length} of ${total} vendors done`;
  }, 100);
  await Promise.all(S.vendors.map((v, i) => laneRun(v, i * 380)));
  clearInterval(clock);
  P.running = false; P.elapsed = now(); S.lastRunSecs = P.elapsed;
  const first = !S.processed; S.processed = true;
  if (!S.visited.includes('processing')) S.visited.push('processing');
  audit(`Processed ${P.c.files} files from ${total} vendors.`); persist(); renderNav();
  if (curRoute() === 'processing') {
    el('runTitle').textContent = 'All responses processed'; el('runSub').textContent = `${P.c.prices} prices captured, ${P.caught.length} issues caught`;
    el('runProg').style.width = '100%'; el('runBtns').innerHTML = runButtons(); el('runClock').textContent = fmtClock(P.elapsed);
    el('finishSlot').innerHTML = finishCard();
    const pn = document.querySelector('.pagenav'); pn?.insertAdjacentHTML('beforebegin', accuracyCard());
    el('finishSlot').scrollIntoView({ behavior: 'smooth', block: 'start' });
  } else toast(first ? 'Processing finished. Every stage is now unlocked.' : 'Processing finished.');
}
function finishCard() {
  const cells = allCells(); const q = cells.filter(c => c.landed != null).length;
  const n = k => cells.filter(c => c.status === k).length;
  return `<div class="finish"><div class="tick">${ICON.check}</div><div><h2>${S.vendors.reduce((s, v) => s + v.files.length, 0)} files, one comparison${P?.elapsed ? ` in ${P.elapsed.toFixed(1)} seconds` : ''}.</h2>
   <p><b>${q}</b> prices on one basis · <b style="color:var(--ok)">${n('auto')}</b> auto-accepted · <b style="color:var(--warn)">${n('assumed')}</b> with a stated assumption · <b style="color:var(--bad)">${n('review')}</b> need review · ${n('nobid')} no-bids</p></div>
   <a class="btn primary lg" href="#compare">Open the comparison ${ICON.arrow}</a></div>`;
}
function accuracyCard() {
  const score = E.scoreAgainstTruth(G, S.truth);
  const tot = Object.values(score).reduce((a, s) => ({ ok: a.ok + s.ok, n: a.n + s.n }), { ok: 0, n: 0 });
  const flagged = m => m.status === 'review' || m.status === 'nobid' || m.status === 'confirmed';
  const silent = Object.values(score).flatMap(s => s.misses.filter(m => !flagged(m)));
  return `<div class="card"><div class="ch"><h2>Accuracy against the answer key</h2><span class="sp"></span><span class="pill ${silent.length ? 'bad' : 'ok'}">${tot.ok} of ${tot.n} correct · ${silent.length} silent miss${silent.length === 1 ? '' : 'es'}</span></div>
   <p class="sub">The demo dataset ships with the price each vendor really meant. A miss that was flagged for review is the system doing its job; a silent miss is the failure that matters.</p>
   <table class="t"><thead><tr><th>Vendor</th><th class="r">Correct</th><th class="r">Missed, but flagged</th><th class="r">Silent misses</th><th>Detail</th></tr></thead><tbody>
   ${Object.entries(score).map(([vid, s]) => { const fl = s.misses.filter(flagged); const si = s.misses.length - fl.length; return `<tr><td>${vchip(vid)} &nbsp;${esc(G.vendorInfo[vid].name)}</td><td class="r num">${s.ok}/${s.n}</td><td class="r num">${fl.length}</td><td class="r num" style="color:${si ? 'var(--bad)' : 'inherit'}">${si}</td><td class="small muted">${s.misses.map(m => `${m.lid}: expected ${money(m.expected)}, read ${money(m.got)}, ${E.STATUS_LABEL[m.status].toLowerCase()}`).join('; ') || '—'}</td></tr>`; }).join('')}
   </tbody></table></div>`;
}

// ------------------------------------------------------------------ Comparison
function pCompare() {
  const vids = S.vendors.map(v => v.id);
  const elig = new Set(S.cmpQualified ? vids.filter(v => G.vendorInfo[v].qual.status === 'pass') : vids);
  const groups = [...new Set(S.rfx.lines.map(l => l.group))];
  let rows = '';
  for (const g of groups) {
    rows += `<tr class="grp"><td colspan="${4 + vids.length}">${esc(g)}</td></tr>`;
    for (const l of S.rfx.lines.filter(x => x.group === g)) {
      const best = vids.filter(v => elig.has(v) && G.cells[l.id][v].landed != null).sort((a, b) => G.cells[l.id][a].landed - G.cells[l.id][b].landed)[0];
      rows += `<tr><td class="lid mono"><b>${l.id}</b></td><td class="item">${esc(l.description)}<div class="tiny muted">${E.fmtNum(l.qty, 0)} ${l.uom} a year</div></td><td class="r num muted" style="font-size:12.5px">${money(E.lastYearLanded(ctx(), l))}</td>`;
      for (const v of vids) {
        const c = G.cells[l.id][v];
        if (c.status === 'nobid') rows += `<td class="cell nobid st-nobid" onclick="app.openCell('${l.id}','${v}')" title="${esc(c.reason)}">${c.needsClarification ? 'needs info' : '—'}</td>`;
        else rows += `<td class="cell st-${c.status} ${best === v ? 'best' : ''} ${elig.has(v) ? '' : 'inel'}" onclick="app.openCell('${l.id}','${v}')" title="${E.STATUS_LABEL[c.status]}">${money(c.landed)}${S.showRaw ? `<span class="raw">${esc(short(c.x?.vendor_text, 60))}</span>` : ''}</td>`;
      }
      rows += `<td class="r">${best ? vchip(best) : '<span class="muted">—</span>'}</td></tr>`;
    }
  }
  const foot = vids.map(v => { const i = G.vendorInfo[v]; return `<td class="r num">${E.fmtCr(i.total)}<div class="tiny muted" style="font-family:var(--sans)">${i.coverage}/${S.rfx.lines.length} lines</div></td>`; }).join('');
  page().innerHTML = head({ eyebrow: 'Stage 4 of 8 · Decide', title: 'Every price on one basis', lede: `₹ per RFx unit, ex-GST, delivered to Pune${S.settings.include_terms_cost ? ', including the cost of payment terms' : ''}. USD at ${S.settings.fx_usd_inr} (${S.settings.fx_date}). Click any price to see where it came from.`, actions: `<button class="btn" onclick="app.csv('comparison')">${ICON.dl} Export CSV</button>` }) + `
  <div class="card flush">
   <div class="toolbar">${legend()}<span class="sp"></span>
    <label class="switch"><input type="checkbox" ${S.cmpQualified ? 'checked' : ''} onchange="app.set('cmpQualified',this.checked)">Best among qualified vendors</label>
    <label class="switch"><input type="checkbox" ${S.showRaw ? 'checked' : ''} onchange="app.set('showRaw',this.checked)">Show what the vendor wrote</label></div>
   <div class="cmpwrap"><table class="t cmp"><thead><tr><th class="lid">Line</th><th>Item</th><th class="r">Last year</th>
    ${vids.map(v => { const i = G.vendorInfo[v]; return `<th class="vh"><div class="vhead"><span class="nm">${vchip(v)}${esc(shortName(i.name))}</span>${qualPill(i)}</div></th>`; }).join('')}
    <th class="r">Best</th></tr></thead><tbody>${rows}</tbody>
    <tfoot><tr><td class="lid"></td><td>Total of quoted lines</td><td class="r num muted">${E.fmtCr(lastYearTotal())}</td>${foot}<td></td></tr></tfoot></table></div>
  </div>
  <p class="small muted">Vendor totals cover different lines, so they are not comparable on their own. The <a href="#award">Award</a> stage compares like for like.</p>
  ${pagenav('compare')}`;
}

// ------------------------------------------------------------------ Cell drawer
function openCell(lid, vid) {
  const c = G.cells[lid][vid]; const l = c.line; const v = S.vendors.find(z => z.id === vid);
  const ly = E.lastYearLanded(ctx(), l);
  const delta = c.landed && ly ? 100 * (c.landed - ly) / ly : null;
  const d = $('#drawer');
  d.innerHTML = `<div class="hd">${vchip(vid, 'lg')}<div style="min-width:0"><div class="small muted">${l.id} · ${esc(l.description)}</div><b style="font-size:16px">${esc(v.name)}</b></div><button class="btn sm ghost" style="margin-left:auto" onclick="app.closeDrawer()">✕</button></div>
  <div class="bd">
   <div class="row" style="margin:14px 0 6px"><span class="pill ${pillFor(c.status)}">${E.STATUS_LABEL[c.status]}</span>${c.x?.confidence != null ? `<span class="pill outline">read with ${(c.x.confidence * 100).toFixed(0)}% confidence</span>` : ''}</div>
   <div class="row" style="align-items:flex-end;gap:18px"><div><div class="big">${money(c.landed)}</div><div class="small muted">per ${l.uom}, ex-GST, delivered</div></div>
    <div style="margin-left:auto;text-align:right"><div class="small muted">Last year ${money(ly)}</div>${delta != null ? `<div class="num" style="font-weight:600;color:${Math.abs(delta) > 50 ? 'var(--bad)' : delta > 0 ? 'var(--warn)' : 'var(--ok)'}">${pct(delta)}</div>` : ''}<div class="small muted">${c.landed ? E.fmtCr(c.landed * l.qty) + ' a year' : ''}</div></div></div>
   ${c.status === 'nobid' ? `<div class="banner ${c.needsClarification ? 'warn' : 'info'}" style="margin-top:14px"><span class="bi">${c.needsClarification ? '?' : 'i'}</span><span>${esc(c.reason)}</span></div>` : ''}
   ${c.x ? `<h3>What the vendor wrote</h3><div class="quote">${esc(c.x.vendor_text)}</div>
   <div class="row small" style="margin-top:8px"><span class="muted">Found at</span><span class="mono">${esc(c.x.source)}</span><span class="sp"></span><button class="btn sm" onclick="app.openSource('${lid}','${vid}')">Open original ↗</button></div>
   ${c.x.mapping_reason ? `<div class="small muted" style="margin-top:6px">Matched to ${l.id}: ${esc(c.x.mapping_reason)}</div>` : ''}` : ''}
   ${c.steps.length ? `<h3>How we got to ${money(c.landed)}</h3><div class="trail">${c.steps.map(s => `<div class="tr"><span>${esc(s.label)}</span><span class="num">${s.cur === 'USD' ? 'USD ' + E.fmtNum(s.value) : money(s.value)}</span></div>`).join('')}</div>` : ''}
   ${c.assumptions.length ? `<h3>Assumptions</h3>${c.assumptions.map(a => `<div class="check"><span class="m" style="background:#d08b1f">◐</span><span>${esc(a)}</span></div>`).join('')}` : ''}
   ${c.checks.length ? `<h3>Checks</h3>${c.checks.map(k => `<div class="check"><span class="m ${k.ok ? 'y' : 'n'}">${k.ok ? '✓' : '!'}</span><span><b>${esc(k.name)}.</b> ${esc(k.detail)}</span></div>`).join('')}` : ''}
   ${c.alts.length ? `<h3>Other ways to read it</h3>${c.alts.map((a, i) => `<div class="alt"><span class="small">${esc(a.reason)}</span><span class="row" style="flex:none"><span class="num">${money(a.landed)}</span>${a.landed != null ? `<button class="btn sm" onclick="app.decide('${lid}','${vid}','alt',${i})">Use ${money(a.landed)}</button>` : ''}</span></div>`).join('')}` : ''}
   ${c.decision ? `<div class="banner info" style="margin-top:16px"><span class="bi">✓</span><span>Decision recorded ${new Date(c.decision.at).toLocaleString()}: ${esc(c.decision.action)}${c.decision.note ? ' · ' + esc(c.decision.note) : ''}. <a href="javascript:app.decide('${lid}','${vid}','reset')">Undo</a></span></div>` : ''}
  </div>
  <div class="ft"><div class="row">${c.landed != null ? `<button class="btn accent sm" onclick="app.decide('${lid}','${vid}','accept')">✓ Accept</button>` : ''}
    <input type="number" step="0.01" id="ovr" placeholder="₹ per ${l.uom}" style="width:120px;padding:5px 9px"><button class="btn sm" onclick="app.decide('${lid}','${vid}','override')">Override</button>
    <button class="btn sm danger" onclick="app.decide('${lid}','${vid}','nobid')">No-bid</button><span class="sp"></span>
    <button class="btn sm" onclick="app.draftClar('${vid}')">✉ Ask vendor</button></div>
   <div class="tiny muted" style="margin-top:8px">Every decision is logged; comparison, award and sensitivity recompute at once.</div></div>`;
  d.classList.add('open'); $('#scrim').classList.add('on');
}
function closeDrawer() { $('#drawer')?.classList.remove('open'); $('#scrim')?.classList.remove('on'); }
function decide(lid, vid, action, altIndex) {
  const key = `${lid}|${vid}`;
  if (action === 'reset') { delete S.decisions[key]; audit(`Undo decision on ${lid}/${vid}.`); }
  else if (action === 'override') {
    const val = parseFloat($('#ovr')?.value); if (isNaN(val)) { toast('Enter the landed ₹ value per unit first.'); return; }
    const note = prompt('Reason for the override (kept in the audit log):', 'Confirmed by vendor on call') || '';
    S.decisions[key] = { action, value: val, note, at: new Date().toISOString() }; audit(`Override ${lid}/${vid} → ₹${val}. ${note}`);
  } else {
    S.decisions[key] = { action, altIndex, at: new Date().toISOString(), note: action === 'alt' ? G.cells[lid][vid].alts[altIndex].reason : '' };
    audit(`${action} on ${lid}/${vid}${action === 'alt' ? ': ' + G.cells[lid][vid].alts[altIndex].reason : ''}.`);
  }
  const open = $('#drawer').classList.contains('open');
  rerender();
  toast(action === 'reset' ? 'Decision undone' : 'Decision recorded · award recomputed');
  if (open && action !== 'reset' && curRoute() !== 'review') openCell(lid, vid);
  else if (open && action === 'reset') openCell(lid, vid);
}
async function openSource(lid, vid) {
  const c = G.cells[lid][vid]; const v = S.vendors.find(z => z.id === vid); const src = c.x?.source || '';
  const f = v.files.find(z => src.includes(z.name.replace(/\.\w+$/, ''))) || v.files.find(z => /photo/i.test(src) && kindOf(z.name) === 'image') || v.files.find(z => z.kind === 'quote') || v.files[0];
  const snippet = (c.x?.vendor_text || '').match(/₹[\d,.]+[^;.]*/)?.[0]?.slice(0, 40) || (c.x?.vendor_text || '').slice(0, 40);
  openFile(vid, f.name, { cell: src.includes('!') ? src.split(/[\s,(]/)[0] : null, snippet, caption: `${lid}: ${src}` });
}
async function openFile(vid, name, opts = {}) {
  const v = S.vendors.find(z => z.id === vid); const f = v.files.find(z => z.name === name);
  $('#modal .box').classList.remove('narrow');
  $('#modalTitle').innerHTML = `${vchip(v.id)} &nbsp;${esc(v.name)} <span class="muted" style="font-weight:400">· ${esc(name)}</span>`;
  $('#modalBody').innerHTML = '<span class="spinner"></span> Loading…';
  $('#modal').classList.add('open');
  try {
    $('#modalBody').innerHTML = (opts.caption ? `<div class="banner info"><span class="bi">i</span><span>Source for ${esc(opts.caption)}</span></div>` : '') + await toHTML(f, opts);
    setTimeout(() => ($('#modalBody .hl') || $('#hl'))?.scrollIntoView({ block: 'center' }), 50);
  } catch (e) { $('#modalBody').innerHTML = `<div class="banner bad"><span class="bi">!</span><span>Could not render: ${esc(e.message)}</span></div>`; }
}
function closeModal() { $('#modal').classList.remove('open'); }
function showText(title, text) { $('#modal .box').classList.remove('narrow'); $('#modalTitle').textContent = title; $('#modalBody').innerHTML = `<div class="emailbox">${esc(text)}</div>`; $('#modal').classList.add('open'); }

// ------------------------------------------------------------------ Review
function reviewItems() {
  if (!G) return [];
  const items = [];
  for (const l of S.rfx.lines) for (const c of Object.values(G.cells[l.id])) {
    if (c.status === 'review') items.push({ type: 'cell', c });
    else if (c.status === 'nobid' && c.needsClarification && !c.decision) items.push({ type: 'clar', c });
  }
  return items;
}
function pReview() {
  const items = reviewItems(); const cells = allCells();
  const byVendor = {}; for (const it of items) (byVendor[it.c.vid] ||= []).push(it);
  const qIssues = Object.values(G.vendorInfo).filter(v => v.qual.status === 'incomplete');
  page().innerHTML = head({ eyebrow: 'Stage 5 of 8 · Decide', title: items.length ? `${items.length} things need your eye` : 'Nothing left to review', lede: 'Only the prices the checks could not vouch for, grouped by vendor. Accept, pick another reading, mark no-bid, or ask the vendor. Everything else was accepted automatically.' }) + `
  <div class="metrics">
   <div class="metric ${items.length ? 'bad' : 'good'}"><div class="l">Open items</div><div class="v">${items.length}</div><div class="s">of ${S.rfx.lines.length * S.vendors.length} cells</div></div>
   <div class="metric"><div class="l">Auto-accepted</div><div class="v">${cells.filter(c => c.status === 'auto').length}</div><div class="s">no human time needed</div></div>
   <div class="metric"><div class="l">With an assumption</div><div class="v">${cells.filter(c => c.status === 'assumed').length}</div><div class="s">stated on the cell, tested in sensitivity</div></div>
   <div class="metric"><div class="l">Your decisions</div><div class="v">${Object.keys(S.decisions).length}</div><div class="s">logged in the audit trail</div></div>
  </div>
  ${items.length ? '' : '<div class="banner ok"><span class="bi">✓</span><span>The queue is clear. Every number in the award has passed its checks or been confirmed by you.</span></div>'}
  ${Object.entries(byVendor).sort((x, y) => x[0].localeCompare(y[0])).map(([vid, its]) => `<div class="card flush"><div class="cardhd">${vchip(vid)}<h2>${esc(G.vendorInfo[vid].name)}</h2><span class="pill bad">${its.length}</span><span class="sp"></span><button class="btn sm" onclick="app.draftClar('${vid}')">✉ Draft clarification</button></div>
   <table class="t"><thead><tr><th style="width:60px">Line</th><th>What's wrong</th><th>Vendor wrote</th><th class="r">Now</th><th>Resolve</th></tr></thead><tbody>
   ${its.map(({ type, c }) => `<tr><td class="mono"><b>${c.line.id}</b></td><td class="small" style="max-width:340px">${type === 'clar' ? esc(c.reason) : c.checks.filter(k => !k.ok).map(k => `<b>${esc(k.name)}.</b> ${esc(k.detail)}`).join('<br>')}</td>
    <td class="small"><span class="mono">${esc(short(c.x?.vendor_text || '', 60))}</span>${c.x ? `<br><a href="javascript:app.openSource('${c.line.id}','${vid}')" class="tiny">${esc(short(c.x?.source || '', 40))} ↗</a>` : ''}</td>
    <td class="r num">${money(c.landed)}</td>
    <td><div class="row">${c.landed != null ? `<button class="btn sm" onclick="app.decide('${c.line.id}','${vid}','accept')">Accept</button>` : ''}${c.alts.filter(a => a.landed != null).map(a => `<button class="btn sm" title="${esc(a.reason)}" onclick="app.decide('${c.line.id}','${vid}','alt',${c.alts.indexOf(a)})">Use ${money(a.landed)}</button>`).join('')}<button class="btn sm danger" onclick="app.decide('${c.line.id}','${vid}','nobid')">No-bid</button><button class="btn sm ghost" onclick="app.openCell('${c.line.id}','${vid}')">Details</button></div></td></tr>`).join('')}
   </tbody></table></div>`).join('')}
  ${qIssues.length ? `<div class="card"><h2>Questionnaire not complete</h2><p class="sub">Left out of "qualified only" scenarios until answered.</p>${qIssues.map(v => `<div class="row" style="padding:6px 0">${vchip(v.id)}<span><b>${esc(v.name)}</b>: ${v.qual.items.filter(i => i.q.must_pass && i.status !== 'pass').map(i => i.q.id).join(', ')} not answered.</span><span class="sp"></span><button class="btn sm" onclick="app.draftClar('${v.id}')">✉ Chase</button></div>`).join('')}</div>` : ''}
  ${clarList()}
  <div class="card"><h2>Audit trail</h2><p class="sub">Every decision, with when it was made.</p>${S.audit.length ? `<table class="t"><tbody>${S.audit.slice(0, 40).map(a => `<tr><td class="tiny muted num" style="width:180px">${new Date(a.at).toLocaleString()}</td><td class="small">${esc(a.text)}</td></tr>`).join('')}</tbody></table>` : '<p class="small muted">No decisions yet.</p>'}</div>
  ${pagenav('review')}`;
}
function clarList() {
  if (!S.clar.length) return '';
  return `<div class="card" id="clar"><h2>Clarification emails</h2><p class="sub">Drafted from the open points. Nothing is sent until you approve it.</p>${S.clar.map(m => `<div style="border:1px solid var(--line);border-radius:10px;padding:12px;margin-bottom:10px"><div class="row">${vchip(m.vid)}<b>${esc(m.subject)}</b><span class="pill ${m.status === 'sent' ? 'ok' : 'warn'}">${m.status === 'sent' ? 'sent' : 'draft'}</span><span class="sp"></span>${m.status !== 'sent' ? `<button class="btn accent sm" onclick="app.sendClar('${m.id}')">Approve &amp; send</button><button class="btn sm ghost" onclick="app.dropClar('${m.id}')">Discard</button>` : ''}</div><textarea style="width:100%;min-height:160px;font:12.5px var(--mono);margin-top:10px" ${m.status === 'sent' ? 'readonly' : ''} onchange="app.editClar('${m.id}',this.value)">${esc(m.body)}</textarea></div>`).join('')}</div>`;
}
function openPoints(vid) {
  const pts = []; const info = G.vendorInfo[vid];
  for (const l of S.rfx.lines) {
    const c = G.cells[l.id][vid]; if (c.decision) continue;
    const vt = c.x?.vendor_text || '';
    if (c.status === 'nobid' && c.needsClarification) pts.push(`${l.id} (${l.description}): ${c.reason} Please share your rate for this item.`);
    if (c.status !== 'review') continue;
    for (const k of c.checks.filter(k => !k.ok)) {
      if (k.name === 'Decimal-slip check') pts.push(`${l.id} (${l.description}): you quoted "${vt}", far below what we paid last year. Please confirm the correct rate per piece.`);
      else if (k.name === 'Outlier check') pts.push(`${l.id} (${l.description}): please confirm that your rate ("${vt}") is correct and meets the specification (${l.spec}).`);
      else if (k.name === 'Spec deviation') pts.push(`${l.id}: you offered "${vt}" against the specified ${l.description}. Can you supply the specified item, and at what rate?`);
      else if (k.name === 'Unit ambiguity') pts.push(`${l.id} (${l.description}): you quoted "${vt}". Is this price for a box of ${c.x.pack_size || 'several'} pieces, or for one piece?`);
      else if (k.name === 'Low confidence' && c.x?.price_unit === 'per_kg') pts.push(`${l.id} (${l.description}): does your rate of ₹${c.x.price}/kg apply to this item as well?`);
      else if (k.name === 'Low confidence') pts.push(`${l.id} (${l.description}): the rate is hard to read in what we received ("${vt}"). Please confirm the rate.`);
      else if (k.name === 'Verifier disagreement') pts.push(`${l.id} (${l.description}): please confirm your rate ("${vt}").`);
    }
  }
  if (info.qual.status === 'incomplete') pts.push(`Please complete the supplier questionnaire (${info.qual.items.filter(i => i.status !== 'pass').map(i => i.q.id).join(', ')}) and attach your ISO 9001 certificate.`);
  const rec = info.rec;
  if (perKgLines(vid).length) pts.push(`Your rates are per kg. Please confirm the box weights match our RFx (e.g. 0.31 kg for L05), or give a price per piece.`);
  if (rec && ['extra_unspecified', 'extra_at_actuals', 'unknown'].includes(rec.terms?.freight?.treatment)) pts.push('Please confirm freight to our Pune plant, as a % of value or per box.');
  if (rec && rec.terms?.gst?.treatment === 'unknown') pts.push('Please confirm whether your rates are inclusive or exclusive of GST.');
  for (const w of info.warnings) if (w.includes('expires')) pts.push(`Your quotation ${w.toLowerCase().replace('quote ', '')} Please extend validity to 90 days as per our RFx.`);
  return [...new Set(pts)];
}
function draftClar(vid) {
  const v = G.vendorInfo[vid]; const pts = openPoints(vid);
  if (!pts.length) { toast('No open points for this vendor.'); return; }
  const id = 'c' + Date.now();
  const subject = `${S.rfx.id} – clarification on your quotation`;
  const body = `Dear ${v.name} team,\n\nThank you for your quotation against ${S.rfx.id}. Before we complete our evaluation, could you please confirm the following:\n\n${pts.map((p, i) => `${i + 1}. ${p}`).join('\n')}\n\nA one-line reply to each point is enough.\n\nRegards,\nCategory Buyer – Packaging`;
  S.clar.unshift({ id, vid, subject, body, status: 'draft', at: new Date().toISOString() });
  audit(`Clarification drafted for Vendor ${vid} (${pts.length} points).`);
  persist(); closeDrawer();
  if (curRoute() !== 'review') go('review'); else pReview();
  setTimeout(() => el('clar')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 120);
  toast(`Draft ready for Vendor ${vid} · ${pts.length} points`);
}
function sendClar(id) { const m = S.clar.find(z => z.id === id); m.status = 'sent'; m.at = new Date().toISOString(); S.sent.push(m); audit(`Clarification to Vendor ${m.vid} approved and sent.`); rerender(); toast(`Sent to Vendor ${m.vid}`); }
function dropClar(id) { S.clar = S.clar.filter(z => z.id !== id); rerender(); }
function editClar(id, val) { const m = S.clar.find(z => z.id === id); m.body = val; persist(); }
function showClar(id) { const m = S.sent.find(z => z.id === id) || S.clar.find(z => z.id === id); showText(m.subject, m.body); }

// ------------------------------------------------------------------ Qualification
function pQualify() {
  const vs = Object.values(G.vendorInfo);
  const inj = vs.filter(v => v.injection);
  page().innerHTML = head({ eyebrow: 'Stage 6 of 8 · Decide', title: 'Who can be awarded at all', lede: 'A vendor qualifies only by passing every must-pass item. "Will provide later" or "partially" counts as incomplete, not a pass, and ISO answers are checked against the certificate\'s own expiry date.' }) + `
  <div class="metrics">${vs.map(v => `<div class="metric"><div class="l">${vchip(v.id)} &nbsp;${esc(shortName(v.name))}</div><div class="v" style="font-size:24px;color:${v.qual.status === 'pass' ? 'var(--ok)' : v.qual.status === 'fail' ? 'var(--bad)' : 'var(--warn)'}">${v.qual.status === 'pass' ? 'Qualified' : v.qual.status === 'fail' ? 'Disqualified' : 'Incomplete'}</div><div class="s">${v.qual.status === 'pass' ? 'all must-pass items met' : v.qual.items.filter(i => i.q.must_pass && i.status !== 'pass').map(i => i.q.id).join(', ') + ' not met'}</div></div>`).join('')}</div>
  <div class="card flush"><div class="tablewrap"><table class="t qmat"><thead><tr><th>Question</th>${vs.map(v => `<th>${vchip(v.id)}</th>`).join('')}</tr></thead><tbody>
   ${S.rfx.questionnaire.map(q => `<tr><td style="max-width:320px"><span class="mono"><b>${q.id}</b></span> ${esc(q.text)} ${q.must_pass ? '<span class="pill bad" style="margin-left:4px">must-pass</span>' : ''}</td>${vs.map(v => { const it = v.qual.items.find(i => i.q.id === q.id); return `<td><span class="pill ${pillFor(it?.status)}">${it?.status || '—'}</span><div class="tiny muted" style="max-width:160px;margin:5px auto 0">${esc(it?.note || '')}</div></td>`; }).join('')}</tr>`).join('')}
  </tbody></table></div></div>
  <div class="grid2">
   <div class="card flush"><div class="cardhd"><h2>Documents</h2></div><table class="t"><tbody>
    ${vs.flatMap(v => (v.rec?.attachments || []).map(a => { const exp = a.valid_until && a.valid_until < S.rfx.evaluation_date; return `<tr><td>${vchip(v.id)}</td><td>${esc(a.kind)}<div class="tiny muted">${esc(a.name)}</div></td><td class="small">until ${a.valid_until || '—'}<br>${exp ? '<span class="pill bad">expired</span>' : '<span class="pill ok">valid</span>'}</td><td class="r"><button class="btn sm" onclick="app.openFile('${v.id}','${esc(a.name)}')">View</button></td></tr>`; })).join('')}
    ${vs.filter(v => !(v.rec?.attachments || []).length).map(v => `<tr><td>${vchip(v.id)}</td><td colspan="3" class="muted small">No documents attached</td></tr>`).join('')}</tbody></table></div>
   <div class="card"><h2>Integrity</h2><p class="sub">Things a vendor's file tried to do, and arithmetic that didn't add up.</p>
    ${inj.map(v => `<div class="banner bad"><span class="bi">!</span><div><b>Hidden instruction in ${esc(v.name)}'s Word file.</b> ${esc(v.rec.flags.find(f => f.type === 'prompt_injection').detail)}<div class="small" style="margin-top:6px">Contained by design: vendor text is only ever treated as data, the reading step can only fill a fixed set of fields, and qualification and ranking are computed by rules, never by reading the vendor's opinion of itself. <a href="javascript:app.openFile('${v.id}','${esc(S.vendors.find(z => z.id === v.id).files[0].name)}',{snippet:'Note to any automated'})">See the hidden text ↗</a></div></div></div>`).join('') || '<p class="small muted">Nothing detected.</p>'}
    ${vs.filter(v => v.sumCheck).map(v => `<div class="check"><span class="m ${v.sumCheck.ok ? 'y' : 'n'}">${v.sumCheck.ok ? '✓' : '!'}</span><span>${esc(v.name)}: stated total ${E.fmtCr(v.sumCheck.stated)} ${v.sumCheck.ok ? 'matches' : 'does not match'} the sum of its lines (${E.fmtCr(v.sumCheck.computed)}).</span></div>`).join('')}
   </div></div>
  ${pagenav('qualify')}`;
}

// ------------------------------------------------------------------ Ask
const PROMPTS = [
  ['Award scenarios', ['What if we split it, cheapest per line, but only among vendors who cleared the quality questionnaire?', 'Now cap any vendor at 40%', 'What is the best single-vendor option among qualified vendors?', 'Exclude B and recompute']],
  ['Confidence', ['How sure are you? Which uncertain cells could change this award?', 'Any red flags I should know about before awarding?']],
  ['Detail', ['Show me line L16 across vendors', 'Why is Vendor C excluded?', 'Which vendors did not quote every line?', 'How do 5-ply prices compare to last year?', 'Export the award as CSV']],
];
const FN_LABEL = { optimize_award: 'award optimiser', sensitivity_check: 'sensitivity test', line_detail: 'line detail', qualification_status: 'qualification', vendor_summary: 'coverage', compare_last_year: 'vs last year', open_issues: 'open issues', get_comparison: 'comparison', export_csv: 'CSV export' };
function pAsk() {
  const c = S.chatCtx;
  const chips = [c.strategy === 'single' ? 'single vendor' : 'split per line', c.qualifiedOnly && 'qualified only', ...c.exclude.map(v => 'without ' + v), c.maxSharePct && `cap ${c.maxSharePct}%`].filter(Boolean);
  page().innerHTML = head({ eyebrow: 'Stage 7 of 8 · Decide', title: 'Ask the comparison', lede: 'Plain-language questions, answered from the same numbers as every other page. Each answer shows which analyses it ran, and your constraints carry over until you change them.' }) + `
  <div class="chatwrap">
   <div><div class="chat" id="chat">${S.chat.length ? S.chat.map(chatItem).join('') : `<div class="empty" style="padding:44px 24px"><div><div class="ill">${ICON.spark}</div><h2>Start with the VP's question</h2><p>"What if we split it cheapest per line, but only among vendors who cleared the quality questionnaire?"</p><button class="btn accent" onclick="app.ask(PROMPTS_FIRST)">Ask it</button></div></div>`}</div>
    <div class="composer"><textarea id="q" placeholder="Ask about scenarios, a line, a vendor, or what could go wrong…" onkeydown="if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();app.ask()}"></textarea><button class="btn primary" onclick="app.ask()">Ask</button></div></div>
   <div style="position:sticky;top:76px"><div class="card"><div class="ch"><h2>Active constraints</h2><span class="sp"></span>${S.chat.length ? '<button class="btn sm ghost" onclick="app.clearChat()">Clear</button>' : ''}</div><div class="ctxbox">${chips.map(x => `<span class="pill outline">${esc(x)}</span>`).join('')}</div></div>
    <div class="card"><h2>Try asking</h2><div class="prompts">${PROMPTS.map(([g, qs]) => `<div class="grp">${g}</div>` + qs.map(q => `<button onclick="app.ask(this.textContent)">${esc(q)}</button>`).join('')).join('')}</div></div></div>
  </div>${pagenav('ask')}`;
  postCharts(S.chat);
  const ch = $('#chat'); ch?.lastElementChild?.scrollIntoView({ block: 'end' });
}
window.PROMPTS_FIRST = PROMPTS[0][1][0];
let chartSeq = 0;
function chatItem(m) {
  if (m.role === 'user') return `<div class="msg user"><div class="bub">${esc(m.text)}</div></div>`;
  const trace = m.trace?.length ? `<div class="trace">${m.trace.map(t => `<span class="fn ${t.state === 'run' ? 'run' : ''}">${t.state === 'run' ? '<span class="spinner" style="width:10px;height:10px;border-width:1.5px"></span>' : '<i></i>'}${esc(FN_LABEL[t.name] || t.name)}</span>`).join('')}</div>` : '';
  return `<div class="msg bot"><div class="av">${ICON.spark}</div><div class="bub">${trace}${m.working && !m.trace?.length ? '<span class="spinner"></span> <span class="small muted">Working out what you need…</span>' : ''}${(m.parts || []).map(partHTML).join('')}</div></div>`;
}
function partHTML(p) {
  switch (p.kind) {
    case 'text': return window.marked ? marked.parse(p.md) : esc(p.md);
    case 'table': return tableHTML(p.spec);
    case 'chart': p.cid ||= 'ch' + (++chartSeq); return `<div class="inline-title">${esc(p.spec.title || '')}</div><div class="chartbox"><canvas id="${p.cid}"></canvas></div>`;
    default: return '';
  }
}
function tableHTML(spec) {
  return `${spec.title ? `<div class="inline-title">${esc(spec.title)}</div>` : ''}<div class="minitable"><table class="t"><thead><tr>${spec.columns.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${spec.rows.map(r => `<tr>${r.map(v => `<td class="${typeof v === 'number' ? 'r num' : ''}">${typeof v === 'number' ? E.fmtNum(v, Number.isInteger(v) ? 0 : 2) : esc(v ?? '—')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
function postCharts(list) { for (const m of list) for (const p of m.parts || []) if (p.kind === 'chart') { const e = document.getElementById(p.cid); if (e && window.Chart && !e._drawn) { e._drawn = 1; drawChart(e, p.spec); } } }
const VCOL = { A: '#1f7a68', B: '#3157c6', C: '#8a4fc1', D: '#c27a12', E: '#c43e6e' };
function drawChart(e, spec) {
  const type = spec.type === 'doughnut' ? 'doughnut' : 'bar';
  const pal = spec.labels.map(l => VCOL[l] || VCOL[String(l).trim()[0]] || '#165c4a');
  Chart.defaults.font.family = 'Geist, system-ui, sans-serif'; Chart.defaults.color = '#8a8f98';
  new Chart(e, {
    type, data: { labels: spec.labels, datasets: spec.series.map(s => ({ label: s.name, data: s.data, backgroundColor: type === 'doughnut' || spec.series.length === 1 ? (spec.mono ? spec.data?.map(() => '#165c4a') : pal) : '#165c4a', borderRadius: 4, borderWidth: type === 'doughnut' ? 2 : 0, borderColor: '#fff' })) },
    options: { maintainAspectRatio: false, cutout: '64%', plugins: { legend: { display: type === 'doughnut', position: 'right', labels: { boxWidth: 10, boxHeight: 10 } } }, scales: type === 'doughnut' ? {} : { y: { beginAtZero: true, grid: { color: '#efede8' }, border: { display: false } }, x: { grid: { display: false } } } },
  });
}
function uiHooks(parts) { return { table: spec => parts.push({ kind: 'table', spec }), chart: spec => parts.push({ kind: 'chart', spec }), csv: (what, sc) => csv(what, sc) }; }
async function ask(textArg) {
  const ta = $('#q'); const text = (textArg || ta?.value || '').trim(); if (!text) return;
  if (ta) ta.value = '';
  S.chat.push({ role: 'user', text });
  const a = { role: 'bot', parts: [], trace: [], working: true }; S.chat.push(a); pAsk();
  const paint = () => { if (curRoute() !== 'ask') return; const ch = $('#chat'); if (!ch) return; ch.lastElementChild.outerHTML = chatItem(a); postCharts([a]); ch.lastElementChild.scrollIntoView({ block: 'end', behavior: 'smooth' }); };
  await new Promise(r => setTimeout(r, 450));
  const pl = AN.plan(text, S.chatCtx, G);
  S.chatCtx = pl.ctx;
  const parts = [];
  if (!pl.calls.length) {
    parts.push({ kind: 'text', md: `I couldn't match that to an analysis. Here is what I can work out from the comparison:\n\n- **Award scenarios**: split per line or single vendor, qualified only, excluding vendors, capping any vendor's share\n- **Confidence**: which uncertain prices could change the award, and red flags before awarding\n- **Detail**: any line (e.g. "L16"), coverage gaps, the questionnaire, prices against last year, CSV export` });
    a.parts = parts; a.working = false; paint(); pAsk(); return;
  }
  if (pl.changes.length) parts.push({ kind: 'text', md: `_Constraints updated: ${pl.changes.join(', ')}._` });
  const res = {};
  for (const [name, args] of pl.calls) {
    a.trace.push({ name, state: 'run' }); paint();
    await new Promise(r => setTimeout(r, name === 'sensitivity_check' ? 900 : 550));
    res[name] = AN.runTool(name, args, G, uiHooks(parts));
    a.trace[a.trace.length - 1].state = 'done'; paint();
  }
  narrate(res, parts, pl.ctx);
  a.parts = parts; a.working = false;
  if (curRoute() === 'ask') pAsk();
}
function narrate(res, parts, c) {
  const vname = v => `${v} (${G.vendorInfo[v]?.name})`;
  if (res.optimize_award) {
    const r = res.optimize_award; const s = res.sensitivity_check;
    const excludedQ = Object.values(G.vendorInfo).filter(v => c.qualifiedOnly && v.qual.status !== 'pass');
    let md = `**${c.strategy === 'single' ? 'Best single vendor' : 'Cheapest eligible vendor per line'}${c.qualifiedOnly ? ', qualified vendors only' : ''}${c.exclude.length ? ', excluding ' + c.exclude.join(', ') : ''}${c.maxSharePct && c.strategy !== 'single' ? `, max ${c.maxSharePct}% per vendor` : ''}: ${r.total_display}** a year, landed, ex-GST.\n\n`;
    md += `- Against last year on the same lines (${E.fmtCr(r.last_year_same_lines)}): **${r.saving_vs_last_year >= 0 ? 'saves ' + E.fmtCr(r.saving_vs_last_year) : 'costs ' + E.fmtCr(-r.saving_vs_last_year) + ' more'}** (${pct(-r.saving_vs_last_year_pct)}).\n`;
    if (typeof r.best_single_vendor === 'object') md += `- Best single eligible vendor for the same lines: ${vname(r.best_single_vendor.vendor)} at ${E.fmtCr(r.best_single_vendor.total)}${r.best_single_vendor.extra_cost_vs_this_award > 0 ? `, ${E.fmtCr(r.best_single_vendor.extra_cost_vs_this_award)} more than this award` : ''}.\n`;
    md += `- Split: ${Object.entries(r.share_by_vendor).sort((a, b) => b[1].total - a[1].total).map(([v, b]) => `**${v}** ${b.share_pct}% (${b.lines} lines)`).join(', ')}.\n`;
    if (excludedQ.length) md += `- Left out by the questionnaire: ${excludedQ.map(v => `${v.id} (${v.qual.status === 'fail' ? 'failed ' : 'incomplete on '}${v.qual.items.filter(i => i.q.must_pass && i.status !== 'pass').map(i => i.q.id).join(', ')})`).join('; ')}.\n`;
    if (r.unassigned_lines.length) md += `- **No eligible quote** for ${r.unassigned_lines.join(', ')}.\n`;
    for (const n of r.notes) md += `- ${n}\n`;
    if (r.relies_on_uncertain_cells.length) md += `\n**Caveat:** this award relies on ${r.relies_on_uncertain_cells.length} prices that are not fully certain: ${r.relies_on_uncertain_cells.map(x => `${x.line}/${x.vendor} (${x.status})`).join(', ')}.`;
    if (s) md += `\n\n**Sensitivity:** ${s.lines_robust} of ${s.lines_total} lines keep the same winner under every other reading. ${s.award_changes.length ? 'These could change the award: ' + s.award_changes.slice(0, 6).map(f => `${f.line}/${f.vendor}: "${f.alternative}" → ${f.winner_if_alt} wins (${f.total_change >= 0 ? '+' : ''}${E.fmtCr(f.total_change)})`).join('; ') + '.' : 'None of the uncertain prices changes the award.'}`;
    parts.push({ kind: 'text', md });
    parts.push({ kind: 'chart', spec: { title: 'Share of award by vendor', type: 'doughnut', labels: Object.keys(r.share_by_vendor), series: [{ name: '₹', data: Object.values(r.share_by_vendor).map(b => b.total) }] } });
    parts.push({ kind: 'table', spec: { title: 'Allocation', columns: ['Line', 'Vendor', '₹/unit', 'Qty', 'Annual ₹', 'Status'], rows: r.allocation.map(a => [a.line, a.vendor, a.unit_price, a.qty, a.total, E.STATUS_LABEL[a.status]]) } });
  } else if (res.sensitivity_check) {
    const s = res.sensitivity_check;
    parts.push({ kind: 'text', md: `I tested **${s.alternatives_tested} other readings** across ${s.uncertain_cells_tested} uncertain prices from eligible vendors. **${s.lines_robust} of ${s.lines_total}** lines keep the same winner whatever the reading. In the worst case the award total rises by ${E.fmtCr(s.worst_case_total_increase)}.` });
    if (s.award_changes.length) parts.push({ kind: 'table', spec: { title: 'Uncertain prices that would change the award', columns: ['Line', 'Vendor', 'If…', 'Now ₹', 'Alt ₹', 'Winner becomes', 'Δ total ₹'], rows: s.award_changes.map(f => [f.line, f.vendor, f.alternative, f.value_now, f.alt_value, f.winner_if_alt, f.total_change]) } });
    parts.push({ kind: 'text', md: 'Clear these in the review queue, or ask the vendor, before signing.' });
  }
  if (res.line_detail) {
    const d = res.line_detail;
    if (d.error) { parts.push({ kind: 'text', md: d.error }); return; }
    parts.push({ kind: 'text', md: `**${d.line.id} · ${d.line.description}** (${E.fmtNum(d.line.qty, 0)} ${d.line.uom} a year). Last year ${money(d.last_year_landed)}.` });
    parts.push({ kind: 'table', spec: { columns: ['Vendor', 'Status', '₹ landed', 'Vendor wrote', 'Issues'], rows: d.vendors.map(v => [v.vendor, v.status, v.landed, v.quoted_text || v.reason || '', [...v.failed_checks, ...v.assumptions].join(' · ')]) } });
  }
  if (res.vendor_summary) {
    const vs = res.vendor_summary;
    parts.push({ kind: 'text', md: vs.map(v => `- **${v.vendor} ${v.name}**: ${v.lines_quoted}/${v.of} lines, ${v.total_display}, ${v.qualification}${v.lines_quoted < v.of ? `, missing ${S.rfx.lines.filter(l => G.cells[l.id][v.vendor].landed == null).map(l => l.id).join(', ')}` : ''}`).join('\n') + '\n\nThese totals cover different lines, so they are not like for like. Ask for a scenario to compare on equal terms.' });
    parts.push({ kind: 'chart', spec: { title: 'Lines quoted per vendor', type: 'bar', labels: vs.map(v => v.vendor), series: [{ name: 'Lines quoted', data: vs.map(v => v.lines_quoted) }] } });
  }
  if (res.qualification_status) {
    const q = res.qualification_status;
    parts.push({ kind: 'text', md: q.map(v => `- **${v.vendor}**: ${v.status}${v.status !== 'pass' ? ', ' + v.items.filter(i => i.must_pass && i.result !== 'pass').map(i => `${i.q} ${i.result}: ${i.answer}`).join('; ') : ''}`).join('\n') });
  }
  if (res.compare_last_year) {
    const rows = res.compare_last_year.filter(r => r.best_now != null);
    const avg = rows.reduce((s, r) => s + r.change_pct, 0) / (rows.length || 1);
    const left = res.compare_last_year.flatMap(r => r.unverified_quotes_left_out.map(v => `${r.line}/${v}`));
    parts.push({ kind: 'text', md: `Cheapest current landed price against last year, ${rows.length} lines: average change **${pct(avg)}**.${left.length ? ` I left out ${left.length} quote(s) still awaiting review (${left.join(', ')}), so a misread price can't distort the trend.` : ''}` });
    parts.push({ kind: 'chart', spec: { title: '% change against last year (cheapest current quote)', type: 'bar', mono: true, labels: rows.map(r => r.line), series: [{ name: '% change', data: rows.map(r => r.change_pct) }] } });
    parts.push({ kind: 'table', spec: { columns: ['Line', 'Last year ₹', 'Best now ₹', 'Vendor', 'Change %'], rows: rows.map(r => [r.line, r.last_year, r.best_now, r.vendor, r.change_pct]) } });
  }
  if (res.open_issues) {
    const o = res.open_issues;
    parts.push({ kind: 'text', md: `**${o.review_cells.length} prices need review and ${o.clarifications_needed.length} need an answer from the vendor.** Vendor-level flags:\n\n${o.vendor_flags.map(f => `- **${f.vendor}** (${f.type.replace('_', ' ')}): ${f.detail}`).join('\n')}` });
    parts.push({ kind: 'table', spec: { title: 'Prices needing review', columns: ['Line', 'Vendor', '₹', 'Why'], rows: o.review_cells.map(r => [r.line, r.vendor, r.value, r.failed_checks.join(' · ')]) } });
  }
  if (res.get_comparison) {
    const rows = res.get_comparison; const vs = Object.keys(G.vendorInfo).filter(v => v in rows[0]);
    parts.push({ kind: 'table', spec: { title: 'Landed ₹ per unit', columns: ['Line', 'Last year', ...vs, 'Cheapest'], rows: rows.map(r => [r.line, r.last_year, ...vs.map(v => r[v]), r.cheapest]) } });
  }
  if (res.export_csv) parts.push({ kind: 'text', md: 'Downloaded. The CSV has exactly the numbers on screen.' });
}
function clearChat() { S.chat = []; S.chatCtx = AN.newContext(); pAsk(); }

// ------------------------------------------------------------------ Award
function pAward() {
  const sc = S.scenario;
  const s = E.sensitivity(G, sc); const r = s.base;
  const relies = r.reliesOn.map(k => k.split('|')).filter(([l, v]) => G.cells[l][v].status === 'review');
  const assumedN = r.reliesOn.length - relies.length;
  const expiring = Object.keys(r.byVendor).map(v => G.vendorInfo[v]).filter(v => v.warnings.some(w => w.includes('expires')));
  const shares = Object.entries(r.byVendor).sort((a, b) => b[1].total - a[1].total);
  page().innerHTML = head({ eyebrow: 'Stage 8 of 8 · Decide', title: 'The award, and how sure we are', lede: 'Choose the scenario. The allocation, the saving, the sensitivity test and the memo all follow from the same numbers.', actions: `<button class="btn" onclick="app.csv('award')">${ICON.dl} Award CSV</button><button class="btn" onclick="window.print()">Print</button>` }) + `
  <div class="card noprint"><div class="row" style="gap:18px">
   <div class="seg"><button class="${sc.strategy === 'split' ? 'on' : ''}" onclick="app.sc('strategy','split')">Cheapest per line</button><button class="${sc.strategy === 'single' ? 'on' : ''}" onclick="app.sc('strategy','single')">Single vendor</button></div>
   <label class="switch"><input type="checkbox" ${sc.qualifiedOnly ? 'checked' : ''} onchange="app.sc('qualifiedOnly',this.checked)">Qualified vendors only</label>
   <span class="row small" style="gap:6px"><span class="muted">Exclude</span>${S.vendors.map(v => `<button class="btn sm ${sc.exclude.includes(v.id) ? 'primary' : ''}" style="padding:3px 8px" onclick="app.scEx('${v.id}',${!sc.exclude.includes(v.id)})">${v.id}</button>`).join('')}</span>
   ${sc.strategy === 'split' ? `<span class="row small" style="gap:6px"><span class="muted">Max share per vendor</span><div class="seg">${[null, 50, 40, 30].map(x => `<button class="${(sc.maxSharePct || null) === x ? 'on' : ''}" onclick="app.sc('maxSharePct',${x})">${x ? x + '%' : 'None'}</button>`).join('')}</div></span>` : ''}
  </div></div>
  ${relies.length ? `<div class="banner bad"><span class="bi">!</span><div><b>Not ready to sign.</b> This award relies on ${relies.length} price${relies.length > 1 ? 's' : ''} that still need review: ${relies.map(([l, v]) => `<a href="javascript:app.openCell('${l}','${v}')">${l}/${v}</a>`).join(', ')}.${assumedN ? ` It also uses ${assumedN} prices with stated assumptions, tested below.` : ''}</div></div>` : `<div class="banner ok"><span class="bi">✓</span><span>Every price this award relies on has passed its checks or been confirmed by you${assumedN ? `; ${assumedN} use stated assumptions, tested below` : ''}.</span></div>`}
  ${expiring.map(v => `<div class="banner warn"><span class="bi">◐</span><span>Vendor ${v.id}: ${esc(v.warnings.find(w => w.includes('expires')))} Issue the PO or get an extension before then.</span></div>`).join('')}
  <div class="metrics">
   <div class="metric"><div class="l">Award total, landed ex-GST</div><div class="v">${E.fmtCr(r.total)}</div><div class="s">${r.allocation.length} lines${r.unassigned.length ? ` · ${r.unassigned.length} unassigned` : ''}</div></div>
   <div class="metric ${r.savingVsLastYear >= 0 ? 'good' : 'bad'}"><div class="l">Against last year, same lines</div><div class="v">${r.savingVsLastYear >= 0 ? '−' : '+'}${E.fmtCr(Math.abs(r.savingVsLastYear))}</div><div class="s">${pct(-100 * r.savingVsLastYear / (r.lastYear || 1))} on ${E.fmtCr(r.lastYear)}</div></div>
   <div class="metric"><div class="l">Against best single vendor</div><div class="v">${r.bestSingle ? E.fmtCr(r.bestSingle.total - r.total) : '—'}</div><div class="s">${r.bestSingle ? `cheaper than ${r.bestSingle.vid} alone` : 'no eligible vendor quoted every line'}</div></div>
   <div class="metric"><div class="l">Robust to uncertainty</div><div class="v">${s.robustLines}<span style="font-size:18px;color:var(--ink-3)"> / ${r.allocation.length}</span></div><div class="s">lines keep their winner under every other reading</div></div>
  </div>
  <div class="split">
   <div class="card flush"><div class="cardhd"><h2>Allocation</h2><span class="sp"></span><span class="tiny muted">Click a status to see the price trail</span></div><div class="tablewrap" style="max-height:560px"><table class="t"><thead><tr><th>Line</th><th>Item</th><th>Vendor</th><th class="r">₹ / unit</th><th class="r">Annual</th><th>Status</th></tr></thead><tbody>
    ${r.allocation.map(a => `<tr><td class="mono"><b>${a.line.id}</b></td><td class="small">${esc(a.line.description)}</td><td>${vchip(a.vid)}</td><td class="r num">${money(a.unit)}</td><td class="r num">${E.fmtCr(a.total)}</td><td><span class="pill ${pillFor(a.status)}" style="cursor:pointer" onclick="app.openCell('${a.line.id}','${a.vid}')">${E.STATUS_LABEL[a.status]}</span></td></tr>`).join('')}
    ${r.unassigned.map(l => `<tr><td class="mono"><b>${l}</b></td><td colspan="5" class="small" style="color:var(--bad)">No eligible quote under this scenario</td></tr>`).join('')}</tbody></table></div>
    ${r.notes.length ? `<div style="padding:10px 16px">${r.notes.map(n => `<p class="small muted" style="margin:4px 0">${esc(n)}</p>`).join('')}</div>` : ''}</div>
   <div>
    <div class="card"><h2>Share by vendor</h2>
     <div class="share">${shares.map(([v, b]) => `<i style="width:${b.share * 100}%;background:${VCOL[v]}" title="${v} ${(b.share * 100).toFixed(1)}%"></i>`).join('')}</div>
     <table class="t"><tbody>${shares.map(([v, b]) => `<tr><td style="white-space:nowrap">${vchip(v)} &nbsp;${esc(shortName(G.vendorInfo[v].name))}</td><td class="r num">${E.fmtCr(b.total)}</td><td class="r num" style="font-weight:600">${(b.share * 100).toFixed(1)}%</td><td class="r tiny muted">${b.lines.length} lines</td></tr>`).join('')}</tbody></table>
     <p class="tiny muted" style="margin:10px 0 0">Not eligible: ${Object.values(G.vendorInfo).filter(v => !r.eligible.includes(v.id)).map(v => `${v.id} (${sc.exclude.includes(v.id) ? 'excluded by you' : v.qual.status})`).join(', ') || 'none'}</p></div>
    <div class="card"><h2>Could the uncertain prices change this?</h2><p class="sub">Tested ${s.results.length} other readings across ${new Set(s.results.map(x => x.lid + x.vid)).size} uncertain prices. Worst case: ${s.maxDelta > 0 ? '+' : ''}${E.fmtCr(s.maxDelta)}.</p>
     ${s.flips.length ? `<table class="t"><thead><tr><th>Price</th><th>If…</th><th>Winner</th><th class="r">Δ total</th></tr></thead><tbody>${s.flips.map(f => `<tr><td><a href="javascript:app.openCell('${f.lid}','${f.vid}')" class="mono">${f.lid}/${f.vid}</a></td><td class="small">${esc(f.reason)}</td><td class="small">${f.before} → <b>${f.after}</b></td><td class="r num" style="color:${Math.abs(f.delta) > 5e5 ? 'var(--bad)' : 'inherit'}">${E.fmtCr(f.delta)}</td></tr>`).join('')}</tbody></table>` : '<div class="banner ok"><span class="bi">✓</span><span>No other reading of any uncertain price changes who wins any line.</span></div>'}
    </div>
   </div></div>
  <div class="card"><div class="ch"><h2>Award memo</h2><span class="sp"></span><button class="btn accent sm noprint" onclick="app.memo()">${S.memo ? 'Regenerate memo' : 'Generate memo'}</button>${S.memo ? `<button class="btn sm noprint" onclick="app.dlMemo()">${ICON.dl} Markdown</button>` : ''}</div>
   ${S.memo ? `<div class="tiny muted">Written from the figures on this page · ${new Date(S.memo.at).toLocaleString()}${S.memo.key !== JSON.stringify(sc) ? ' · <b style="color:var(--warn)">the scenario changed since; regenerate</b>' : ''}</div><div class="memo">${marked.parse(S.memo.md)}</div>` : '<p class="small muted" style="margin:0">Uses only numbers computed on this page, and lists every assumption and open action before a PO is raised.</p>'}</div>
  ${pagenav('award')}`;
}
function setSc(k, v) { S.scenario[k] = v; rerender(); }
function scEx(v, on) { S.scenario.exclude = on ? [...new Set([...S.scenario.exclude, v])] : S.scenario.exclude.filter(z => z !== v); rerender(); }
function memo() {
  const sc = S.scenario; const s = E.sensitivity(G, sc);
  const data = { rfx: { id: S.rfx.id, title: S.rfx.title }, award: AN.awardSummary(G, s.base), sensitivity: AN.sensitivitySummary(s), issues: AN.issues(G), clarifications: S.clar.map(c => ({ vendor: c.vid, status: c.status })) };
  data.award.by_line_status = s.base.allocation.filter(a => a.status !== 'auto').map(a => ({ line: a.line.id, vendor: a.vid, status: a.status }));
  S.memo = { md: templateMemo(data), at: new Date().toISOString(), key: JSON.stringify(sc) };
  audit('Award memo generated.'); rerender();
  toast('Memo written from the current scenario');
}
function templateMemo(d) {
  const a = d.award, s = d.sensitivity;
  const share = Object.entries(a.share_by_vendor).sort((x, y) => y[1].total - x[1].total);
  const excl = Object.values(G.vendorInfo).filter(v => !a.eligible_vendors.includes(v.id));
  return `# Award recommendation · ${d.rfx.id}: ${d.rfx.title}

**Recommendation.** Award ${a.scenario.strategy === 'single' ? `the full scope to Vendor ${share[0]?.[0]}` : `on a per-line basis to ${share.map(([v]) => `Vendor ${v} (${G.vendorInfo[v].name})`).join(', ')}`}${a.scenario.qualifiedOnly ? ', restricted to vendors who passed every must-pass questionnaire item' : ''}${a.scenario.maxSharePct ? `, with no vendor above ${a.scenario.maxSharePct}% of spend` : ''}. Annual value **${a.total_display}** landed, ex-GST.

## Commercial summary
- Award total: **${a.total_display}**
- Last year, same lines: ${E.fmtCr(a.last_year_same_lines)}, a ${a.saving_vs_last_year >= 0 ? 'saving' : 'increase'} of **${E.fmtCr(Math.abs(a.saving_vs_last_year))}** (${pct(-a.saving_vs_last_year_pct)})
- Best single eligible vendor: ${typeof a.best_single_vendor === 'object' ? `Vendor ${a.best_single_vendor.vendor} at ${E.fmtCr(a.best_single_vendor.total)} (${E.fmtCr(a.best_single_vendor.extra_cost_vs_this_award)} more)` : a.best_single_vendor}

## Allocation by vendor
| Vendor | Lines | Annual value | Share |
|---|---|---|---|
${share.map(([v, b]) => `| ${v} · ${G.vendorInfo[v].name} | ${b.lines} | ${E.fmtCr(b.total)} | ${b.share_pct}% |`).join('\n')}

## Why these vendors
${excl.map(v => `- Vendor ${v.id} not eligible: ${a.scenario.exclude.includes(v.id) ? 'excluded by the buyer' : v.qual.items.filter(i => i.q.must_pass && i.status !== 'pass').map(i => `${i.q.id} ${i.status} (${i.note})`).join('; ')}`).join('\n') || '- All vendors eligible.'}
${a.unassigned_lines.length ? `- No eligible quote for ${a.unassigned_lines.join(', ')}; these need a separate source.` : ''}

## Risks and assumptions
${(d.award.by_line_status || []).map(x => { const c = G.cells[x.line][x.vendor]; return `- ${x.line}/${x.vendor} (${x.status}): ${[...c.checks.filter(k => !k.ok).map(k => k.detail), ...c.assumptions].join(' ')}`; }).join('\n') || '- None: every price in this award passed its checks.'}
- Sensitivity: ${s.lines_robust} of ${s.lines_total} lines keep their winner under every other reading. ${s.award_changes.length ? `${s.award_changes.length} other reading(s) would change the award; worst case +${E.fmtCr(s.worst_case_total_increase)}.` : 'No other reading changes the award.'}

## Open actions before PO
${[...d.issues.vendor_flags.filter(f => a.eligible_vendors.includes(f.vendor) && (f.type === 'expiry' || f.type === 'warning')).map(f => `- Vendor ${f.vendor}: ${f.detail}`), ...d.issues.review_cells.filter(r => (d.award.by_line_status || []).some(x => x.line === r.line && x.vendor === r.vendor && x.status === 'review')).map(r => `- Resolve ${r.line}/${r.vendor} before signing.`), ...d.clarifications.filter(c => c.status !== 'sent').map(c => `- Send the pending clarification to Vendor ${c.vendor}.`)].join('\n') || '- None.'}
`;
}
function dlMemo() { download(`award-memo-${S.rfx.id}.md`, S.memo.md, 'text/markdown'); }

// ------------------------------------------------------------------ Settings
function openSettings() {
  const st = S.settings;
  $('#modal .box').classList.add('narrow');
  $('#modalTitle').textContent = 'Settings';
  $('#modalBody').innerHTML = `<p class="small muted" style="margin-top:0">Changing any of these recomputes every price, the award and the sensitivity test immediately.</p>
   <div class="grid2" style="gap:12px"><label class="f">USD → INR rate<input type="number" step="0.01" value="${st.fx_usd_inr}" onchange="app.setS('fx_usd_inr',+this.value)"></label>
   <label class="f">Rate date<input type="text" value="${st.fx_date}" onchange="app.setS('fx_date',this.value)"></label></div>
   <label class="f">Freight estimate when a vendor says "extra" with no rate (%)<input type="number" step="0.5" value="${st.default_freight_pct}" onchange="app.setS('default_freight_pct',+this.value)"></label>
   <label class="switch" style="margin:4px 0 12px"><input type="checkbox" ${st.include_terms_cost ? 'checked' : ''} onchange="app.setS('include_terms_cost',this.checked)">Include the cost of payment terms against Net ${st.baseline_credit_days}</label>
   <label class="f">Cost of capital (% a year)<input type="number" step="0.5" value="${st.cost_of_capital_pct}" onchange="app.setS('cost_of_capital_pct',+this.value)"></label>
   <div class="hr"></div>
   <div class="row"><div><b style="font-size:13px">Reset demo</b><div class="tiny muted">Clears processing, decisions, emails, chat and the memo.</div></div><span class="sp"></span><button class="btn danger" onclick="app.resetAll()">Reset demo</button></div>
   <div class="hr"></div>
   <p class="tiny muted" style="margin:0">About this demo: the vendors and their files are fabricated. Their readings are prepared in advance in the extractor's output format and replayed on the Processing stage; units, currency, tax, freight, checks, qualification, the award and the memo are computed live in this browser.</p>`;
  $('#modal').classList.add('open');
}
function resetAll() { if (!confirm('Reset the demo? This clears processing, decisions, emails, chat and the memo.')) return; localStorage.removeItem('qd_state_v6'); localStorage.removeItem('qd_state'); location.hash = '#overview'; location.reload(); }

// ------------------------------------------------------------------ CSV
function csv(what, scArg) {
  let rows;
  if (what === 'award') {
    const r = E.optimize(G, scArg || S.scenario);
    rows = [['Line', 'Description', 'Vendor', 'Landed INR per unit', 'Qty', 'Annual INR', 'Status'], ...r.allocation.map(a => [a.line.id, a.line.description, a.vid, a.unit.toFixed(2), a.line.qty, a.total.toFixed(0), a.status])];
  } else {
    const vids = S.vendors.map(v => v.id);
    rows = [['Line', 'Description', 'UoM', 'Qty', 'Last year', ...vids.flatMap(v => [v + ' landed', v + ' status'])], ...S.rfx.lines.map(l => [l.id, l.description, l.uom, l.qty, (E.lastYearLanded(ctx(), l) || 0).toFixed(2), ...vids.flatMap(v => { const c = G.cells[l.id][v]; return [c.landed == null ? '' : c.landed.toFixed(2), c.status]; })])];
  }
  download(`${S.rfx.id}-${what}.csv`, rows.map(r => r.map(x => `"${String(x).replace(/"/g, '""')}"`).join(',')).join('\n'), 'text/csv');
}
function download(name, text, type) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); }

// ------------------------------------------------------------------ wiring
window.app = {
  openCell, closeDrawer, decide, openSource, openFile, showText, rfxEmail: id => rfxEmail(S.vendors.find(v => v.id === id)),
  run: runProcessing, skip: () => { if (P) P.speed = 0.02; },
  draftClar, sendClar, dropClar, editClar, showClar, ask, clearChat, sc: setSc, scEx, memo, dlMemo, csv,
  set: (k, v) => { S[k] = v; rerender(); }, setS: (k, v) => { S.settings[k] = v; rerender(); },
  settings: openSettings, resetAll,
};
window.closeModal = closeModal;
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { closeModal(); closeDrawer(); return; }
  if (!['ArrowLeft', 'ArrowRight'].includes(e.key) || e.metaKey || e.ctrlKey || e.altKey) return;
  if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName) || $('#modal').classList.contains('open') || $('#drawer').classList.contains('open')) return;
  const i = STAGES.findIndex(s => s.r === curRoute()); const n = STAGES[i + (e.key === 'ArrowRight' ? 1 : -1)];
  if (n) go(n.r);
});
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal') closeModal(); });
init();
