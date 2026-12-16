# QuoteDesk

A buyer sends an RFx to five vendors and gets back an Excel file that ignores the template, a PDF with a discount in a footnote, a Word file with prices in paragraphs, an angled phone photo and a one-line email. QuoteDesk reads all of it, puts every price on the same basis, shows exactly where it is unsure, and takes the buyer to an award they can defend.

**Open it:** https://aayushm1.github.io/quotedesk/

## The flow

Overview → 1 Request → 2 Responses → 3 Processing → 4 Comparison → 5 Review → 6 Qualification → 7 Ask → 8 Award.

The left and right arrow keys move between stages. Processing runs the pipeline over all eleven vendor files with a live view, and every later stage fills in from its output. The gear icon opens Settings (FX rate, freight estimate, cost of payment terms, reset).

## How it is built

- `tools/generate_dataset.py` builds the sample dataset: the RFx (30 lines of corrugated packaging, about ₹3.9 Cr), last year's POs, five vendor replies in real file formats, certificates, the extraction output and an answer key.
- `js/engine.js` is the deterministic core: unit, FX, GST and freight normalisation; checks (decimal slip, outliers, sum check, certificate validity, quote expiry); qualification; the award optimiser; sensitivity.
- `js/analyst.js` holds the analysis tools behind the Ask stage and the question parser that picks them.
- `js/readers.js` renders each file format as a source viewer with the cited value highlighted.
- `js/prompts.js` holds the prompt text for the extraction and analysis steps.
- `js/app.js` is the interface.

The extraction results for the five sample vendors are prepared in the extractor's exact output format and replayed on the Processing stage. Normalisation, checks, qualification, the optimiser, sensitivity and the memo are computed live in the browser.

Run locally: `python3 -m http.server` in this folder, then open http://localhost:8000.

All data is fabricated; company names, certificates and prices are fictional.
