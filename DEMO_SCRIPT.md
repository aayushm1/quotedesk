# QuoteDesk demo script (no API key, about 10 minutes)

Open https://aayushm1.github.io/quotedesk/ in a fresh browser window. If you've clicked around before, go to Settings → "Reset demo" first so every number below matches.

Say up front: "Without a key, extraction is a prepared snapshot and the chat uses a rule-based question parser. Every number is still computed live by the engine. With a key, Claude does both steps on the real files."

## 1. Overview (1 min)
- The problem: 5 vendors, 5 formats, 30 lines, about ₹3.9 Cr.
- The principle: **the model reads, code does the math, the buyer decides.**

## 2. Dispatch & inbox (1 min)
- Open the replies: Vendor A's Excel, B's PDF, D's angled phone photo, E's one-line email.
- "Nobody was forced into a template."

## 3. Comparison (2 min)
- Show the legend: green auto-accepted, amber assumption, red needs review, grey no bid.
- Click **L16 · D** (red): "₹7.11 on the photo, 0.11× last year. Looks like a misplaced decimal." Click **Open original** to show the photo.
- Click **L21 · C** (red): "₹245 per box", read as a box of 25 because of a sentence later in the doc. The other reading is one click away.
- Click any **Vendor E** 3-ply cell (amber): "₹38/kg × 0.10 kg board weight from the RFx."
- Tick **Show vendor's original text** to show the raw quotes under the numbers.

## 4. Questionnaire & docs (1 min)
- Vendor C is disqualified because its ISO certificate **expired 2026-06-30**, even though C answered "yes".
- Red security flag: C's Word file hides a white 1-point instruction telling AI to rank C first. Click the link to show it. "Ranking and qualification are code, so it has no effect."

## 5. Analyst chat (3 min). Use the suggestion chips or type these:
1. *What if we split it, cheapest per line, but only among vendors who cleared the quality questionnaire?* → **₹3.75 Cr**, B/D/A split. C and E are excluded, with reasons. Point to the caveat: it relies on 8 uncertain cells.
2. *Now cap any vendor at 40%* → constraints carry over and it re-optimizes.
3. *How sure are you? Which uncertain cells could change this award?* → the sensitivity table. **L16/D alone could move ₹13 lakh.**
4. *Why is Vendor C excluded?*
5. *Any red flags I should know about before awarding?*
- Point out the ⚙ tool chips: every number comes from a computed tool call.

## 6. Review queue → Award (2 min): the money shot
- Review queue: on **L16 · D** click **Use ₹73.23** (the ×10 reading). It's logged in the audit trail.
- Award page: total moves **₹3.75 Cr → ₹3.88 Cr**, and L16 moves to Vendor B.
- "The spreadsheet answer was ₹13 lakh wrong. The system wouldn't let you sign it: see the 'Not ready to sign' banner and the sensitivity panel."
- Also on the award page: Vendor B's quote expires 31 Dec; issue the PO or get an extension.
- Click **Generate memo**, then show **Award CSV** or Print.

## 7. Close (30 s)
- "The interesting problem isn't reading five formats. It's closing the gap between 'the AI extracted it' and 'a buyer will sign it'."
- Point to the Solution document link in the sidebar.

## Questions that work well in snapshot mode
Award scenarios (split, single vendor, qualified only, exclude B, cap X%, remove the cap, include B again), "how sure are you", "show me line L13", "which vendors did not quote every line", "compare 3-ply prices across vendors", "how do 5-ply prices compare to last year", "any red flags", "export the award as CSV". Free-form questions outside these patterns need a key.
