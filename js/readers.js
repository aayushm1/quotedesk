// Per-format viewers. Each vendor file renders as HTML for the buyer, with the cited
// source highlighted, so every extracted number can be traced back to where it came from.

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
