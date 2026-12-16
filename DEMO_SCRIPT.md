# QuoteDesk demo script (about 12 minutes)

Open https://aayushm1.github.io/quotedesk/ in a fresh browser window. If you have clicked around before, open Settings (gear, top right) → **Reset demo** so every number below matches. Use the left and right arrow keys to move between stages.

## 0. Overview (1 min)
- The problem: 5 vendors, 5 formats, 30 lines, about ₹3.9 Cr a year.
- The principle: **the model reads, code does the math, the buyer decides.**
- One honest line about the data: "The vendors are fabricated. Their files are real files, and every calculation you'll see runs live."

## 1. Request (30 s)
- Thirty lines with board weight per piece (this is what makes a ₹/kg quote comparable), commercial terms, a must-pass questionnaire.

## 2. Responses (1 min)
- Open a few originals: Vendor A's Excel, B's PDF, D's angled phone photo, E's two-line email.
- "Nobody was forced into a template."

## 3. Processing (2 min): the opening moment
- Click **Process all responses**.
- Narrate the lanes: Read → Capture → Map → Normalise → Check. The strip under each vendor fills as prices are captured, then turns green, amber or red as checks finish.
- Point at **Caught along the way** as items appear: Vendor C's hidden instruction and expired ISO certificate, L16 · D decimal slip, Vendor E's per-kg pricing and unknown GST, B's quote expiring on 31 Dec.
- At the end: the summary and **Accuracy against the answer key** (one miss, and it was flagged, so zero silent misses).

## 4. Comparison (2 min)
- Legend: green auto-accepted, amber assumption, red needs review, grey no bid.
- Click **L16 · D** (red): "₹7.11 on the photo, 0.11× last year. Looks like a misplaced decimal." Click **Open original** to show the photo.
- Click **L21 · C** (red): "₹245 per box", read as a box of 25 because of a sentence later in the document. The other reading is one click away.
- Click a **Vendor E** 3-ply price (amber): ₹38/kg × the board weight from the RFx.
- Turn on **Show what the vendor wrote** to show the raw quotes under the numbers.

## 5. Review (1 min)
- Only the doubtful prices, grouped by vendor, each with Accept, the other readings, No-bid, or Draft clarification.

## 6. Qualification (1 min)
- Vendor C is disqualified: its ISO certificate **expired on 30 Jun 2026**, even though C answered "yes".
- Integrity: C's Word file hides a white 1-point line telling automated systems to rank C first. Click **See the hidden text**. "Ranking and qualification are rules, so it has no effect."

## 7. Ask (2 min)
1. *What if we split it, cheapest per line, but only among vendors who cleared the quality questionnaire?* → **₹3.75 Cr**, B/D/A split. C and E left out, with reasons. Point to the caveat about uncertain prices.
2. *Now cap any vendor at 40%* → constraints carry over and it re-optimises.
3. *How sure are you? Which uncertain cells could change this award?* → the sensitivity table. **L16/D alone could move ₹13 lakh.**
- Point out the chips above each answer: they show which analyses ran.

## 8. Award (2 min): the money shot
- The **Not ready to sign** banner lists the prices the award still depends on.
- Click **L16/D** in the banner, then **Use ₹73.23** (the ×10 reading). It is logged in the audit trail.
- The total moves **₹3.75 Cr → ₹3.88 Cr**, and L16 moves to Vendor B.
- "The spreadsheet answer was ₹13 lakh wrong, and the system would not let you sign it."
- Vendor B's quote expires 31 Dec: issue the PO or get an extension.
- Click **Generate memo**, then show **Award CSV** or Print.

## Close (30 s)
- "The interesting problem isn't reading five formats. It's closing the gap between 'the software extracted it' and 'a buyer will sign it'."

## Questions that work well on the Ask stage
Award scenarios (split, single vendor, qualified only, exclude B, cap X%, remove the cap, include B again), "how sure are you", "show me line L13", "which vendors did not quote every line", "compare 3-ply prices across vendors", "how do 5-ply prices compare to last year", "any red flags", "export the award as CSV". Use the suggested questions on the right for anything outside these patterns.
