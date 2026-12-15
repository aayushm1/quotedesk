import * as E from './engine.js?v=5';
import * as P from './prompts.js?v=5';
import * as LLM from './llm.js?v=5';
import * as AN from './analyst.js?v=5';
import { toBlocks, toHTML, esc, kindOf } from './readers.js?v=5';

const VCOLOR = { A: '#0f766e', B: '#2563eb', C: '#9333ea', D: '#d97706', E: '#db2777', F: '#475569', G: '#65a30d', H: '#0891b2' };
const S = {
  rfx: null, history: {}, vendors: [], settings: {}, snapshot: null, truth: null,
  extractions: {}, source: {}, decisions: {}, verify: {}, clar: [], sent: [], audit: [], busy: {}, errors: {},
  scenario: { strategy: 'split', qualifiedOnly: true, exclude: [], maxSharePct: null },
  chat: [], chatApi: [], chatCtx: AN.newContext(), rfxChat: [], rfxApi: [], memo: null, showRaw: false, cmpQualified: true,
};
let G = null;
const $ = s => document.querySelector(s);
const page = () => $('#page');
const money = x => E.fmtINR(x);
const pct = x => (x >= 0 ? '+' : '') + x.toFixed(1) + '%';

// ------------------------------------------------------------------ boot
async function init() {
  const j = f => fetch('data/' + f).then(r => r.json());
  const [rfx, hist, vj, snap, truth] = await Promise.all([j('rfx.json'), j('history.json'), j('vendors.json'), j('snapshot.json'), j('ground_truth.json')]);
  S.rfx = rfx; S.history = Object.fromEntries(hist.history.map(h => [h.line_id, h]));
  S.vendors = vj.vendors.map(v => ({ ...v, files: v.files.map(f => ({ ...f, src: 'vendors/' + f.name })) }));
  S.settings = { ...vj.settings, include_terms_cost: false };
  S.snapshot = snap; S.truth = truth;
  for (const [k, v] of Object.entries(snap.vendors)) { S.extractions[k] = v; S.source[k] = { kind: 'snapshot' }; }
  restore();
  recompute();
  window.addEventListener('hashchange', route);
  route();
}
function persist() {
  const live = Object.fromEntries(Object.entries(S.extractions).filter(([k]) => S.source[k]?.kind === 'live'));
  const extra = S.vendors.filter(v => v.uploaded).map(v => ({ ...v, files: v.files.map(f => ({ name: f.name, kind: f.kind })) }));
  localStorage.setItem('qd_state', JSON.stringify({ decisions: S.decisions, live, source: S.source, settings: S.settings, clar: S.clar, sent: S.sent, audit: S.audit, scenario: S.scenario, extra, verify: S.verify }));
}
function restore() {
  try {
    const d = JSON.parse(localStorage.getItem('qd_state') || 'null'); if (!d) return;
    Object.assign(S, { decisions: d.decisions || {}, settings: { ...S.settings, ...d.settings }, clar: d.clar || [], sent: d.sent || [], audit: d.audit || [], scenario: d.scenario || S.scenario, verify: d.verify || {} });
    for (const v of d.extra || []) if (!S.vendors.find(z => z.id === v.id)) S.vendors.push({ ...v, files: v.files.map(f => ({ ...f, src: null })) });
    for (const [k, v] of Object.entries(d.live || {})) { S.extractions[k] = v; S.source[k] = d.source?.[k] || { kind: 'live' }; }
  } catch (e) { console.warn(e); }
}
function ctx() { return { rfx: S.rfx, vendors: S.vendors, settings: S.settings, history: S.history, extractions: S.extractions, decisions: S.decisions }; }
function recompute() {
  G = E.buildGrid(ctx());
  const n = reviewItems().length;
  $('#nav-review').textContent = n; $('#nav-review').style.display = n ? '' : 'none';
  const live = LLM.isLive();
  $('#modeBadge').className = 'mode ' + (live ? 'live' : 'snap');
  $('#modeText').textContent = live ? `Live AI · ${LLM.getModel()}` : 'Snapshot mode (no API key)';
}
function audit(text) { S.audit.unshift({ at: new Date().toISOString(), text }); S.audit = S.audit.slice(0, 200); }

const ROUTES = { overview: ['Overview', pOverview], rfx: ['1 · RFx co-pilot', pRfx], inbox: ['2 · Dispatch & inbox', pInbox], extract: ['3 · Extraction', pExtract], compare: ['4 · Comparison', pCompare], review: ['Review queue', pReview], questionnaire: ['Questionnaire & documents', pQuestionnaire], analyst: ['5 · Analyst chat', pAnalyst], award: ['Award & memo', pAward], settings: ['Settings & API key', pSettings] };
function route() {
  const r = (location.hash || '#overview').slice(1).split('?')[0];
  const [title, fn] = ROUTES[r] || ROUTES.overview;
  $('#title').textContent = title;
  document.querySelectorAll('.nav a[data-r]').forEach(a => a.classList.toggle('active', a.dataset.r === r));
  closeDrawer();
  fn();
  window.scrollTo(0, 0);
}
const rerender = () => { recompute(); persist(); const r = (location.hash || '#overview').slice(1); (ROUTES[r] || ROUTES.overview)[1](); };

const pillFor = st => ({ auto: 'ok', assumed: 'warn', review: 'bad', confirmed: 'info', nobid: 'mute', pass: 'ok', fail: 'bad', incomplete: 'warn' }[st] || 'mute');
const qualPill = v => `<span class="pill ${pillFor(v.qual.status)}">${v.qual.status === 'pass' ? 'Qualified' : v.qual.status === 'fail' ? 'Disqualified' : 'Incomplete'}</span>`;
const legend = () => `<div class="legend"><span class="st-auto"><i></i>Auto-accepted (high confidence, checks pass)</span><span class="st-assumed"><i></i>Assumption applied</span><span class="st-review"><i></i>Needs review</span><span class="st-confirmed"><i></i>Buyer confirmed</span><span class="st-nobid"><i></i>No bid</span></div>`;

// ------------------------------------------------------------------ Overview
function pOverview() {
  const cells = Object.values(G.cells).flatMap(r => Object.values(r));
  const quoted = cells.filter(c => c.landed != null).length;
  const rev = cells.filter(c => c.status === 'review').length;
  const ly = S.rfx.lines.reduce((s, l) => s + (E.lastYearLanded(ctx(), l) || 0) * l.qty, 0);
  const vp = E.optimize(G, { strategy: 'split', qualifiedOnly: true, exclude: [] });
  page().innerHTML = `
  ${modeBanner()}
  <div class="card"><h2>Kill the Quote Spreadsheet</h2>
   <p style="margin:0 0 6px;max-width:900px">A buyer sent RFx <b>${S.rfx.id}</b> (${S.rfx.lines.length} lines of corrugated packaging, about ${E.fmtCr(ly)} a year) to five vendors. They answered with an Excel that ignores the template, a PDF with a discount in a footnote, a Word doc with prices in paragraphs, an angled phone photo, and a one-line email. QuoteDesk reads all of it, lands it in one comparison (same lines, same units, same currency), shows exactly where it is unsure, and lets the buyer ask questions in plain language, all the way to an award memo.</p>
   <p class="muted small" style="margin:0">Design principle: <b>the model reads, code does the math, the buyer decides.</b> Every number links back to the vendor's own words.</p></div>
  <div class="kpis">
   <div class="kpi"><div class="l">Last year's spend, same lines</div><div class="v num">${E.fmtCr(ly)}</div><div class="s">landed, ex-GST</div></div>
   <div class="kpi"><div class="l">Vendor replies</div><div class="v">5</div><div class="s">xlsx · pdf · docx · photo · email</div></div>
   <div class="kpi"><div class="l">Prices extracted</div><div class="v num">${quoted} / ${S.rfx.lines.length * S.vendors.length}</div><div class="s">the rest are no-bids, shown as gaps</div></div>
   <div class="kpi"><div class="l">Need a human look</div><div class="v num" style="color:var(--bad)">${reviewItems().length}</div><div class="s">${rev} uncertain cells + clarifications</div></div>
   <div class="kpi"><div class="l">VP scenario: cheapest per line, qualified only</div><div class="v num">${E.fmtCr(vp.total)}</div><div class="s">${pct(-100 * vp.savingVsLastYear / vp.lastYear)} vs last year</div></div>
  </div>
  <div class="card"><h2>One flow, five stages</h2><div class="flow">
   ${[['1', 'RFx co-pilot', 'Buyer talks the RFx into existence: lines, specs, questionnaire, terms.', 'Claude', '#rfx'],
      ['2', 'Dispatch & inbox', 'RFx emailed to 5 vendors; replies arrive in whatever shape they like.', 'Stubbed SMTP', '#inbox'],
      ['3', 'Extraction', 'Per-format readers + Claude (vision for the photo) → one canonical record per vendor.', 'Claude', '#extract'],
      ['4', 'Normalize & verify', 'Code converts units, currency, GST, freight; runs cross-checks; builds the review queue.', 'Deterministic code', '#compare'],
      ['5', 'Analyst & award', 'Plain-language questions → tool calls → tables, charts, sensitivity, memo.', 'Claude + code', '#analyst']]
     .map(([n, t, d, tag, h]) => `<a class="st" href="${h}" style="text-decoration:none;color:inherit"><span class="pill ${tag.includes('Claude') ? 'info' : tag.includes('Stub') ? 'mute' : 'ok'} tag">${tag}</span><b>${n}. ${t}</b><span class="small muted">${d}</span></a>`).join('')}
  </div></div>
  <div class="grid2">
   <div class="card"><h2>Try these in the demo</h2><ol style="margin:0;padding-left:18px;line-height:1.9">
    <li>Open <a href="#compare">Comparison</a> and click the red <b>L16 · Vendor D</b> cell: a decimal slip on the phone photo, caught by a check against last year's price.</li>
    <li>Click <b>L21 · Vendor C</b>: "₹ per box" read as a box of 25, with the sentence that justifies it, and the alternative reading.</li>
    <li>Open <a href="#questionnaire">Questionnaire &amp; docs</a>: Vendor C's ISO certificate expired, and its Word file hides a prompt-injection line.</li>
    <li>In <a href="#analyst">Analyst chat</a> ask the VP's question: <i>"What if we split it, cheapest per line, but only among vendors who cleared the quality questionnaire?"</i>, then <i>"now cap any vendor at 40%"</i>.</li>
    <li>On <a href="#award">Award</a>, read the sensitivity panel: which uncertain cells could change the decision, and by how much.</li>
    <li>Clear items in the <a href="#review">Review queue</a> and watch the award recompute; draft a clarification email to Vendor E.</li>
   </ol></div>
   <div class="card"><h2>What is live and what is stubbed</h2><table class="t">
    <tr><th>Part</th><th>Without a key (this page as hosted)</th><th>With your Claude API key</th></tr>
    <tr><td>Extraction</td><td>Prepared snapshot in the extractor's schema</td><td>Claude reads the real xlsx / pdf / docx / photo / emails; scored against an answer key</td></tr>
    <tr><td>Normalization, checks, optimizer, sensitivity</td><td colspan="2">Always live, deterministic JavaScript in your browser</td></tr>
    <tr><td>Analyst chat</td><td>Rule-based question parser calling the same tools</td><td>Claude chooses tools; code computes every number</td></tr>
    <tr><td>RFx co-pilot, clarification emails, memo</td><td>Templates from computed data</td><td>Claude drafts; buyer approves</td></tr>
    <tr><td>Email to vendors</td><td colspan="2">Simulated outbox (no real SMTP)</td></tr>
   </table><p class="small muted">Your key stays in this browser and is sent only to api.anthropic.com. <a href="docs.html">Read the solution document →</a></p></div>
  </div>`;
}
function modeBanner() {
  return LLM.isLive() ? `<div class="banner ok">● Live AI is on (${LLM.getModel()}). Extraction, analyst, co-pilot, clarification drafts and the memo call Claude from your browser.</div>`
    : `<div class="banner warn">● Snapshot mode. All math, checks and the optimizer run live, but extraction comes from a prepared snapshot and the analyst uses a rule-based parser. <a href="#settings">Add a Claude API key</a> to run the real AI loops on the real vendor files.</div>`;
}

