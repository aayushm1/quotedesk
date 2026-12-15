// Per-format readers. Each vendor file becomes (a) content blocks for the model and
// (b) an HTML view for the buyer, so every extracted number can be traced to its source.

let XLSX = null, mammothLoaded = null;
async function loadXLSX() { if (!XLSX) XLSX = await import('https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs'); return XLSX; }
function loadMammoth() {
  if (!mammothLoaded) mammothLoaded = new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/mammoth@1.8.0/mammoth.browser.min.js';
    s.onload = () => res(window.mammoth); s.onerror = rej; document.head.appendChild(s);
  });
  return mammothLoaded;
}
export const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const kindOf = name => /\.xlsx?$/i.test(name) ? 'xlsx' : /\.pdf$/i.test(name) ? 'pdf' : /\.docx$/i.test(name) ? 'docx' : /\.(jpe?g|png|webp|gif)$/i.test(name) ? 'image' : 'text';

async function fetchBuf(src) { if (src instanceof Blob) return src.arrayBuffer(); const r = await fetch(src); if (!r.ok) throw new Error('Could not load ' + src); return r.arrayBuffer(); }
function b64(buf) { let s = ''; const b = new Uint8Array(buf); for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s); }

// Spreadsheet → text with cell addresses (so the model can cite F12) + hidden-sheet markers.
async function xlsxText(buf) {
  const X = await loadXLSX();
  const wb = X.read(buf, { cellFormula: true, cellStyles: false });
  const out = [];
  wb.SheetNames.forEach((name, i) => {
    const hidden = wb.Workbook?.Sheets?.[i]?.Hidden;
    const ws = wb.Sheets[name];
    out.push(`=== ${hidden ? '[HIDDEN SHEET] ' : ''}Sheet "${name}" ===`);
    if (ws['!merges']?.length) out.push('Merged ranges: ' + ws['!merges'].map(m => X.utils.encode_range(m)).join(', '));
    const rng = X.utils.decode_range(ws['!ref'] || 'A1:A1');
    for (let r = rng.s.r; r <= rng.e.r; r++) {
      const cells = [];
      for (let c = rng.s.c; c <= rng.e.c; c++) {
        const a = X.utils.encode_cell({ r, c }); const cell = ws[a];
        if (!cell) continue;
        let v = cell.v ?? '';
        if (cell.f) v = (cell.v != null ? cell.v + ' ' : '') + `(formula =${cell.f})`;
        if (cell.c?.length) v += ` [comment: ${cell.c.map(z => z.t).join(' ')}]`;
        cells.push(`${a}=${v}`);
      }
      if (cells.length) out.push(cells.join(' | '));
    }
  });
  return out.join('\n');
}

async function xlsxHTML(buf, highlight) {
  const X = await loadXLSX();
  const wb = X.read(buf, { cellFormula: true });
  let [hlSheet, hlCell] = (highlight || '').includes('!') ? highlight.split('!') : [null, null];
  hlCell = hlCell?.replace(/\$/g, '');
  return wb.SheetNames.map((name, i) => {
    const hidden = wb.Workbook?.Sheets?.[i]?.Hidden;
    const ws = wb.Sheets[name]; const rng = X.utils.decode_range(ws['!ref'] || 'A1:A1');
    let h = `<h3>${esc(name)} ${hidden ? '<span class="pill warn">hidden sheet</span>' : ''}</h3><div style="overflow:auto"><table class="sheet"><tr><th></th>`;
    for (let c = rng.s.c; c <= rng.e.c; c++) h += `<th>${X.utils.encode_col(c)}</th>`;
    h += '</tr>';
    for (let r = rng.s.r; r <= rng.e.r; r++) {
      h += `<tr><th>${r + 1}</th>`;
      for (let c = rng.s.c; c <= rng.e.c; c++) {
        const a = X.utils.encode_cell({ r, c }); const cell = ws[a];
        const hl = hlSheet === name && hlCell && hlCell.split(':')[0] === a;
        h += `<td data-addr="${a}" class="${hl ? 'hl' : ''}" title="${cell?.f ? '=' + esc(cell.f) : ''}">${cell ? esc(cell.f && cell.v == null ? '=' + cell.f : cell.w ?? cell.v) : ''}</td>`;
      }
      h += '</tr>';
    }
    return h + '</table></div>';
  }).join('');
}

// Build model content blocks for a set of files.
export async function toBlocks(files) {
  const blocks = [];
  for (const f of files) {
    const k = kindOf(f.name);
    const buf = await fetchBuf(f.src);
    if (k === 'pdf') {
      blocks.push({ type: 'text', text: `<vendor_document name="${f.name}" kind="${f.kind || 'file'}">The next block is this PDF.</vendor_document>` });
      blocks.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: b64(buf) }, title: f.name });
    } else if (k === 'image') {
      const mt = /png$/i.test(f.name) ? 'image/png' : /webp$/i.test(f.name) ? 'image/webp' : 'image/jpeg';
      blocks.push({ type: 'text', text: `<vendor_document name="${f.name}" kind="photo">The next block is this image.</vendor_document>` });
      blocks.push({ type: 'image', source: { type: 'base64', media_type: mt, data: b64(buf) } });
    } else if (k === 'xlsx') {
      blocks.push({ type: 'text', text: `<vendor_document name="${f.name}" kind="spreadsheet">\n${await xlsxText(buf)}\n</vendor_document>` });
    } else if (k === 'docx') {
      const m = await loadMammoth();
      const r = await m.extractRawText({ arrayBuffer: buf });
      blocks.push({ type: 'text', text: `<vendor_document name="${f.name}" kind="word">\n${r.value}\n</vendor_document>` });
    } else {
      blocks.push({ type: 'text', text: `<vendor_document name="${f.name}" kind="email">\n${new TextDecoder().decode(buf)}\n</vendor_document>` });
    }
  }
  return blocks;
}

// HTML preview with the cited source highlighted where we can locate it.
export async function toHTML(f, { cell, snippet } = {}) {
  const k = kindOf(f.name);
  if (k === 'pdf') { const url = f.src instanceof Blob ? URL.createObjectURL(f.src) : f.src; return `<iframe src="${url}" style="width:100%;height:76vh;border:1px solid #e5e7eb;border-radius:8px"></iframe>`; }
  if (k === 'image') { const url = f.src instanceof Blob ? URL.createObjectURL(f.src) : f.src; return `<img src="${url}" style="max-width:100%;border-radius:8px">`; }
  const buf = await fetchBuf(f.src);
  if (k === 'xlsx') return xlsxHTML(buf, cell);
  if (k === 'docx') {
    const m = await loadMammoth();
    const r = await m.convertToHtml({ arrayBuffer: buf });
    return `<div class="banner info">Rendered without fonts or colours, so text hidden in white or 1-pt type becomes visible.</div><div class="doc">${mark(r.value, snippet, true)}</div>`;
  }
  return `<div class="emailbox">${mark(esc(new TextDecoder().decode(buf)), snippet)}</div>`;
}

function mark(html, snippet, isHtml) {
  if (!snippet) return html;
  const s = esc(snippet).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  try { return html.replace(new RegExp(s), m => `<mark class="hl" id="hl">${m}</mark>`); } catch { return html; }
}
