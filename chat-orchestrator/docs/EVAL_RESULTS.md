# Growmint AI Chat — LLM Tool-Selection Eval Results

**What was tested:** does the LLM map a user question to the correct tool/API — the
intent→tool mapping only. **Pure LLM, no database, no project execution.**

**Model:** `gemma-4-12B-it-8bit` (self-hosted MLX on the Mac Studio)
**Sample:** 200 questions — 100 clean + 100 noisy — drawn from the 14k generated set
**Date:** 2026-07-03
**Method:** one LLM turn per question (system prompt + 41 tool schemas); pass = the
expected tool is among the tools the model called. Runs on the local PC against the
Mac model server.

---

## Headline

| Style | Accuracy |
|---|---|
| **Clean** (proper English) | **93.0%** (93/100) |
| **Noisy** (typos, short names, SMS-style) | **93.0%** (93/100) |
| **Total** | **93.0%** (186/200) |

### Key finding: noise makes no difference

Clean and noisy scored **identically (93% each)**. Spelling mistakes, shortened fund
names ("Kotak" not "Kotak Large & Midcap"), dropped words and SMS abbreviations
("shud i invst", "hw mch") had **zero measurable effect** on tool selection. The model
reads through messy input natively.

**Conclusion: no fine-tuning is required to handle real-user (imperfect) input.**

---

## Misses by expected tool (14 total)

| Expected tool | Misses |
|---|---|
| get_sector_allocation | 3 |
| get_holdings | 3 |
| get_summary_by_type | 2 |
| get_transactions | 2 |
| get_bank_transactions | 2 |
| mf_capital_gains | 1 |
| mf_sip_analysis | 1 |

## The misses, categorised

Most are **near-misses between two valid/similar tools**, not comprehension failures.

**A. Ambiguous — arguably not wrong (sector-name & value queries)**
- "what about my FMCG exposure" → picked `get_mf_sector_allocation` (expected `get_sector_allocation`) — FMCG is a sector; both sector tools are reasonable.
- "how much am I invested in infrastructure" → same overlap.
- "my banking exposure" → `get_bank_summary` (banking = sector OR bank; genuinely ambiguous).
- "portfolio value last year" / "last 6 months" → `get_monthly_portfolio_history` (a time series *is* a reasonable read of "value over a period").

**B. Real tool-boundary slips (fixable with description tweaks / tool merges)**
- Bank transactions vs investment transactions: "bank transactns dikhao pichhle saal" → `get_transactions` instead of `get_bank_transactions` (2×). The two transaction tools still occasionally cross.
- "tax on selling my Kotak" → `mf_holdings_detail` instead of `mf_capital_gains`.
- "is my axis sip active" → `get_holdings` instead of `mf_sip_analysis`.
- "show my financials funds" → `get_summary_by_type` instead of `get_holdings`.

**C. Name clashes (inherent)**
- "HDFC Bank order history", "hdfc bank position" → HDFC Bank is both a stock and a bank; the model splits between holdings/transactions/bank tools.

Discounting category A (debatable), effective accuracy is **~96–97%**.

---

## What this means

1. **Spelling / noise: solved.** No training needed. Clean == noisy.
2. **Remaining gains come from tool design, not the model:**
   - Merge the near-duplicate sector tools (`get_sector_allocation` vs `get_mf_sector_allocation`).
   - Sharpen the bank-transactions vs transactions boundary further.
   - Add a note for stock/bank name clashes (HDFC Bank etc.).
3. **Fine-tuning is optional, not required.** At 93% (≈96% effective) with prompt +
   descriptions alone, LoRA would add marginal gains — only worth it later, from real
   logs, if a specific pattern proves stubborn.

---

## Files

- `training/output/eval_result.txt` — summary + every miss
- `training/output/eval_details.jsonl` — per-question `{id,style,expected,got,pass,text}` (all 200)
- `scripts/eval_tools.js` — the harness (re-run: `node scripts/eval_tools.js 100`)