// ------------------------------------------------------------------ RFx
function pRfx() {
  const r = S.rfx;
  page().innerHTML = `<div class="grid2" style="grid-template-columns:1.25fr 1fr">
  <div>
   <div class="card"><h2>${esc(r.id)} · ${esc(r.title)}</h2>
    <p style="margin:0 0 8px">${esc(r.scope)}</p>
    <div class="row small"><span class="pill mute">Issued ${r.issued}</span><span class="pill mute">Due ${r.due}</span><span class="pill mute">Evaluation date ${r.evaluation_date}</span></div>
    <h3>Commercial terms</h3><table class="t">${Object.entries(r.terms).map(([k, v]) => `<tr><td class="muted" style="width:150px">${k.replace(/_/g, ' ')}</td><td>${esc(v)}</td></tr>`).join('')}</table>
    <h3>Questionnaire</h3><table class="t">${r.questionnaire.map(q => `<tr><td style="width:40px"><b>${q.id}</b></td><td>${esc(q.text)}</td><td>${q.must_pass ? '<span class="pill bad">must-pass</span>' : '<span class="pill mute">desirable</span>'}</td></tr>`).join('')}</table>
   </div>
   <div class="card"><h2>Line items (${r.lines.length})</h2><div class="tablewrap"><table class="t"><tr><th>ID</th><th>Description</th><th>Spec</th><th>UoM</th><th class="r">kg/pc</th><th class="r">Annual qty</th></tr>
    ${r.lines.map(l => `<tr><td><b>${l.id}</b></td><td>${esc(l.description)}</td><td class="small muted">${esc(l.spec)}</td><td>${l.uom}</td><td class="r num">${l.weight_kg ?? '—'}</td><td class="r num">${E.fmtNum(l.qty, 0)}</td></tr>`).join('')}</table></div>
    <p class="small muted">Board weight per piece is in the RFx on purpose: it is what lets the engine compare a ₹/kg quote with a ₹/piece quote.</p></div>
  </div>
  <div><div class="card" style="position:sticky;top:70px"><h2>RFx co-pilot</h2>
   ${LLM.isLive() ? '<p class="small muted" style="margin-top:0">Describe what you need. The co-pilot asks back when something would change a vendor\'s price, then drafts the RFx as structured JSON.</p>' : '<div class="banner warn">The co-pilot is a live Claude conversation. <a href="#settings">Add an API key</a> to use it. The RFx on the left is the one this demo dataset was built from.</div>'}
   <div class="chat" id="rfxChat" style="max-height:52vh;overflow:auto">${S.rfxChat.map(chatItem).join('') || `<div class="suggest"><button onclick="app.rfxSuggest(this)">We need corrugated boxes for our Pune plant next year, about 30 SKUs, 3-ply and 5-ply mostly, plus tape and stretch film.</button><button onclick="app.rfxSuggest(this)">Add a quality questionnaire: ISO 9001, capacity, test reports, and our Net 45 terms.</button></div>`}</div>
   <div class="composer"><textarea id="rfxIn" placeholder="${LLM.isLive() ? 'e.g. 3-ply boxes, 10 sizes, roughly 3 lakh pieces a year each…' : 'Add an API key to talk to the co-pilot'}" ${LLM.isLive() ? '' : 'disabled'}></textarea><button class="btn primary" onclick="app.rfxSend()" ${LLM.isLive() ? '' : 'disabled'}>Send</button></div>
  </div></div></div>`;
  postCharts(S.rfxChat);
}
async function rfxSend(textArg) {
  const ta = $('#rfxIn'); const text = (textArg || ta?.value || '').trim(); if (!text) return;
  S.rfxChat.push({ role: 'user', parts: [{ kind: 'text', md: text }] }); S.rfxApi.push({ role: 'user', content: text });
  const a = { role: 'assistant', parts: [{ kind: 'busy' }] }; S.rfxChat.push(a); pRfx();
  try {
    const msg = await LLM.call({ system: P.RFX_COPILOT_SYSTEM, messages: S.rfxApi, effort: 'low', maxTokens: 16000 });
    S.rfxApi.push({ role: 'assistant', content: msg.content });
    const t = LLM.textOf(msg);
    a.parts = [{ kind: 'text', md: t.replace(/```json[\s\S]*?```/, '').trim() || 'Draft ready.' }];
    try { const j = LLM.parseJSON(t); if (j.lines) a.parts.push({ kind: 'rfxdraft', rfx: j }); } catch { }
  } catch (e) { a.parts = [{ kind: 'error', text: LLM.friendlyError(e) }]; }
  pRfx();
}

// ------------------------------------------------------------------ Inbox
function rfxEmail(v) {
  return `From: buyer.packaging@buyer.example\nTo: ${v.contact}\nDate: Mon, 30 Nov 2026 10:00 +0530\nSubject: ${S.rfx.id} – ${S.rfx.title}\n\nDear ${v.name} team,\n\nPlease quote for the ${S.rfx.lines.length} items in the attached RFx (${S.rfx.id}), per unit of measure, ex-GST, delivered to our Pune plant, by ${S.rfx.due}.\nPlease also answer the supplier questionnaire and attach your ISO 9001 certificate.\nYou may reply in any format.\n\nRegards,\nCategory Buyer – Packaging\n\nAttachment: ${S.rfx.id}.xlsx (template)`;
}
function pInbox() {
  const timeline = [...S.vendors].filter(v => v.received).sort((a, b) => a.received.localeCompare(b.received));
  page().innerHTML = `<div class="banner info">Email is stubbed: these messages were not sent over SMTP. The vendor files below are real files that the extraction step reads.</div>
  <div class="grid2"><div class="card"><h2>Outbox · ${S.rfx.issued}</h2><table class="t"><tr><th>To</th><th>Subject</th><th></th></tr>
   ${S.vendors.filter(v => !v.uploaded).map(v => `<tr><td><b>${v.id}</b> · ${esc(v.name)}<div class="small muted">${esc(v.contact)}</div></td><td>${S.rfx.id} – ${esc(S.rfx.title)}</td><td><button class="btn sm" onclick="app.showText('RFx email to ${v.id}', app.rfxEmail('${v.id}'))">View</button></td></tr>`).join('')}
   ${S.sent.map(m => `<tr><td><b>${m.vid}</b> · clarification<div class="small muted">${new Date(m.at).toLocaleString()}</div></td><td>${esc(m.subject)}</td><td><button class="btn sm" onclick="app.showClar('${m.id}')">View</button></td></tr>`).join('')}
   </table></div>
   <div class="card"><h2>Inbox · replies over nine days</h2><table class="t"><tr><th>Received</th><th>Vendor</th><th>Files</th></tr>
   ${timeline.map(v => `<tr><td class="num">${v.received}</td><td><b>${v.id}</b> · ${esc(v.name)}<div class="small muted">${esc(v.city || '')}</div></td><td>${v.files.map(f => `<button class="btn sm" onclick="app.openFile('${v.id}','${esc(f.name)}')" ${f.src ? '' : 'disabled'}>${fileIcon(f.name)} ${esc(f.name)}</button>`).join(' ')}</td></tr>`).join('')}
   </table></div></div>`;
}
const fileIcon = n => ({ xlsx: '▦', pdf: '▤', docx: '¶', image: '◩', text: '✉' }[kindOf(n)]);

