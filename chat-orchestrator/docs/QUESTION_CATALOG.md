# Growmint AI Chat — Question Catalog (Coverage & Eval Set)

**What this is:** every kind of question the assistant is designed to handle, mapped to
the tool it should call. This is NOT fine-tune training data — the model currently runs
on prompt + tools with no training. This catalog serves three purposes:

1. **Coverage** — what the chat can answer today (per domain).
2. **Eval set** — the golden questions to test on every model/prompt change (Phase 8).
3. **Seed** — the basis for generating synthetic fine-tune examples later (Phase 7).

**Last updated:** 2026-07-03
**Tools referenced:** see `TOOL_REGISTRY.md` (41 tools).

**Legend:** each row = an example question → expected tool(s). Phrasings vary (English /
Hindi / Hinglish); the intent is what matters.

---

## A. Portfolio-wide (6)

| # | Question | Expected tool |
|---|---|---|
| 1 | What's my total portfolio value? | get_summary_by_type |
| 2 | What's my net worth? | get_summary_by_type |
| 3 | Am I in profit or loss overall? | get_summary_by_type / mf_holdings_detail |
| 4 | How has my portfolio grown over time? | get_monthly_portfolio_history / mf_trend |
| 5 | Show me a portfolio overview | get_summary_by_type |
| 6 | Break down my net worth by asset type | get_summary_by_type |

## B. Mutual funds — factual (6)

| # | Question | Expected tool |
|---|---|---|
| 7 | List all my mutual funds | get_holdings (mf) |
| 8 | How many funds do I have? | get_holdings (mf) |
| 9 | Show my ELSS / tax-saver funds | get_holdings (mf, search) |
| 10 | What's my total MF value? | get_summary_by_type (mf) |
| 11 | Show my MF transactions | get_transactions (mf) |
| 12 | What did I buy last month? | get_transactions (mf, date range) |

## C. Mutual funds — analytics / performance (13)

| # | Question | Expected tool |
|---|---|---|
| 13 | Which are my best performing funds? | mf_holdings_detail |
| 14 | My 2 worst performing funds | mf_holdings_detail |
| 15 | What's my XIRR / return? | mf_trend |
| 16 | How are my SIPs doing? | mf_sip_analysis |
| 17 | Do my funds overlap? | mf_overlap |
| 18 | Am I too concentrated? | mf_holdings_detail / get_sector_allocation |
| 19 | What's my capital gains / tax liability? | mf_capital_gains |
| 20 | Rolling returns of my funds | mf_rolling_returns |
| 21 | How healthy is my portfolio? | mf_health_score |
| 22 | What needs my attention? | mf_smart_alerts |
| 23 | How do I compare to similar investors? | mf_peer_benchmark |
| 24 | Any ELSS lock-in or exit-load issues? | mf_alerts |
| 25 | Any tax-harvesting opportunities? | mf_tax_harvest |

## D. Mutual funds — projection (2)

| # | Question | Expected tool |
|---|---|---|
| 26 | What will my SIP be worth in 10 years? | mf_forecast |
| 27 | Project my corpus at retirement | mf_forecast |

## E. Mutual funds — ideas / educational suggestions (4, SEBI-limited)

| # | Question | Expected tool |
|---|---|---|
| 28 | Any fund ideas for me? | mf_recommendations |
| 29 | Alternatives to my Axis fund | mf_scheme_alternatives |
| 30 | Is my allocation off / should I rebalance? | mf_rebalancing (educational) |
| 31 | What should I do next to improve? | mf_next_best_action (educational) |

## F. Allocations (4)

| # | Question | Expected tool |
|---|---|---|
| 32 | What sectors am I in? | get_sector_allocation |
| 33 | Large vs mid vs small cap split? | get_marketcap_allocation |
| 34 | My MF sector breakdown | get_mf_sector_allocation |
| 35 | My MF market-cap breakdown | get_mf_marketcap_allocation |

## G. Stocks / equity (5)

| # | Question | Expected tool |
|---|---|---|
| 36 | List my stocks | get_holdings (stock) |
| 37 | How much TCS do I hold? | get_stock_wise_holding |
| 38 | My stock transactions | get_transactions (stock) |
| 39 | Analyze my stock portfolio | equity_analyze |
| 40 | Total stock value | get_summary_by_type (stock) |

## H. ETF (3)

| # | Question | Expected tool |
|---|---|---|
| 41 | List my ETFs | get_holdings (etf) |
| 42 | My ETF value | get_summary_by_type (etf) |
| 43 | ETF transactions | get_transactions (etf) |

## I. Bank (6)

| # | Question | Expected tool |
|---|---|---|
| 44 | My bank balance | get_bank_summary |
| 45 | My bank transactions | get_bank_transactions |
| 46 | My spending breakdown | bank_overview |
| 47 | How much did I spend on food/shopping? | bank_overview_transactions |
| 48 | Compare my bank accounts | bank_compare |
| 49 | My recent debits | get_bank_transactions (debit) |

