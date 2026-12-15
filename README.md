# QuoteDesk — Kill the Quote Spreadsheet

A working prototype for a procurement take-home: draft an RFx, read whatever five vendors send back (Excel, PDF, Word, a phone photo, a one-line email), land it in one side-by-side comparison, and let the buyer interrogate it in plain language up to a defensible award.

- **Live demo:** https://aayushm1.github.io/quotedesk/
- **Solution document:** [SOLUTION.md](SOLUTION.md) (also at https://aayushm1.github.io/quotedesk/docs.html with every prompt shown in full)

## How it works

- `tools/generate_dataset.py` builds the fabricated dataset: RFx (30 lines of corrugated packaging, ~₹3.9 Cr), last year's POs, five messy vendor replies in real formats, certificates, an extraction snapshot and an answer key.
- `js/engine.js` is the deterministic core: unit/FX/GST/freight normalization, checks (decimal slip, outliers, sum check, certificate validity, expiry), qualification, award optimizer, sensitivity.
- `js/prompts.js` holds every model prompt. `js/llm.js` calls Claude from the browser with the viewer's own API key. `js/readers.js` turns each file format into model input and a source viewer.
- `js/analyst.js` defines the analyst's tools (the model picks them; the engine computes) and a rule-based fallback parser for running without a key.

Without an API key the site runs in snapshot mode (prepared extraction, rule-based analyst; all math still live). Add a key under Settings to run the real AI loops on the real files.

Run locally: `python3 -m http.server` in this folder, then open http://localhost:8000.

Demo data is fabricated; company names, certificates and prices are fictional.