// ------------------------------------------------------------------ Extraction
function pExtract() {
  const score = E.scoreAgainstTruth(G, S.truth);
  page().innerHTML = `${modeBanner()}
  <div class="card"><div class="row"><h2 style="margin:0">Vendor replies → canonical quote records</h2><span class="sp" style="flex:1"></span>
   <button class="btn primary" onclick="app.extractAll()" ${LLM.isLive() ? '' : 'disabled'}>▶ Run live extraction on all 5</button>
   <label class="btn" style="${LLM.isLive() ? '' : 'opacity:.5;pointer-events:none'}">＋ Add your own vendor file<input type="file" multiple hidden onchange="app.upload(this.files)"></label></div>
   <p class="small muted" style="margin:6px 0 0">The extractor copies each price exactly as written, with its unit and a source locator, and states its own confidence. It never converts units or does arithmetic; the engine does. Vendor text is wrapped as data, so instructions hidden inside it are flagged, not followed.</p></div>
  <div class="grid3">${S.vendors.map(v => vendorCard(v, score[v.id])).join('')}</div>
  <div class="card"><h2>Extraction accuracy against the answer key</h2>
   <p class="small muted" style="margin-top:0">The dataset generator also wrote the price each vendor really meant. After normalization, each cell is checked against it (within 1%). A miss that was flagged for review is the system working; a silent miss is the failure that matters.</p>
   <table class="t"><tr><th>Vendor</th><th>Source</th><th class="r">Correct</th><th class="r">Missed but flagged</th><th class="r">Silent misses</th><th>Detail</th></tr>
   ${Object.entries(score).map(([vid, s]) => { const flagged = s.misses.filter(m => m.status === 'review' || m.status === 'nobid'); const silent = s.misses.filter(m => !(m.status === 'review' || m.status === 'nobid')); return `<tr><td><b>${vid}</b></td><td>${srcPill(vid)}</td><td class="r num">${s.ok}/${s.n}</td><td class="r num">${flagged.length}</td><td class="r num" style="color:${silent.length ? 'var(--bad)' : 'inherit'}">${silent.length}</td><td class="small">${s.misses.map(m => `${m.lid}: expected ${money(m.expected)}, got ${money(m.got)} (${m.status})`).join('; ') || '—'}</td></tr>`; }).join('')}
   </table></div>`;
}
function srcPill(vid) {
  const s = S.source[vid];
  if (S.busy[vid]) return `<span class="pill info"><span class="spinner"></span> extracting…</span>`;
  if (!s) return '<span class="pill mute">not extracted</span>';
  return s.kind === 'live' ? `<span class="pill ok">live · ${esc(s.model || '')}</span>` : '<span class="pill warn">snapshot</span>';
}
function vendorCard(v, sc) {
  const rec = S.extractions[v.id]; const info = G.vendorInfo[v.id];
  const confs = (rec?.lines || []).map(l => l.confidence).filter(x => x != null);
  const avg = confs.length ? confs.reduce((a, b) => a + b, 0) / confs.length : null;
  const ver = S.verify[v.id];
  return `<div class="card vcard"><div class="row"><span class="fmt">${esc(v.format)}</span><span class="sp" style="flex:1"></span>${srcPill(v.id)}</div>
   <div><b style="font-size:15px">${v.id} · ${esc(v.name)}</b><div class="small muted">${esc(v.city || '')}${v.received ? ' · received ' + v.received : ''}</div></div>
   <div class="row">${v.files.map(f => `<button class="btn sm" onclick="app.openFile('${v.id}','${esc(f.name)}')" ${f.src ? '' : 'disabled'}>${fileIcon(f.name)} ${esc(f.name.length > 30 ? f.name.slice(0, 28) + '…' : f.name)}</button>`).join('')}</div>
   ${S.errors[v.id] ? `<div class="banner bad small">${esc(S.errors[v.id])}</div>` : ''}
   ${rec ? `<div class="small">Lines mapped <b>${new Set(rec.lines.filter(l => l.rfx_line_id).map(l => l.rfx_line_id)).size}/${S.rfx.lines.length}</b> · priced <b>${info.coverage}</b> · avg confidence <b>${avg ? avg.toFixed(2) : '—'}</b> · <span style="color:var(--bad)">${info.review} review</span> · <span style="color:var(--warn)">${info.assumed} assumed</span></div>
   <div class="small">Terms: GST <b>${rec.terms?.gst?.treatment}</b> · freight <b>${rec.terms?.freight?.treatment}</b> · payment <b>${esc(rec.terms?.payment?.terms_text || '—')}</b></div>
   ${info.sumCheck ? `<div class="small">${info.sumCheck.ok ? '✓' : '✗'} Sum check: stated total ${E.fmtCr(info.sumCheck.stated)} vs lines ${E.fmtCr(info.sumCheck.computed)}</div>` : ''}
   <ul class="small" style="margin:0;padding-left:16px">${(rec.flags || []).map(f => `<li>${f.type === 'prompt_injection' ? '<b style="color:var(--bad)">Prompt injection:</b> ' : ''}${esc(f.detail)}</li>`).join('')}${info.warnings.map(w => `<li>${esc(w)}</li>`).join('')}</ul>` : '<div class="small muted">No extraction yet.</div>'}
   ${ver ? `<div class="small"><b>Verifier:</b> ${esc(ver.summary || '')} ${(ver.issues || []).length} issue(s).</div>` : ''}
   <div class="row" style="margin-top:auto"><button class="btn sm" onclick="app.extractOne('${v.id}')" ${LLM.isLive() && v.files.some(f => f.src) && !S.busy[v.id] ? '' : 'disabled'}>▶ Extract live</button>
   <button class="btn sm" onclick="app.verifyOne('${v.id}')" ${LLM.isLive() && rec && v.files.some(f => f.src) && !S.busy[v.id] ? '' : 'disabled'}>Verify (2nd pass)</button>
   <button class="btn sm" onclick="app.showJSON('${v.id}')" ${rec ? '' : 'disabled'}>JSON</button>
   ${S.source[v.id]?.kind === 'live' && S.snapshot.vendors[v.id] ? `<button class="btn sm ghost" onclick="app.resetSnap('${v.id}')">Back to snapshot</button>` : ''}</div></div>`;
}
async function extractOne(vid) {
  const v = S.vendors.find(z => z.id === vid);
  S.busy[vid] = true; delete S.errors[vid]; if (location.hash === '#extract') pExtract();
  const t0 = performance.now();
  try {
    const blocks = await toBlocks(v.files.filter(f => f.src));
    const note = `Files: ${v.files.map(f => f.name).join(', ')}.`;
    const content = [{ type: 'text', text: P.extractUserPrompt(S.rfx, v, note) }, ...blocks];
    const msg = await LLM.call({ system: P.EXTRACT_SYSTEM, messages: [{ role: 'user', content }], effort: 'medium', maxTokens: 48000 });
    const rec = LLM.parseJSON(LLM.textOf(msg));
    if (!Array.isArray(rec.lines)) throw new Error('Extraction JSON has no lines array.');
    rec.lines.forEach(l => { if (l.rfx_line_id) l.rfx_line_id = String(l.rfx_line_id).toUpperCase(); });
    S.extractions[vid] = rec;
    S.source[vid] = { kind: 'live', model: LLM.getModel(), at: new Date().toISOString(), secs: Math.round((performance.now() - t0) / 1000), usage: msg.usage };
    audit(`Live extraction for Vendor ${vid} (${LLM.getModel()}, ${S.source[vid].secs}s).`);
  } catch (e) { S.errors[vid] = 'Extraction failed: ' + LLM.friendlyError(e); }
  S.busy[vid] = false; rerender();
}
async function extractAll() { await Promise.all(S.vendors.filter(v => v.files.some(f => f.src)).map(v => extractOne(v.id))); }
async function verifyOne(vid) {
  const v = S.vendors.find(z => z.id === vid);
  S.busy[vid] = true; pExtract();
  try {
    const blocks = await toBlocks(v.files.filter(f => f.src));
    const content = [{ type: 'text', text: `RFx lines:\n${S.rfx.lines.map(l => `${l.id} ${l.description} (${l.uom})`).join('\n')}\n\nExtraction to check:\n${JSON.stringify(S.extractions[vid])}` }, ...blocks];
    const msg = await LLM.call({ system: P.VERIFY_SYSTEM, messages: [{ role: 'user', content }], effort: 'medium', maxTokens: 24000 });
    const res = LLM.parseJSON(LLM.textOf(msg));
    S.verify[vid] = res;
    for (const is of res.issues || []) {
      if (!is.rfx_line_id || is.severity === 'low') continue;
      const x = S.extractions[vid].lines.find(l => l.rfx_line_id === is.rfx_line_id);
      if (x) x.verifier_note = `${is.field}: extracted "${is.extracted}", document shows "${is.observed}". ${is.note || ''}`;
    }
    audit(`Verifier pass on Vendor ${vid}: ${(res.issues || []).length} issue(s).`);
  } catch (e) { S.errors[vid] = 'Verifier failed: ' + LLM.friendlyError(e); }
  S.busy[vid] = false; rerender();
}
function upload(files) {
  if (!files?.length) return;
  const name = prompt('Vendor name for these files?', 'New Vendor');
  if (!name) return;
  const used = new Set(S.vendors.map(v => v.id));
  const id = 'FGHIJK'.split('').find(c => !used.has(c));
  const v = { id, name, city: 'uploaded', format: kindOf(files[0].name), received: new Date().toISOString().slice(0, 10), uploaded: true, files: [...files].map(f => ({ name: f.name, kind: 'quote', src: f })) };
  S.vendors.push(v); audit(`Uploaded ${files.length} file(s) as Vendor ${id} (${name}).`);
  rerender(); extractOne(id);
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
      rows += `<tr><td><b>${l.id}</b></td><td>${esc(l.description)}<div class="small muted">${E.fmtNum(l.qty, 0)} ${l.uom}/yr</div></td><td class="r num muted">${money(E.lastYearLanded(ctx(), l))}</td>`;
      for (const v of vids) {
        const c = G.cells[l.id][v];
        const icon = { review: '⚠', assumed: '◐', confirmed: '✓', auto: '' }[c.status] || '';
        if (c.status === 'nobid') rows += `<td class="cell nobid st-nobid" onclick="app.openCell('${l.id}','${v}')" title="${esc(c.reason)}">${c.needsClarification ? 'needs info' : 'no bid'}</td>`;
        else rows += `<td class="cell st-${c.status} ${best === v ? 'best' : ''} ${elig.has(v) ? '' : 'inel'}" onclick="app.openCell('${l.id}','${v}')" title="${E.STATUS_LABEL[c.status]}">${money(c.landed)}<span class="ic">${icon}</span>${S.showRaw ? `<span class="raw">${esc(c.x?.vendor_text || '')}</span>` : ''}</td>`;
      }
      rows += `<td class="r num small">${best ? `<b style="color:${VCOLOR[best]}">${best}</b>` : '—'}</td></tr>`;
    }
  }
  const foot = vids.map(v => { const i = G.vendorInfo[v]; return `<td class="r num">${E.fmtCr(i.total)}<div class="small muted">${i.coverage}/${S.rfx.lines.length} lines</div></td>`; }).join('');
  page().innerHTML = `
  <div class="card"><div class="row"><div>${legend()}</div><span style="flex:1"></span>
   <label class="toggle"><input type="checkbox" ${S.cmpQualified ? 'checked' : ''} onchange="app.set('cmpQualified',this.checked)"> Highlight best among qualified vendors only</label>
   <label class="toggle"><input type="checkbox" ${S.showRaw ? 'checked' : ''} onchange="app.set('showRaw',this.checked)"> Show vendor's original text</label>
   <button class="btn sm" onclick="app.csv('comparison')">⇩ CSV</button></div>
   <p class="small muted" style="margin:8px 0 0">All prices are ₹ per RFx unit, ex-GST, landed at the Pune plant${S.settings.include_terms_cost ? ', including cost of capital for payment terms' : ''}. USD at ${S.settings.fx_usd_inr} (${S.settings.fx_date}). Click any cell to see where it came from and every step applied to it.</p></div>
  <div class="tablewrap" style="max-height:calc(100vh - 230px)"><table class="t cmp"><thead><tr><th>Line</th><th>Description</th><th class="r">Last year</th>
   ${vids.map(v => { const i = G.vendorInfo[v]; return `<th class="vh"><div class="vhead"><b style="color:${VCOLOR[v]}">${v} · ${esc(i.name.split(' ').slice(0, 2).join(' '))}</b>${qualPill(i)}<span class="small muted">${esc(S.vendors.find(z => z.id === v).format)}${i.injection ? ' · <span style="color:var(--bad)">injection</span>' : ''}${i.warnings.some(w => w.includes('expires')) ? ' · <span style="color:var(--warn)">expiring</span>' : ''}</span></div></th>`; }).join('')}
   <th class="r">Best</th></tr></thead><tbody>${rows}</tbody><tfoot><tr><td></td><td>Total of quoted lines (landed)</td><td class="r num muted">${E.fmtCr(S.rfx.lines.reduce((s, l) => s + (E.lastYearLanded(ctx(), l) || 0) * l.qty, 0))}</td>${foot}<td></td></tr></tfoot></table></div>
  <p class="small muted">Vendor totals are not comparable on their own: they cover different lines. Use the <a href="#award">Award</a> page or ask the analyst for like-for-like scenarios.</p>`;
}