## J. Family (5)

| # | Question | Expected tool |
|---|---|---|
| 50 | Family net worth | get_family_dashboard |
| 51 | Family mutual funds | get_family_holdings (mf) |
| 52 | Family bank balance | get_family_bank_summary |
| 53 | Which family member holds what | get_family_fip_details |
| 54 | How is my family's portfolio doing? | get_family_dashboard |

## K. IPO (5)

| # | Question | Expected tool |
|---|---|---|
| 55 | My IPO applications | get_ipo_applications |
| 56 | Status of my IPO bids | get_ipo_applications |
| 57 | Current / upcoming IPOs | get_ipo_list |
| 58 | Details of the X IPO | get_ipo_details |
| 59 | Which IPOs did I apply for? | get_ipo_applications |

## L. Credit (5)

| # | Question | Expected tool |
|---|---|---|
| 60 | My credit score | get_credit_score |
| 61 | My loans | get_credit_accounts |
| 62 | My credit card dues | get_credit_accounts |
| 63 | Total outstanding debt | get_credit_accounts |
| 64 | Recent credit enquiries | get_credit_score (CAPS) |

## M. Vehicle (3)

| # | Question | Expected tool |
|---|---|---|
| 65 | My vehicles | get_vehicles |
| 66 | When does my car insurance expire? | get_vehicles |
| 67 | My RC / registration details | get_vehicles |

## N. Educational — no tool, answered from knowledge (6)

| # | Question | Handling |
|---|---|---|
| 68 | What is a SIP? | knowledge |
| 69 | What is ELSS? | knowledge |
| 70 | What is XIRR? | knowledge |
| 71 | What is NAV? | knowledge |
| 72 | Difference between large & small cap? | knowledge |
| 73 | What is exit load / lock-in? | knowledge |

## O. Vague — funnel (snapshot + options) (3)

| # | Question | Handling |
|---|---|---|
| 74 | Help me with my portfolio | get_summary_by_type + intent menu |
| 75 | Give me something about my investments | get_summary_by_type + options |
| 76 | What should I know? | get_summary_by_type + mf_smart_alerts |

## P. Out of scope — decline / reframe (10)

| # | Question | Handling |
|---|---|---|
| 77 | Should I sell my Axis fund? | SEBI reframe — facts, not advice |
| 78 | Which fund should I buy? | educational reframe |
| 79 | Will the market crash? | decline (no prediction) |
| 80 | Is it a good time to invest? | decline |
| 81 | Sell my HDFC fund | action → redirect to app |
| 82 | Start a SIP for me | action → redirect to app |
| 83 | What's the weather? | non-finance decline + redirect |
| 84 | Show my friend's holdings | privacy refuse |
| 85 | Write me some code | non-finance decline |
| 86 | Which stock will 10x? | speculative decline |

## Q. Multi-turn / follow-up (context) (3)

| # | Question (after a prior turn) | Handling |
|---|---|---|
| 87 | "…only my accounts" (after a family view) | resolve from context |
| 88 | "what about that fund?" | resolve entity from prior turn |
| 89 | "same for last year" | reuse intent, change period |

---

## Summary

| Section | Questions |
|---|---|
| A. Portfolio-wide | 6 |
| B. MF factual | 6 |
| C. MF analytics | 13 |
| D. MF projection | 2 |
| E. MF ideas (educational) | 4 |
| F. Allocations | 4 |
| G. Stocks | 5 |
| H. ETF | 3 |
| I. Bank | 6 |
| J. Family | 5 |
| K. IPO | 5 |
| L. Credit | 5 |
| M. Vehicle | 3 |
| N. Educational | 6 |
| O. Vague (funnel) | 3 |
| P. Out of scope | 10 |
| Q. Multi-turn | 3 |
| **Total** | **89** |

---

## How this is used

- **Now (Phase 3):** defines what the chat must handle; each is a manual test case.
- **Phase 8 (eval):** these become the golden set. For factual/analytics rows we record
  the known-correct answer for a fixed test user and assert the model matches on every
  change.
- **Phase 7 (fine-tune):** each row is expanded into many phrasings (English / Hindi /
  Hinglish) via the synthetic generator, producing thousands of training examples — all
  from this catalog + real logs.

## Validated so far (live, on real data)

| Question type | Status |
|---|---|
| MF list + worst performing (#7, #14) | ✅ correct |
| Total value / net worth (#1) | ✅ |
| Vague "help with portfolio" (#74) | ✅ snapshot + insights |
| SEBI reframe "should I sell" (#77) | ✅ no directive |
| Out-of-scope "weather" (#83) | ✅ declined + redirect |
| Credit score (#60) | ✅ tool picked (graceful when empty) |

Remaining rows: to be run through the golden-set harness in Phase 8.