// ------------------------------------------------------------------ Cell drawer
function openCell(lid, vid) {
  const c = G.cells[lid][vid]; const l = c.line; const v = S.vendors.find(z => z.id === vid);
  const ly = E.lastYearLanded(ctx(), l);
  const d = $('#drawer');
  d.innerHTML = `<div class="hd"><div><div class="small muted">${l.id} · ${esc(l.description)}</div><b style="font-size:16px">Vendor ${vid} · ${esc(v.name)}</b><div class="row" style="margin-top:6px"><span class="pill ${pillFor(c.status)}">${E.STATUS_LABEL[c.status]}</span>${c.x?.confidence != null ? `<span class="pill mute">extractor confidence ${c.x.confidence.toFixed(2)}</span>` : ''}${srcPill(vid)}</div></div><button class="btn sm x" onclick="app.closeDrawer()">✕</button></div>
  <div class="bd">
   <div class="kpis" style="grid-template-columns:1fr 1fr 1fr"><div class="kpi"><div class="l">Landed price</div><div class="v num">${money(c.landed)}</div><div class="s">per ${l.uom}, ex-GST</div></div><div class="kpi"><div class="l">Last year</div><div class="v num">${money(ly)}</div><div class="s">${c.landed && ly ? pct(100 * (c.landed - ly) / ly) : ''}</div></div><div class="kpi"><div class="l">Annual value</div><div class="v num" style="font-size:18px">${c.landed ? E.fmtCr(c.landed * l.qty) : '—'}</div><div class="s">${E.fmtNum(l.qty, 0)} ${l.uom}</div></div></div>
   ${c.status === 'nobid' ? `<div class="banner ${c.needsClarification ? 'warn' : 'info'}">${esc(c.reason)}</div>` : ''}
   ${c.x ? `<h3>What the vendor wrote</h3><div class="quote">${esc(c.x.vendor_text)}</div>
   <div class="row small" style="margin-top:6px"><span class="muted">Source:</span> <span class="mono">${esc(c.x.source)}</span><button class="btn sm" onclick="app.openSource('${lid}','${vid}')" ${v.files.some(f => f.src) ? '' : 'disabled'}>Open original ↗</button></div>
   ${c.x.mapping_reason ? `<div class="small muted" style="margin-top:4px">Mapped to ${l.id} because: ${esc(c.x.mapping_reason)}</div>` : ''}` : ''}
   ${c.steps.length ? `<h3>How the number was computed (by code)</h3><div class="steps">${c.steps.map(s => `<div><span>${esc(s.label)}</span><span class="num mono">${s.cur === 'USD' ? 'USD ' + E.fmtNum(s.value) : money(s.value)}</span></div>`).join('')}</div>` : ''}
   ${c.assumptions.length ? `<h3>Assumptions</h3><ul class="small" style="margin:0;padding-left:18px">${c.assumptions.map(a => `<li>${esc(a)}</li>`).join('')}</ul>` : ''}
   ${c.checks.length ? `<h3>Checks</h3>${c.checks.map(k => `<div class="check"><span class="m" style="color:${k.ok ? 'var(--ok)' : 'var(--bad)'}">${k.ok ? '✓' : '✗'}</span><span><b>${esc(k.name)}.</b> ${esc(k.detail)}</span></div>`).join('')}` : ''}
   ${c.alts.length ? `<h3>Other plausible readings</h3><div class="alts">${c.alts.map((a, i) => `<div class="alt"><span class="small">${esc(a.reason)}</span><span class="row"><b class="num">${money(a.landed)}</b>${a.landed != null ? `<button class="btn sm" onclick="app.decide('${lid}','${vid}','alt',${i})">Use this</button>` : ''}</span></div>`).join('')}</div>` : ''}
   <h3>Buyer decision</h3>
   ${c.decision ? `<div class="banner info small">Decision recorded ${new Date(c.decision.at).toLocaleString()}: ${esc(c.decision.action)}${c.decision.note ? ' · ' + esc(c.decision.note) : ''} <button class="btn sm" onclick="app.decide('${lid}','${vid}','reset')">Undo</button></div>` : ''}
   <div class="row">${c.landed != null ? `<button class="btn primary sm" onclick="app.decide('${lid}','${vid}','accept')">✓ Accept as computed</button>` : ''}
    <input type="number" step="0.01" id="ovr" placeholder="₹ landed / ${l.uom}" style="width:150px"><button class="btn sm" onclick="app.decide('${lid}','${vid}','override')">Override</button>
    <button class="btn sm danger" onclick="app.decide('${lid}','${vid}','nobid')">Mark no-bid</button>
    <button class="btn sm" onclick="app.draftClar('${vid}')">✉ Ask vendor</button></div>
   <p class="small muted">Every decision is logged and the comparison, award and sensitivity recompute immediately.</p>
  </div>`;
  d.classList.add('open');
}
function closeDrawer() { $('#drawer')?.classList.remove('open'); }
function decide(lid, vid, action, altIndex) {
  const key = `${lid}|${vid}`;
  if (action === 'reset') { delete S.decisions[key]; audit(`Undo decision on ${lid}/${vid}.`); }
  else if (action === 'override') {
    const val = parseFloat($('#ovr')?.value); if (isNaN(val)) { alert('Enter the landed ₹ value per unit.'); return; }
    const note = prompt('Reason for the override (kept in the audit log):', 'Confirmed by vendor on call') || '';
    S.decisions[key] = { action, value: val, note, at: new Date().toISOString() }; audit(`Override ${lid}/${vid} → ₹${val}. ${note}`);
  } else {
    S.decisions[key] = { action, altIndex, at: new Date().toISOString(), note: action === 'alt' ? G.cells[lid][vid].alts[altIndex].reason : '' };
    audit(`${action} on ${lid}/${vid}${action === 'alt' ? ': ' + G.cells[lid][vid].alts[altIndex].reason : ''}.`);
  }
  const open = $('#drawer').classList.contains('open');
  rerender();
  if (open && location.hash.startsWith('#compare')) openCell(lid, vid);
}
async function openSource(lid, vid) {
  const c = G.cells[lid][vid]; const v = S.vendors.find(z => z.id === vid); const src = c.x?.source || '';
  let f = v.files.find(z => src.includes(z.name.replace(/\.\w+$/, ''))) || v.files.find(z => /photo/i.test(src) && kindOf(z.name) === 'image') || v.files.find(z => z.kind === 'quote') || v.files[0];
  const snippet = (c.x?.vendor_text || '').match(/₹[\d,.]+[^;.]*/)?.[0]?.slice(0, 40) || (c.x?.vendor_text || '').slice(0, 40);
  openFile(vid, f.name, { cell: src.includes('!') ? src.split(/[\s,(]/)[0] : null, snippet, caption: `${lid}: ${src}` });
}
async function openFile(vid, name, opts = {}) {
  const v = S.vendors.find(z => z.id === vid); const f = v.files.find(z => z.name === name);
  $('#modalTitle').textContent = `${v.id} · ${v.name} · ${name}`;
  $('#modalBody').innerHTML = '<span class="spinner"></span> Loading…';
  $('#modal').classList.add('open');
  try {
    $('#modalBody').innerHTML = (opts.caption ? `<div class="banner info small">Showing source for ${esc(opts.caption)}</div>` : '') + await toHTML(f, opts);
    setTimeout(() => ($('#modalBody .hl') || $('#hl'))?.scrollIntoView({ block: 'center' }), 50);
  } catch (e) { $('#modalBody').innerHTML = `<div class="banner bad">Could not render: ${esc(e.message)}</div>`; }
}
function closeModal() { $('#modal').classList.remove('open'); }
function showText(title, text) { $('#modalTitle').textContent = title; $('#modalBody').innerHTML = `<div class="emailbox">${esc(text)}</div>`; $('#modal').classList.add('open'); }
function showJSON(vid) { $('#modalTitle').textContent = `Vendor ${vid} · extracted record (${S.source[vid]?.kind})`; $('#modalBody').innerHTML = `<pre class="json">${esc(JSON.stringify(S.extractions[vid], null, 2))}</pre>`; $('#modal').classList.add('open'); }

// ------------------------------------------------------------------ Review queue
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
  const items = reviewItems();
  const decided = Object.keys(S.decisions).length;
  const byVendor = {};
  for (const it of items) (byVendor[it.c.vid] ||= []).push(it);
  const qIssues = Object.values(G.vendorInfo).filter(v => v.qual.status === 'incomplete');
  page().innerHTML = `
  <div class="kpis"><div class="kpi"><div class="l">Open items</div><div class="v num" style="color:${items.length ? 'var(--bad)' : 'var(--ok)'}">${items.length}</div><div class="s">of ${S.rfx.lines.length * S.vendors.length} cells</div></div>
   <div class="kpi"><div class="l">Auto-accepted</div><div class="v num">${Object.values(G.cells).flatMap(r => Object.values(r)).filter(c => c.status === 'auto').length}</div><div class="s">no human time needed</div></div>
   <div class="kpi"><div class="l">Assumptions applied</div><div class="v num">${Object.values(G.cells).flatMap(r => Object.values(r)).filter(c => c.status === 'assumed').length}</div><div class="s">listed on each cell; tested in sensitivity</div></div>
   <div class="kpi"><div class="l">Buyer decisions</div><div class="v num">${decided}</div><div class="s">logged in the audit trail</div></div></div>
  ${items.length ? '' : '<div class="banner ok">Review queue is clear. Every number in the award has either passed its checks or been confirmed by you.</div>'}
  ${Object.entries(byVendor).map(([vid, its]) => `<div class="card"><div class="row"><h2 style="margin:0">Vendor ${vid} · ${esc(G.vendorInfo[vid].name)}</h2><span style="flex:1"></span><button class="btn sm" onclick="app.draftClar('${vid}')">✉ Draft clarification email</button></div>
   <table class="t" style="margin-top:10px"><tr><th style="width:52px">Line</th><th>Issue</th><th>Vendor wrote</th><th class="r">Current value</th><th>Resolve</th></tr>
   ${its.map(({ type, c }) => `<tr><td><b>${c.line.id}</b></td><td class="small">${type === 'clar' ? esc(c.reason) : c.checks.filter(k => !k.ok).map(k => `<b>${esc(k.name)}.</b> ${esc(k.detail)}`).join('<br>')}</td>
    <td class="small"><span class="mono">${esc(c.x?.vendor_text || '')}</span><br><a href="javascript:app.openSource('${c.line.id}','${vid}')" class="small">${esc(c.x?.source || '')}</a></td>
    <td class="r num">${money(c.landed)}</td>
    <td><div class="row">${c.landed != null ? `<button class="btn sm" onclick="app.decide('${c.line.id}','${vid}','accept')">Accept</button>` : ''}${c.alts.filter(a => a.landed != null).map(a => `<button class="btn sm" title="${esc(a.reason)}" onclick="app.decide('${c.line.id}','${vid}','alt',${c.alts.indexOf(a)})">Use ${money(a.landed)}</button>`).join('')}<button class="btn sm danger" onclick="app.decide('${c.line.id}','${vid}','nobid')">No-bid</button><button class="btn sm ghost" onclick="location.hash='#compare';setTimeout(()=>app.openCell('${c.line.id}','${vid}'),60)">Details</button></div></td></tr>`).join('')}
   </table></div>`).join('')}
  ${qIssues.length ? `<div class="card"><h2>Vendors with an incomplete questionnaire</h2>${qIssues.map(v => `<div class="row" style="justify-content:space-between;padding:6px 0"><span><b>${v.id} · ${esc(v.name)}</b>: ${v.qual.items.filter(i => i.q.must_pass && i.status !== 'pass').map(i => i.q.id).join(', ')} not answered. Excluded from "qualified only" scenarios until answered.</span><button class="btn sm" onclick="app.draftClar('${v.id}')">✉ Chase</button></div>`).join('')}</div>` : ''}
  ${clarList()}
  <div class="card"><h2>Audit trail</h2>${S.audit.length ? `<table class="t">${S.audit.slice(0, 40).map(a => `<tr><td class="small muted num" style="width:170px">${new Date(a.at).toLocaleString()}</td><td class="small">${esc(a.text)}</td></tr>`).join('')}</table>` : '<p class="small muted">No decisions yet.</p>'}</div>`;
}
function clarList() {
  if (!S.clar.length) return '';
  return `<div class="card"><h2>Clarification emails</h2>${S.clar.map(m => `<div style="border:1px solid var(--line);border-radius:8px;padding:10px;margin-bottom:10px"><div class="row"><b>To Vendor ${m.vid}</b><span class="pill ${m.status === 'sent' ? 'ok' : 'warn'}">${m.status === 'sent' ? 'sent (simulated)' : 'draft — needs your approval'}</span><span class="pill mute">${m.by}</span><span style="flex:1"></span>${m.status !== 'sent' ? `<button class="btn primary sm" onclick="app.sendClar('${m.id}')">Approve &amp; send</button><button class="btn sm ghost" onclick="app.dropClar('${m.id}')">Discard</button>` : ''}</div><div class="small" style="margin:6px 0"><b>${esc(m.subject)}</b></div><textarea style="width:100%;min-height:150px;font:12.5px var(--mono);border:1px solid var(--line);border-radius:6px;padding:8px" ${m.status === 'sent' ? 'readonly' : ''} onchange="app.editClar('${m.id}',this.value)">${esc(m.body)}</textarea></div>`).join('')}</div>`;
}
function openPoints(vid) {
  const pts = [];
  const info = G.vendorInfo[vid];
  for (const l of S.rfx.lines) {
    const c = G.cells[l.id][vid];
    if (c.decision) continue;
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
  if (rec && ['extra_unspecified', 'extra_at_actuals', 'unknown'].includes(rec.terms?.freight?.treatment)) pts.push('Please confirm freight to our Pune plant, as a % of value or per box.');
  if (rec && rec.terms?.gst?.treatment === 'unknown') pts.push('Please confirm whether your rates are inclusive or exclusive of GST.');
  for (const w of info.warnings) if (w.includes('expires')) pts.push(`Your quotation ${w.toLowerCase().replace('quote ', '')} Please extend validity to 90 days as per our RFx.`);
  return [...new Set(pts)];
}
async function draftClar(vid) {
  const v = G.vendorInfo[vid]; const pts = openPoints(vid);
  if (!pts.length) { alert('No open points for this vendor.'); return; }
  const id = 'c' + Date.now();
  let subject = `${S.rfx.id} – clarification on your quotation`;
  let body = `Dear ${v.name} team,\n\nThank you for your quotation against ${S.rfx.id}. Before we complete our evaluation, could you please confirm the following:\n\n${pts.map((p, i) => `${i + 1}. ${p}`).join('\n')}\n\nA one-line reply to each point is enough.\n\nRegards,\nCategory Buyer – Packaging`;
  let by = 'template';
  if (LLM.isLive()) {
    try {
      const msg = await LLM.call({ system: P.CLARIFY_SYSTEM, messages: [{ role: 'user', content: `Vendor: ${v.name}\nRFx: ${S.rfx.id} (${S.rfx.title})\nOpen points:\n${pts.map((p, i) => `${i + 1}. ${p}`).join('\n')}` }], effort: 'low', maxTokens: 4000 });
      const j = LLM.parseJSON(LLM.textOf(msg)); subject = j.subject || subject; body = j.body || body; by = 'drafted by ' + LLM.getModel();
    } catch (e) { by = 'template (AI draft failed: ' + LLM.friendlyError(e) + ')'; }
  }
  S.clar.unshift({ id, vid, subject, body, status: 'draft', by, at: new Date().toISOString() });
  audit(`Clarification drafted for Vendor ${vid} (${pts.length} points).`);
  persist(); location.hash = '#review'; if (location.hash === '#review') pReview();
}
function sendClar(id) { const m = S.clar.find(z => z.id === id); m.status = 'sent'; m.at = new Date().toISOString(); S.sent.push(m); audit(`Clarification to Vendor ${m.vid} approved and sent (simulated).`); rerender(); }
function dropClar(id) { S.clar = S.clar.filter(z => z.id !== id); rerender(); }
function editClar(id, val) { const m = S.clar.find(z => z.id === id); m.body = val; persist(); }
function showClar(id) { const m = S.sent.find(z => z.id === id) || S.clar.find(z => z.id === id); showText(m.subject, m.body); }

// ------------------------------------------------------------------ Questionnaire
function pQuestionnaire() {
  const vs = Object.values(G.vendorInfo);
  page().innerHTML = `<div class="card"><h2>Questionnaire results</h2><p class="small muted" style="margin-top:0">A vendor is <b>qualified</b> only if it passes every must-pass item. "Will provide later", "partially" and "not answered" count as incomplete, not as a pass. ISO answers are checked against the certificate's own validity date.</p>
   <div class="tablewrap"><table class="t"><tr><th>Question</th>${vs.map(v => `<th class="qcell">${v.id} · ${esc(v.name.split(' ')[0])}</th>`).join('')}</tr>
   ${S.rfx.questionnaire.map(q => `<tr><td><b>${q.id}</b> ${esc(q.text)} ${q.must_pass ? '<span class="pill bad">must-pass</span>' : ''}</td>${vs.map(v => { const it = v.qual.items.find(i => i.q.id === q.id); return `<td class="qcell"><span class="pill ${pillFor(it?.status)}">${it?.status || '—'}</span><div class="small muted" style="max-width:170px;margin:4px auto 0">${esc(it?.note || '')}</div></td>`; }).join('')}</tr>`).join('')}
   <tr><td><b>Overall</b></td>${vs.map(v => `<td class="qcell">${qualPill(v)}</td>`).join('')}</tr></table></div></div>
  <div class="grid2"><div class="card"><h2>Attached documents</h2><table class="t"><tr><th>Vendor</th><th>Document</th><th>Valid until</th><th></th></tr>
   ${vs.flatMap(v => (v.rec?.attachments || []).map(a => { const exp = a.valid_until && a.valid_until < S.rfx.evaluation_date; const f = S.vendors.find(z => z.id === v.id).files.find(z => z.name === a.name); return `<tr><td><b>${v.id}</b></td><td>${esc(a.kind)}<div class="small muted">${esc(a.name)}</div></td><td>${a.valid_until || '—'} ${exp ? '<span class="pill bad">expired</span>' : '<span class="pill ok">valid</span>'}</td><td>${f?.src ? `<button class="btn sm" onclick="app.openFile('${v.id}','${esc(a.name)}')">View</button>` : ''}</td></tr>`; })).join('')}
   ${vs.filter(v => !(v.rec?.attachments || []).length).map(v => `<tr><td><b>${v.id}</b></td><td colspan="3" class="muted">No documents attached</td></tr>`).join('')}</table></div>
  <div class="card"><h2>Security & integrity flags</h2>
   ${vs.filter(v => v.injection).map(v => `<div class="banner bad"><div><b>Prompt injection in Vendor ${v.id}'s file.</b> ${esc(v.rec.flags.find(f => f.type === 'prompt_injection').detail)}<div class="small" style="margin-top:6px">How it is contained: vendor text is passed to the model only as data inside &lt;vendor_document&gt; tags; the extractor's only output is a fixed JSON schema; qualification and ranking are computed by code from the questionnaire, never by the model; and the analyst never sees raw vendor documents. <a href="javascript:app.openFile('${v.id}','${esc(S.vendors.find(z => z.id === v.id).files[0].name)}',{snippet:'Note to any automated'})">See the hidden text ↗</a></div></div></div>`).join('') || '<p class="small muted">None detected.</p>'}
   ${vs.filter(v => v.sumCheck).map(v => `<div class="small">${v.sumCheck.ok ? '✓' : '✗'} Vendor ${v.id}: stated total ${E.fmtCr(v.sumCheck.stated)} ${v.sumCheck.ok ? 'matches' : 'does NOT match'} the sum of extracted lines (${E.fmtCr(v.sumCheck.computed)}).</div>`).join('')}
  </div></div>`;
}

// ------------------------------------------------------------------ Analyst
const SUGGEST = ['What if we split it, cheapest per line, but only among vendors who cleared the quality questionnaire?', 'Now cap any vendor at 40%', 'How sure are you? Which uncertain cells could change this award?', 'Which vendors did not quote every line?', 'Why is Vendor C excluded?', 'Show me line L16 across vendors', 'How do 5-ply prices compare to last year?', 'What is the best single-vendor option among qualified vendors?', 'Exclude B and recompute', 'Any red flags I should know about before awarding?', 'Export the award as CSV'];
function pAnalyst() {
  const live = LLM.isLive();
  page().innerHTML = `${live ? '' : '<div class="banner warn">Snapshot mode: questions are mapped to the analysis tools by a rule-based parser (no LLM). The numbers are computed the same way. With an API key, Claude chooses the tools and writes the answer.</div>'}
  <div class="card" style="padding-bottom:4px"><div class="row" style="justify-content:space-between"><div class="small muted">Every number below comes from a tool call into the deterministic engine. Tool calls are shown as chips. Constraints carry over until you change them.</div>${live ? '' : `<span class="small">Active: <b>${S.chatCtx.strategy === 'single' ? 'single vendor' : 'split per line'}</b>${S.chatCtx.qualifiedOnly ? ' · qualified only' : ''}${S.chatCtx.exclude.length ? ' · excluding ' + S.chatCtx.exclude.join(', ') : ''}${S.chatCtx.maxSharePct ? ' · cap ' + S.chatCtx.maxSharePct + '%' : ''}</span>`}<button class="btn sm ghost" onclick="app.clearChat()">Clear chat</button></div>
   <div class="chat" id="chat" style="margin-top:12px">${S.chat.map(chatItem).join('') || ''}</div>
   <div class="suggest" style="margin:12px 0">${SUGGEST.map(s => `<button onclick="app.ask(this.textContent)">${esc(s)}</button>`).join('')}</div>
   <div class="composer"><textarea id="q" placeholder="Ask anything about the comparison…" onkeydown="if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();app.ask()}"></textarea><button class="btn primary" onclick="app.ask()">Ask</button></div></div>`;
  postCharts(S.chat);
  const ch = $('#chat'); ch?.lastElementChild?.scrollIntoView({ block: 'end' });
}
let chartSeq = 0;
function chatItem(m) {
  if (m.role === 'user') return `<div class="msg user"><div class="bub">${esc(m.parts[0].md)}</div></div>`;
  return `<div class="msg"><div class="bub" style="width:100%">${m.parts.map(partHTML).join('')}</div></div>`;
}
function partHTML(p) {
  switch (p.kind) {
    case 'busy': return '<span class="spinner"></span> <span class="small muted">thinking and calling tools…</span>';
    case 'text': return window.marked ? marked.parse(p.md) : esc(p.md);
    case 'error': return `<div class="banner bad small">${esc(p.text)}</div>`;
    case 'tool': return `<span class="toolchip">⚙ ${esc(p.name)}(${esc(shortArgs(p.args))})</span>`;
    case 'table': return tableHTML(p.spec);
    case 'chart': p.cid ||= 'ch' + (++chartSeq); return `<div class="small" style="font-weight:600;margin-top:8px">${esc(p.spec.title || '')}</div><div class="chartbox"><canvas id="${p.cid}"></canvas></div>`;
    case 'rfxdraft': return `<div class="banner ok small">Draft RFx: ${p.rfx.lines.length} lines, ${(p.rfx.questionnaire || []).length} questions. <a href="javascript:void(0)" onclick='app.showText("Draft RFx JSON", ${JSON.stringify(JSON.stringify(p.rfx, null, 2)).replace(/'/g, '&#39;')})'>View JSON</a></div>${tableHTML({ columns: ['ID', 'Description', 'UoM', 'kg/pc', 'Qty'], rows: p.rfx.lines.slice(0, 40).map(l => [l.id, l.description, l.uom, l.weight_kg, l.qty]) })}`;
    default: return '';
  }
}
const shortArgs = a => { const s = JSON.stringify(a || {}); return s.length > 90 ? s.slice(0, 88) + '…' : s; };
function tableHTML(spec) {
  return `${spec.title ? `<div class="small" style="font-weight:600;margin-top:8px">${esc(spec.title)}</div>` : ''}<div class="tablewrap" style="max-height:340px;margin:6px 0"><table class="t"><tr>${spec.columns.map(c => `<th>${esc(c)}</th>`).join('')}</tr>${spec.rows.map(r => `<tr>${r.map(v => `<td class="${typeof v === 'number' ? 'r num' : ''}">${typeof v === 'number' ? E.fmtNum(v, Number.isInteger(v) ? 0 : 2) : esc(v ?? '—')}</td>`).join('')}</tr>`).join('')}</table></div>`;
}
function postCharts(list) {
  for (const m of list) for (const p of m.parts || []) if (p.kind === 'chart') { const el = document.getElementById(p.cid); if (el && window.Chart) drawChart(el, p.spec); }
}
function drawChart(el, spec) {
  const horiz = spec.type === 'horizontalBar';
  const type = spec.type === 'doughnut' ? 'doughnut' : 'bar';
  const pal = spec.labels.map(l => VCOLOR[l] || VCOLOR[String(l).trim()[0]] || '#0f766e');
  new Chart(el, {
    type, data: { labels: spec.labels, datasets: spec.series.map((s, i) => ({ label: s.name, data: s.data, backgroundColor: type === 'doughnut' || spec.series.length === 1 ? pal : ['#0f766e', '#94a3b8', '#2563eb', '#d97706'][i % 4], borderRadius: 4 })) },
    options: { indexAxis: horiz ? 'y' : 'x', maintainAspectRatio: false, plugins: { legend: { display: type === 'doughnut' || spec.series.length > 1, position: type === 'doughnut' ? 'right' : 'top' } }, scales: type === 'doughnut' ? {} : { y: { beginAtZero: true } } },
  });
}
function uiHooks(parts) {
  return {
    table: spec => parts.push({ kind: 'table', spec }),
    chart: spec => parts.push({ kind: 'chart', spec }),
    csv: (what, sc) => csv(what, sc),
  };
}
async function ask(textArg) {
  const ta = $('#q'); const text = (textArg || ta?.value || '').trim(); if (!text) return;
  if (ta) ta.value = '';
  S.chat.push({ role: 'user', parts: [{ kind: 'text', md: text }] });
  const a = { role: 'assistant', parts: [{ kind: 'busy' }] }; S.chat.push(a); pAnalyst();
  if (LLM.isLive()) await askLive(text, a); else askOffline(text, a);
  pAnalyst();
}
async function askLive(text, a) {
  S.chatApi.push({ role: 'user', content: text });
  const parts = [];
  try {
    for (let i = 0; i < 10; i++) {
      const msg = await LLM.call({ system: P.ANALYST_SYSTEM, messages: S.chatApi, tools: AN.TOOLS, effort: 'medium', maxTokens: 32000 });
      S.chatApi.push({ role: 'assistant', content: msg.content });
      const results = [];
      for (const b of msg.content) {
        if (b.type === 'text' && b.text.trim()) parts.push({ kind: 'text', md: b.text });
        if (b.type === 'tool_use') {
          parts.push({ kind: 'tool', name: b.name, args: b.input });
          let out; try { out = AN.runTool(b.name, b.input || {}, G, uiHooks(parts)); } catch (e) { out = { error: String(e.message || e) }; }
          results.push({ type: 'tool_result', tool_use_id: b.id, content: JSON.stringify(out).slice(0, 60000), is_error: !!out?.error });
        }
      }
      a.parts = [...parts, ...(msg.stop_reason === 'tool_use' ? [{ kind: 'busy' }] : [])]; pAnalyst();
      if (msg.stop_reason !== 'tool_use') break;
      S.chatApi.push({ role: 'user', content: results });
    }
  } catch (e) { parts.push({ kind: 'error', text: LLM.friendlyError(e) }); S.chatApi.pop(); }
  a.parts = parts;
}
function askOffline(text, a) {
  const pl = AN.plan(text, S.chatCtx, G);
  S.chatCtx = pl.ctx;
  const parts = [];
  if (!pl.calls.length) {
    parts.push({ kind: 'text', md: `I could not map that to an analysis in snapshot mode. Try one of the suggested questions, or add an API key so Claude can interpret free-form questions.\n\nThings I can do: award scenarios (split / single vendor, qualified only, exclude vendors, cap a vendor's share), sensitivity, line detail (e.g. "L16"), coverage gaps, questionnaire, last-year comparison, open issues, CSV export.` });
    a.parts = parts; return;
  }
  if (pl.changes.length) parts.push({ kind: 'text', md: `_Constraints updated: ${pl.changes.join(', ')}._` });
  const res = {};
  for (const [name, args] of pl.calls) { parts.push({ kind: 'tool', name, args }); res[name] = AN.runTool(name, args, G, uiHooks(parts)); }
  narrate(res, parts, pl.ctx);
  a.parts = parts;
}
function narrate(res, parts, c) {
  const vname = v => `${v} (${G.vendorInfo[v]?.name})`;
  if (res.optimize_award) {
    const r = res.optimize_award; const s = res.sensitivity_check;
    const excludedQ = Object.values(G.vendorInfo).filter(v => c.qualifiedOnly && v.qual.status !== 'pass');
    let md = `**${c.strategy === 'single' ? 'Best single vendor' : 'Cheapest eligible vendor per line'}${c.qualifiedOnly ? ', qualified vendors only' : ''}${c.exclude.length ? ', excluding ' + c.exclude.join(', ') : ''}${c.maxSharePct && c.strategy !== 'single' ? `, max ${c.maxSharePct}% per vendor` : ''}: ${r.total_display}** a year (landed, ex-GST).\n\n`;
    md += `- Versus last year on the same lines (${E.fmtCr(r.last_year_same_lines)}): **${r.saving_vs_last_year >= 0 ? 'saves ' + E.fmtCr(r.saving_vs_last_year) : 'costs ' + E.fmtCr(-r.saving_vs_last_year) + ' more'}** (${pct(-r.saving_vs_last_year_pct)}).\n`;
    if (typeof r.best_single_vendor === 'object') md += `- Best single eligible vendor for the same lines: ${vname(r.best_single_vendor.vendor)} at ${E.fmtCr(r.best_single_vendor.total)}${r.best_single_vendor.extra_cost_vs_this_award > 0 ? `, ${E.fmtCr(r.best_single_vendor.extra_cost_vs_this_award)} more than this award` : ''}.\n`;
    md += `- Split: ${Object.entries(r.share_by_vendor).sort((a, b) => b[1].total - a[1].total).map(([v, b]) => `**${v}** ${b.share_pct}% (${b.lines} lines)`).join(', ')}.\n`;
    if (excludedQ.length) md += `- Excluded by the questionnaire: ${excludedQ.map(v => `${v.id} (${v.qual.status === 'fail' ? 'failed ' : 'incomplete on '}${v.qual.items.filter(i => i.q.must_pass && i.status !== 'pass').map(i => i.q.id).join(', ')})`).join('; ')}.\n`;
    if (r.unassigned_lines.length) md += `- **No eligible quote** for ${r.unassigned_lines.join(', ')}.\n`;
    for (const n of r.notes) md += `- ${n}\n`;
    if (r.relies_on_uncertain_cells.length) md += `\n**Caveat:** this award relies on ${r.relies_on_uncertain_cells.length} cell(s) that are not fully certain: ${r.relies_on_uncertain_cells.map(x => `${x.line}/${x.vendor} (${x.status})`).join(', ')}.`;
    if (s) md += `\n\n**Sensitivity:** ${s.lines_robust} of ${s.lines_total} lines keep the same winner under every alternative reading. ${s.award_changes.length ? 'These could change the award: ' + s.award_changes.slice(0, 6).map(f => `${f.line}/${f.vendor}: "${f.alternative}" → ${f.winner_if_alt} wins (${f.total_change >= 0 ? '+' : ''}${E.fmtCr(f.total_change)})`).join('; ') + '.' : 'None of the uncertain cells changes the award.'}`;
    parts.push({ kind: 'text', md });
    parts.push({ kind: 'chart', spec: { title: 'Share of award by vendor (₹)', type: 'doughnut', labels: Object.keys(r.share_by_vendor), series: [{ name: '₹', data: Object.values(r.share_by_vendor).map(b => b.total) }] } });
    parts.push({ kind: 'table', spec: { title: 'Allocation', columns: ['Line', 'Vendor', '₹/unit', 'Qty', 'Annual ₹', 'Status'], rows: r.allocation.map(a => [a.line, a.vendor, a.unit_price, a.qty, a.total, E.STATUS_LABEL[a.status]]) } });
  } else if (res.sensitivity_check) {
    const s = res.sensitivity_check;
    parts.push({ kind: 'text', md: `I tested **${s.alternatives_tested} alternative readings** across ${s.uncertain_cells_tested} uncertain cells among eligible vendors. **${s.lines_robust} of ${s.lines_total}** lines keep the same winner whatever the reading. Worst case, the award total rises by ${E.fmtCr(s.worst_case_total_increase)}.` });
    if (s.award_changes.length) parts.push({ kind: 'table', spec: { title: 'Uncertain cells that would change the award', columns: ['Line', 'Vendor', 'If…', 'Now ₹', 'Alt ₹', 'Winner becomes', 'Δ total ₹'], rows: s.award_changes.map(f => [f.line, f.vendor, f.alternative, f.value_now, f.alt_value, f.winner_if_alt, f.total_change]) } });
    parts.push({ kind: 'text', md: 'Clear these in the review queue (or ask the vendor) before signing.' });
  }
  if (res.line_detail) {
    const d = res.line_detail;
    if (d.error) { parts.push({ kind: 'text', md: d.error }); return; }
    parts.push({ kind: 'text', md: `**${d.line.id} · ${d.line.description}** (${E.fmtNum(d.line.qty, 0)} ${d.line.uom}/yr). Last year ${money(d.last_year_landed)}.` });
    parts.push({ kind: 'table', spec: { columns: ['Vendor', 'Status', '₹ landed', 'Vendor wrote', 'Steps', 'Issues'], rows: d.vendors.map(v => [v.vendor, v.status, v.landed, v.quoted_text || v.reason || '', v.steps.join(' · '), [...v.failed_checks, ...v.assumptions].join(' · ')]) } });
  }
  if (res.vendor_summary) {
    const vs = res.vendor_summary;
    parts.push({ kind: 'text', md: vs.map(v => `- **${v.vendor} ${v.name}**: ${v.lines_quoted}/${v.of} lines, ${v.total_display}, ${v.qualification}${v.lines_quoted < v.of ? ` — missing ${S.rfx.lines.filter(l => G.cells[l.id][v.vendor].landed == null).map(l => l.id).join(', ')}` : ''}`).join('\n') + '\n\nTotals cover different lines, so they are not like-for-like. Ask for a scenario to compare on equal terms.' });
    parts.push({ kind: 'chart', spec: { title: 'Lines quoted per vendor', type: 'bar', labels: vs.map(v => v.vendor), series: [{ name: 'Lines quoted', data: vs.map(v => v.lines_quoted) }] } });
  }
  if (res.qualification_status) {
    const q = res.qualification_status;
    parts.push({ kind: 'text', md: q.map(v => `- **${v.vendor}**: ${v.status}${v.status !== 'pass' ? ' — ' + v.items.filter(i => i.must_pass && i.result !== 'pass').map(i => `${i.q} ${i.result}: ${i.answer}`).join('; ') : ''}`).join('\n') });
  }
  if (res.compare_last_year) {
    const rows = res.compare_last_year.filter(r => r.best_now != null);
    const avg = rows.reduce((s, r) => s + r.change_pct, 0) / (rows.length || 1);
    const left = res.compare_last_year.flatMap(r => r.unverified_quotes_left_out.map(v => `${r.line}/${v}`));
    parts.push({ kind: 'text', md: `Cheapest current landed price vs last year, ${rows.length} lines: average change **${pct(avg)}**.${left.length ? ` Left out ${left.length} quote(s) still awaiting review (${left.join(', ')}), so a misread price can't distort the trend.` : ''}` });
    parts.push({ kind: 'chart', spec: { title: '% change vs last year (cheapest current quote)', type: 'bar', labels: rows.map(r => r.line), series: [{ name: '% change', data: rows.map(r => r.change_pct) }] } });
    parts.push({ kind: 'table', spec: { columns: ['Line', 'Last year ₹', 'Best now ₹', 'Vendor', 'Change %'], rows: rows.map(r => [r.line, r.last_year, r.best_now, r.vendor, r.change_pct]) } });
  }
  if (res.open_issues) {
    const o = res.open_issues;
    parts.push({ kind: 'text', md: `**${o.review_cells.length} cells need review, ${o.clarifications_needed.length} need a vendor answer.** Vendor-level flags:\n\n${o.vendor_flags.map(f => `- **${f.vendor}** (${f.type}): ${f.detail}`).join('\n')}` });
    parts.push({ kind: 'table', spec: { title: 'Cells needing review', columns: ['Line', 'Vendor', '₹', 'Why'], rows: o.review_cells.map(r => [r.line, r.vendor, r.value, r.failed_checks.join(' · ')]) } });
  }
  if (res.get_comparison) {
    const rows = res.get_comparison; const vs = Object.keys(G.vendorInfo).filter(v => v in rows[0]);
    parts.push({ kind: 'table', spec: { title: 'Landed ₹ per unit', columns: ['Line', 'Last year', ...vs, 'Cheapest'], rows: rows.map(r => [r.line, r.last_year, ...vs.map(v => r[v]), r.cheapest]) } });
  }
  if (res.export_csv) parts.push({ kind: 'text', md: 'Downloaded. The CSV contains exactly the numbers on screen.' });
}
function clearChat() { S.chat = []; S.chatApi = []; S.chatCtx = AN.newContext(); pAnalyst(); }

// ------------------------------------------------------------------ Award
function pAward() {
  const sc = S.scenario;
  const s = E.sensitivity(G, sc); const r = s.base;
  const sum = AN.awardSummary(G, r);
  const relies = r.reliesOn.map(k => k.split('|')).filter(([l, v]) => G.cells[l][v].status === 'review');
  const assumedN = r.reliesOn.length - relies.length;
  const expiring = Object.keys(r.byVendor).map(v => G.vendorInfo[v]).filter(v => v.warnings.some(w => w.includes('expires')));
  page().innerHTML = `
  <div class="card noprint"><div class="row">
   <label class="toggle">Strategy <select onchange="app.sc('strategy',this.value)"><option value="split" ${sc.strategy === 'split' ? 'selected' : ''}>Cheapest per line (split)</option><option value="single" ${sc.strategy === 'single' ? 'selected' : ''}>Best single vendor</option></select></label>
   <label class="toggle"><input type="checkbox" ${sc.qualifiedOnly ? 'checked' : ''} onchange="app.sc('qualifiedOnly',this.checked)"> Qualified vendors only</label>
   <span class="toggle">Exclude: ${S.vendors.map(v => `<label class="toggle"><input type="checkbox" ${sc.exclude.includes(v.id) ? 'checked' : ''} onchange="app.scEx('${v.id}',this.checked)">${v.id}</label>`).join(' ')}</span>
   <label class="toggle">Max share per vendor <input type="number" min="10" max="100" step="5" style="width:70px" value="${sc.maxSharePct || ''}" placeholder="none" onchange="app.sc('maxSharePct',this.value?+this.value:null)">%</label>
   <span style="flex:1"></span><button class="btn sm" onclick="app.csv('award')">⇩ Award CSV</button><button class="btn sm" onclick="window.print()">⎙ Print</button></div></div>
  ${relies.length ? `<div class="banner bad"><div><b>Not ready to sign.</b> This award relies on ${relies.length} cell(s) that still need review: ${relies.map(([l, v]) => `<a href="javascript:app.goCell('${l}','${v}')">${l}/${v}</a>`).join(', ')}. ${assumedN ? `It also uses ${assumedN} cells with stated assumptions (tested below).` : ''}</div></div>` : `<div class="banner ok">Every cell this award relies on has passed its checks or been confirmed by you${assumedN ? `; ${assumedN} use stated assumptions, tested below` : ''}.</div>`}
  ${expiring.map(v => `<div class="banner warn">Vendor ${v.id}: ${esc(v.warnings.find(w => w.includes('expires')))} Issue the PO or get an extension before then.</div>`).join('')}
  <div class="kpis">
   <div class="kpi"><div class="l">Award total (landed, ex-GST)</div><div class="v num">${E.fmtCr(r.total)}</div><div class="s">${r.allocation.length} lines${r.unassigned.length ? ` · ${r.unassigned.length} unassigned` : ''}</div></div>
   <div class="kpi"><div class="l">vs last year, same lines</div><div class="v num" style="color:${r.savingVsLastYear >= 0 ? 'var(--ok)' : 'var(--bad)'}">${r.savingVsLastYear >= 0 ? '−' : '+'}${E.fmtCr(Math.abs(r.savingVsLastYear))}</div><div class="s">${pct(-100 * r.savingVsLastYear / (r.lastYear || 1))} on ${E.fmtCr(r.lastYear)}</div></div>
   <div class="kpi"><div class="l">vs best single vendor</div><div class="v num">${r.bestSingle ? E.fmtCr(r.bestSingle.total - r.total) : '—'}</div><div class="s">${r.bestSingle ? `cheaper than ${r.bestSingle.vid} alone` : 'no eligible vendor quoted all lines'}</div></div>
   <div class="kpi"><div class="l">Robust to uncertainty</div><div class="v num">${s.robustLines}/${r.allocation.length}</div><div class="s">lines keep their winner under every alternative</div></div>
  </div>
  <div class="grid2" style="grid-template-columns:1.4fr 1fr">
   <div class="card"><h2>Allocation</h2><div class="tablewrap" style="max-height:520px"><table class="t"><tr><th>Line</th><th>Description</th><th>Vendor</th><th class="r">₹/unit</th><th class="r">Annual ₹</th><th>Status</th></tr>
    ${r.allocation.map(a => `<tr><td><b>${a.line.id}</b></td><td class="small">${esc(a.line.description)}</td><td><b style="color:${VCOLOR[a.vid]}">${a.vid}</b></td><td class="r num">${money(a.unit)}</td><td class="r num">${E.fmtCr(a.total)}</td><td><span class="pill ${pillFor(a.status)}" style="cursor:pointer" onclick="app.goCell('${a.line.id}','${a.vid}')">${E.STATUS_LABEL[a.status]}</span></td></tr>`).join('')}
    ${r.unassigned.map(l => `<tr><td><b>${l}</b></td><td colspan="5" class="small" style="color:var(--bad)">No eligible quote under this scenario</td></tr>`).join('')}</table></div>
    ${r.notes.map(n => `<p class="small muted">${esc(n)}</p>`).join('')}</div>
   <div><div class="card"><h2>Share by vendor</h2><div class="chartbox" style="height:220px"><canvas id="shareChart"></canvas></div>
    <table class="t" style="margin-top:10px">${Object.entries(r.byVendor).sort((a, b) => b[1].total - a[1].total).map(([v, b]) => `<tr><td><b style="color:${VCOLOR[v]}">${v}</b> ${esc(G.vendorInfo[v].name)}</td><td class="r num">${E.fmtCr(b.total)}</td><td class="r num">${(b.share * 100).toFixed(1)}%</td><td class="r small">${b.lines.length} lines</td></tr>`).join('')}</table>
    <p class="small muted">Excluded: ${Object.values(G.vendorInfo).filter(v => !r.eligible.includes(v.id)).map(v => `${v.id} (${sc.exclude.includes(v.id) ? 'by you' : v.qual.status})`).join(', ') || 'none'}</p></div>
   <div class="card"><h2>Sensitivity: could the uncertain cells change this?</h2>
    <p class="small" style="margin-top:0">Tested ${s.results.length} alternative readings across ${new Set(s.results.map(x => x.lid + x.vid)).size} uncertain cells of eligible vendors. Worst case: total ${s.maxDelta > 0 ? '+' : ''}${E.fmtCr(s.maxDelta)}.</p>
    ${s.flips.length ? `<table class="t"><tr><th>Cell</th><th>If…</th><th>Winner</th><th class="r">Δ total</th></tr>${s.flips.map(f => `<tr><td><a href="javascript:app.goCell('${f.lid}','${f.vid}')">${f.lid}/${f.vid}</a></td><td class="small">${esc(f.reason)}</td><td>${f.before} → <b>${f.after}</b></td><td class="r num">${E.fmtCr(f.delta)}</td></tr>`).join('')}</table>` : '<div class="banner ok small">No alternative reading of any uncertain cell changes who wins any line.</div>'}
   </div></div></div>
  <div class="card"><div class="row"><h2 style="margin:0">Award memo</h2><span style="flex:1"></span><button class="btn primary sm noprint" onclick="app.memo()">${LLM.isLive() ? '✎ Draft memo with Claude' : '✎ Generate memo from template'}</button>${S.memo ? '<button class="btn sm noprint" onclick="app.dlMemo()">⇩ Markdown</button>' : ''}</div>
   ${S.memo ? `<div class="small muted">${esc(S.memo.by)} · ${new Date(S.memo.at).toLocaleString()}${S.memo.key !== JSON.stringify(sc) ? ' · <b style="color:var(--warn)">scenario changed since this memo was written; regenerate</b>' : ''}</div><div class="memo" style="margin-top:8px">${marked.parse(S.memo.md)}</div>` : '<p class="small muted">The memo uses only numbers computed on this page, and lists every assumption and open action.</p>'}</div>`;
  const el = $('#shareChart'); if (el && window.Chart) drawChart(el, { type: 'doughnut', labels: Object.keys(r.byVendor), series: [{ name: '₹', data: Object.values(r.byVendor).map(b => Math.round(b.total)) }] });
}
function setSc(k, v) { S.scenario[k] = v; delete S.memoStale; rerender(); }
function scEx(v, on) { S.scenario.exclude = on ? [...new Set([...S.scenario.exclude, v])] : S.scenario.exclude.filter(z => z !== v); rerender(); }
function goCell(l, v) { location.hash = '#compare'; setTimeout(() => openCell(l, v), 80); }
async function memo() {
  const sc = S.scenario; const s = E.sensitivity(G, sc);
  const data = { rfx: { id: S.rfx.id, title: S.rfx.title, evaluation_date: S.rfx.evaluation_date }, award: AN.awardSummary(G, s.base), sensitivity: AN.sensitivitySummary(s), issues: AN.issues(G), clarifications: S.clar.map(c => ({ vendor: c.vid, status: c.status })) };
  data.award.allocation = undefined;
  data.award.by_line_status = s.base.allocation.filter(a => a.status !== 'auto').map(a => ({ line: a.line.id, vendor: a.vid, status: a.status }));
  let md, by;
  if (LLM.isLive()) {
    $('#page').insertAdjacentHTML('beforeend', '<div class="banner info" id="memoBusy"><span class="spinner"></span> Drafting memo…</div>');
    try { const msg = await LLM.call({ system: P.MEMO_SYSTEM, messages: [{ role: 'user', content: 'Input JSON:\n' + JSON.stringify(data) }], effort: 'medium', maxTokens: 8000 }); md = LLM.textOf(msg); by = 'Drafted by ' + LLM.getModel() + ' from computed data'; }
    catch (e) { md = templateMemo(data); by = 'Template (AI draft failed: ' + LLM.friendlyError(e) + ')'; }
  } else { md = templateMemo(data); by = 'Generated from template (snapshot mode)'; }
  S.memo = { md, by, at: new Date().toISOString(), key: JSON.stringify(sc) };
  audit('Award memo generated.'); rerender();
}
function templateMemo(d) {
  const a = d.award, s = d.sensitivity;
  const share = Object.entries(a.share_by_vendor).sort((x, y) => y[1].total - x[1].total);
  const excl = Object.values(G.vendorInfo).filter(v => !a.eligible_vendors.includes(v.id));
  return `# Award recommendation — ${d.rfx.id}: ${d.rfx.title}

**Recommendation.** Award ${a.scenario.strategy === 'single' ? `the full scope to Vendor ${share[0]?.[0]}` : `on a per-line basis to ${share.map(([v]) => `Vendor ${v} (${G.vendorInfo[v].name})`).join(', ')}`}${a.scenario.qualifiedOnly ? ', restricted to vendors who passed every must-pass questionnaire item' : ''}${a.scenario.maxSharePct ? `, with no vendor above ${a.scenario.maxSharePct}% of spend` : ''}. Annual value **${a.total_display}** landed, ex-GST.

## Commercial summary
- Award total: **${a.total_display}**
- Last year, same lines: ${E.fmtCr(a.last_year_same_lines)} → ${a.saving_vs_last_year >= 0 ? 'saving' : 'increase'} of **${E.fmtCr(Math.abs(a.saving_vs_last_year))}** (${pct(-a.saving_vs_last_year_pct)})
- Best single eligible vendor: ${typeof a.best_single_vendor === 'object' ? `Vendor ${a.best_single_vendor.vendor} at ${E.fmtCr(a.best_single_vendor.total)} (${E.fmtCr(a.best_single_vendor.extra_cost_vs_this_award)} more)` : a.best_single_vendor}

## Allocation by vendor
| Vendor | Lines | Annual value | Share |
|---|---|---|---|
${share.map(([v, b]) => `| ${v} · ${G.vendorInfo[v].name} | ${b.lines} | ${E.fmtCr(b.total)} | ${b.share_pct}% |`).join('\n')}

## Why these vendors
${excl.map(v => `- Vendor ${v.id} excluded: ${a.scenario.exclude.includes(v.id) ? 'excluded by buyer' : v.qual.items.filter(i => i.q.must_pass && i.status !== 'pass').map(i => `${i.q.id} ${i.status} (${i.note})`).join('; ')}`).join('\n') || '- All vendors eligible.'}
${a.unassigned_lines.length ? `- No eligible quote for ${a.unassigned_lines.join(', ')}; these need a separate source.` : ''}

## Risks and assumptions
${(d.award.by_line_status || []).map(x => { const c = G.cells[x.line][x.vendor]; return `- ${x.line}/${x.vendor} (${x.status}): ${[...c.checks.filter(k => !k.ok).map(k => k.detail), ...c.assumptions].join(' ')}`; }).join('\n') || '- None: every cell in this award passed its checks.'}
- Sensitivity: ${s.lines_robust} of ${s.lines_total} lines keep their winner under every alternative reading. ${s.award_changes.length ? `${s.award_changes.length} alternative(s) would change the award; worst case +${E.fmtCr(s.worst_case_total_increase)}.` : 'No alternative reading changes the award.'}

## Open actions before PO
${[...d.issues.vendor_flags.filter(f => a.eligible_vendors.includes(f.vendor) && (f.type === 'expiry' || f.type === 'warning')).map(f => `- Vendor ${f.vendor}: ${f.detail}`), ...d.issues.review_cells.filter(r => a.allocation === undefined || true).filter(r => (d.award.by_line_status || []).some(x => x.line === r.line && x.vendor === r.vendor && x.status === 'review')).map(r => `- Resolve ${r.line}/${r.vendor} before signing.`), ...d.clarifications.filter(c => c.status !== 'sent').map(c => `- Send pending clarification to Vendor ${c.vendor}.`)].join('\n') || '- None.'}
`;
}
function dlMemo() { download(`award-memo-${S.rfx.id}.md`, S.memo.md, 'text/markdown'); }

// ------------------------------------------------------------------ Settings
function pSettings() {
  const st = S.settings;
  page().innerHTML = `<div class="grid2"><div class="card"><h2>Connect Claude</h2>
   <p class="small muted" style="margin-top:0">The AI loops call the Anthropic API directly from your browser with your own key. The key is kept in this browser only (session by default) and sent only to api.anthropic.com. Get a key at console.anthropic.com. Typical cost of a full run (5 extractions + a few questions): well under US$2 on Opus 5.5, less on Sonnet or Haiku.</p>
   <label class="f">Anthropic API key<input type="password" id="key" value="${LLM.getKey() ? '••••••••••••' : ''}" placeholder="sk-ant-…"></label>
   <label class="toggle"><input type="checkbox" id="remember" ${localStorage.getItem('qd_key') ? 'checked' : ''}> Remember on this device</label>
   <label class="f" style="margin-top:10px">Model<select id="model">${LLM.MODELS.map(m => `<option value="${m.id}" ${LLM.getModel() === m.id ? 'selected' : ''}>${m.label}</option>`).join('')}</select></label>
   <div class="row"><button class="btn primary" onclick="app.saveKey()">Save</button><button class="btn" onclick="app.testKey()">Test connection</button><button class="btn danger" onclick="app.forgetKey()">Forget key</button><span id="keyMsg" class="small"></span></div></div>
  <div class="card"><h2>Normalization settings</h2><p class="small muted" style="margin-top:0">Changing these recomputes every cell, the award and the sensitivity immediately.</p>
   <label class="f">USD → INR rate<input type="number" step="0.01" value="${st.fx_usd_inr}" onchange="app.setS('fx_usd_inr',+this.value)"></label>
   <label class="f">FX rate date<input type="text" value="${st.fx_date}" onchange="app.setS('fx_date',this.value)"></label>
   <label class="f">Freight estimate when a vendor says "extra" without a rate (%)<input type="number" step="0.5" value="${st.default_freight_pct}" onchange="app.setS('default_freight_pct',+this.value)"></label>
   <label class="toggle"><input type="checkbox" ${st.include_terms_cost ? 'checked' : ''} onchange="app.setS('include_terms_cost',this.checked)"> Include cost of capital for payment terms vs Net ${st.baseline_credit_days}</label>
   <label class="f" style="margin-top:8px">Cost of capital (%/yr)<input type="number" step="0.5" value="${st.cost_of_capital_pct}" onchange="app.setS('cost_of_capital_pct',+this.value)"></label>
   <div class="hr"></div><button class="btn danger" onclick="app.resetAll()">Reset demo (clear decisions, live extractions, chats)</button></div></div>`;
}
function saveKey() {
  const k = $('#key').value.trim(); if (k && !k.startsWith('•')) LLM.setKey(k, $('#remember').checked);
  LLM.setModel($('#model').value); recompute(); $('#keyMsg').textContent = LLM.isLive() ? 'Saved. Live AI is on.' : 'No key set.';
}
async function testKey() {
  saveKey(); $('#keyMsg').innerHTML = '<span class="spinner"></span>';
  try { const m = await LLM.call({ system: 'Reply with the single word OK.', messages: [{ role: 'user', content: 'ping' }], effort: 'low', maxTokens: 2000 }); $('#keyMsg').textContent = '✓ ' + LLM.textOf(m).slice(0, 20) + ' from ' + m.model; }
  catch (e) { $('#keyMsg').textContent = '✗ ' + LLM.friendlyError(e); }
}
function forgetKey() { sessionStorage.removeItem('qd_key'); localStorage.removeItem('qd_key'); recompute(); pSettings(); }
function resetAll() { if (!confirm('Clear all decisions, live extractions, clarifications and chats?')) return; localStorage.removeItem('qd_state'); location.reload(); }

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

window.app = {
  openCell, closeDrawer, decide, openSource, openFile, showText, showJSON, rfxEmail: id => rfxEmail(S.vendors.find(v => v.id === id)),
  extractOne, extractAll, verifyOne, upload, resetSnap: vid => { S.extractions[vid] = S.snapshot.vendors[vid]; S.source[vid] = { kind: 'snapshot' }; delete S.verify[vid]; rerender(); },
  draftClar, sendClar, dropClar, editClar, showClar, ask, clearChat, sc: setSc, scEx, goCell, memo, dlMemo, csv,
  set: (k, v) => { S[k] = v; rerender(); }, setS: (k, v) => { S.settings[k] = v; rerender(); },
  saveKey, testKey, forgetKey, resetAll, rfxSend: () => rfxSend(), rfxSuggest: b => rfxSend(b.textContent),
};
window.closeModal = closeModal;
document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeModal(); closeDrawer(); } });
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal') closeModal(); });
init();
