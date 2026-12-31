# Growmint AI Chat — Design Document

**Product:** Conversational assistant over Account Aggregator (AA) linked data — stocks, ETFs, mutual funds, bank accounts, for the user and their family.
**Goal:** A genuinely great chat experience — users ask natural-language questions about holdings, analysis, forecasting, and (educational) recommendations across all linked accounts, and get fast, accurate, trustworthy, personalized answers.
**Status:** Draft v2
**Owner:** Parth
**Last updated:** 2026-07-02

---

## 1. Executive Summary

The assistant is **not** a trained-from-scratch language model. It is an orchestration layer that combines three separate "brains":

1. **A language model** (rented first, self-hosted later) — handles conversation and decides which internal function to call. It never stores or memorizes financial facts.
2. **Your data + analytics services** — the single source of truth for all values and computed insights. This is the product moat.
3. **Numeric ML models** — small, cheap, tabular models for forecasting, classification, and scoring, trained on your own data.

Retrieval is primarily **tool-calling / text-to-SQL over structured data**, not naive vector search. Vector search is used only for a small slice of unstructured text (fund factsheets, scheme documents).

Because of RBI Account Aggregator consent rules and data-localization concerns, the production language model is **self-hosted open-weights** (e.g. Qwen2.5 / Llama 3.x). External APIs are used only for prototyping, before real user data flows through the system.

**A great chat is not just correct answers.** It is fast, grounded, easy to trust, speaks the user's language, recovers gracefully when data is missing, remembers context, and proactively helps. Sections 7–16 and 19 cover that experience layer in depth.

---

## 2. Core Principles

| Principle | Meaning |
|---|---|
| LLM never holds facts | All values (holdings, balances, NAV) come from the database at query time, never from model weights. Eliminates hallucinated numbers. |
| Match retrieval to data shape | Structured data → query it (SQL/tools). Unstructured text → embed and search it. Do not embed a portfolio. |
| Three separate brains | Language, data/analytics, and numeric ML are decoupled. Each can be built, tested, and swapped independently. |
| Compliance drives hosting | Financial + family data must not leave the trust boundary. This forces self-hosting, not model quality. |
| Recommendations stay educational | Directive buy/sell advice is SEBI RIA territory. v1 states facts, not directives. |
| Ground every number | Every figure shown is traceable to a query + an "as of" timestamp. Never guess a value. |
| Fast feels smart | Stream tokens, run tools in parallel, cache. Perceived speed drives trust as much as accuracy. |
| Ship fast, harden later | Prototype on best model (API). Swap to compliant self-hosted model before production data flows. Same interface both sides. |

---

## 3. Regulatory Constraints

Design inputs, not afterthoughts.

1. **Consent-bound usage.** AA data may only be used for the purpose the user consented to (the FIU purpose). "AI analysis of holdings" must be explicitly included in the consent artifact.
2. **Data localization / boundary.** Raw holdings must not be sent to an external LLM API in production. This forces self-hosting the orchestrator model.
3. **Investment advice boundary (SEBI).** Rebalance / buy / sell directives require an RIA license. v1 recommendations are framed as factual, educational observations, never directives.
4. **Family data boundaries.** A family member's data is only visible if that member has actively consented. Consent can be partial or revoked; the chat must respect this per query.
5. **Audit + explainability.** Every answer that states a number should be traceable to the query and computation that produced it. Log tool calls and their inputs/outputs.

---

## 4. Overall Architecture

```
                     +--------------------------+
                     |        User (chat)       |
                     +------------+-------------+
                                  |
                     +------------v-------------+
                     |     Orchestrator LLM     |
                     |  (rent -> self-host swap)|
                     |  - conversation          |
                     |  - function/tool calling |
                     |  - answer composition    |
                     +---+--------+--------+-----+
                         |        |        |
          +--------------+        |        +--------------+
          |                       |                       |
  +-------v--------+   +----------v--------+   +----------v---------+
  | Data/Tools API |   | Analytics + ML    |   | Vector RAG (docs)  |
  | source of truth|   | allocation, over- |   | fund factsheets,   |
  | get_holdings() |   | lap, concentration|   | scheme T&C, defs   |
  | get_txns()     |   | XIRR, risk score, |   | embed + search     |
  | get_balances() |   | forecast, classify|   | prose              |
  | (self + family)|   +----------+--------+   +--------------------+
  +-------+--------+              |
          |                      |
  +-------v----------------------v----------+
  |            AA Data Store                 |
  | stocks / ETF / MF / bank (self + family) |
  +------------------------------------------+
```

**Cross-cutting layers:** authentication + consent enforcement, audit logging, conversation + memory store, guardrails (SEBI-safe framing, PII), localization, observability, evaluation.

---

## 5. Retrieval Strategy — Modern RAG

Naive vector-chunk RAG is the wrong tool for structured financial data. The retrieval design is a **hybrid**:

| Query type | Example | Method | Share |
|---|---|---|---|
| Structured (values, holdings) | "Tech exposure across family?" | Tool-calling / text-to-SQL | ~90% |
| Unstructured (rules, defs) | "Exit load on this fund?" | Vector RAG over documents | ~10% |

Why tool-calling over vector RAG for holdings:
- Exact numbers, no embedding fuzziness.
- No hallucinated values — figures come from SQL, not the model.
- Naturally handles filters (family, sector, date range, asset class).

Advanced retrieval to layer on as scope grows:
- **Agentic retrieval** — LLM loops: fetch, inspect, fetch more, then answer. For comparative/analytical queries.
- **Long-context** — a single user's whole portfolio often fits in context. Sometimes load it all and skip retrieval.
- **Memory** — persist user goals and risk tolerance across sessions for personalization.

---

## 6. Example Query Flow

```
User: "How much tech exposure do we have across the family?"

1. Orchestrator LLM parses intent.
2. Emits tool call: get_holdings(entity="family",
                                 filters={sector:"tech"})
3. Data API runs SQL over AA store (self + consented family).
4. Returns structured JSON: positions, values, weights.
5. LLM optionally calls: compute_analytics(type="concentration")
6. Analytics returns: total tech %, top contributors, overlap.
7. LLM composes natural-language answer from the numbers.
8. Answer + chart + follow-up chips returned. Tool calls logged.

Result: "Your family has 34% in technology, concentrated in 3
stocks across 4 funds. TCS appears in both Fund A and Fund B
(hidden overlap). [chart]  As of 2 Jul 2026."
```

The LLM never sees or invents the raw values until the data layer supplies them.

---

## 7. Conversation Experience (UX)

The single biggest lever on "is this chat good." Requirements:

- **Streaming responses.** Stream tokens as they generate. User sees motion within ~500 ms. Show a status line while tools run ("Checking your family holdings…").
- **Multi-turn memory.** "What about only my accounts?" must resolve against the previous turn. Keep conversation state; resolve pronouns and follow-ups.
- **Clarify when ambiguous, don't guess.** "How am I doing?" → ask "Over what period — this month, this year, since you started?" One short clarifying question beats a wrong answer.
- **Follow-up suggestion chips.** After each answer, offer 2–3 tappable next questions ("Show as chart", "Compare with last year", "Only equity"). Lowers typing friction, teaches capability.
- **Progressive disclosure.** Short answer first, "show details" expands. Don't wall-of-text.
- **Fast recovery.** If the user rephrases, don't restart from zero — keep context.
- **Empty/first-run state.** New user with little data sees suggested starter questions, not a blank box.
- **Undo-friendly.** Easy to go back, re-ask, or correct a misunderstanding.

---

## 8. Response Design & Rich Output

Text alone is weak for finance. Answers should mix modalities:

| Element | When to use |
|---|---|
| Short natural-language summary | Always — lead with the answer in one or two sentences. |
| Number with "as of" date | Any value. Trust requires a timestamp. |
| Tables | Holdings lists, per-fund breakdowns, comparisons. |
| Charts | Allocation (pie/donut), trend (line), comparison (bar). Return a chart spec the client renders. |
| Highlight / callout | Key insight ("hidden overlap", "high concentration"). |
| Citations / source | "From your HDFC statement", "NAV as of 1 Jul". |
| Follow-up chips | 2–3 next actions. |

Design rule: **the answer sentence first, supporting detail below.** Charts and tables support the sentence; they don't replace it.

---

## 9. Context & Memory

Two layers, kept separate:

- **Short-term (conversation).** Current session turns. Resolves "that fund", "only mine", "same for last year". Bounded window; summarize older turns if long.
- **Long-term (user profile / memory).** Persistent across sessions: goals (retirement, house), risk tolerance, preferences (default period, favorite view, language), recurring questions. Used to personalize and to pre-fill context.

Rules:
- Memory stores **preferences and goals**, never raw holdings (those are always live-queried).
- Memory is per-user, consent-scoped, editable and deletable by the user (privacy + DPDP compliance).
- Surface memory transparently: "I'm tracking your goal of ₹2 Cr by 2040 — want to update it?"

---

## 10. Trust, Grounding & Citations

Finance chat lives or dies on trust. A wrong number once = user never trusts it again.

- **Every number is grounded.** It comes from a tool call, tagged with source and "as of" timestamp. If the data layer can't supply it, the assistant says so — it never estimates a holding value.
- **Show the working when asked.** "How did you get 34%?" → break down the calculation.
- **Distinguish fact vs. projection.** Live values are facts; forecasts are clearly labeled estimates with assumptions.
- **Confidence + freshness.** Flag stale data ("your ICICI account last synced 3 days ago").
- **No silent gaps.** If one family member's data is missing/unconsented, say the number excludes them — don't quietly under-report.

---

## 11. Latency & Performance

Perceived speed ≈ perceived intelligence. Targets:

| Stage | Target |
|---|---|
| First visible token / status | < 500 ms |
| Simple factual answer (1 tool call) | < 2 s |
| Analytical answer (multi-tool) | < 5 s, with streamed progress |

Techniques:
- **Stream** everything; never make the user stare at a blank screen.
- **Parallel tool calls** when independent (holdings + balances at once).
- **Cache** hot reads (today's holdings snapshot) with short TTL; cache analytics results.
- **Precompute** heavy analytics (concentration, XIRR) on data sync, not at query time.
- **Small model for routing, big model for hard answers** — optional tiering to cut cost + latency.

---

## 12. Localization & Language

Indian users, Indian finance. Non-negotiable for "very good":

- **Multilingual.** English first; add Hindi, then major regional languages (Tamil, Telugu, Marathi, Gujarati, Bengali, etc.). Users often mix languages (Hinglish) — handle code-switching.
- **Indian number format.** Lakh / crore, not million/billion. ₹1,23,45,678 grouping. "34 lakh", "2.5 Cr".
- **Currency + locale.** ₹ symbol, DD-MMM-YYYY dates, IST timezone.
- **Domain vocabulary.** SIP, ELSS, NAV, folio, XIRR, STP, SWP, demat, NFO — understood and used correctly.
- **Tone.** Clear, friendly, respectful. Avoid jargon unless the user uses it; explain on request.

---

## 13. Safety & Guardrails

- **SEBI-safe framing filter.** Post-process to strip directive advice; keep educational observations. "Two funds overlap 40%" ✓; "sell Fund X" ✗.
- **PII handling.** Mask account numbers in output; never log full PII in plaintext; redact in traces.
- **Out-of-scope refusal.** Politely decline non-finance or unanswerable-from-data questions; offer what it *can* do.
- **Prompt-injection defense.** Treat document/text content (factsheets) as untrusted; never let it override system instructions or trigger tool calls.
- **Hallucination guard.** If a needed number wasn't returned by a tool, refuse to state it. Answer-grounding check before send.
- **Family boundary enforcement.** Never reveal a family member's data without active consent, even if asked directly.
- **Rate limiting + abuse controls.** Per-user query limits; detect scraping patterns.

---

## 14. Error Handling & Graceful Degradation

Real data is messy. The chat must degrade gracefully, never break:

| Situation | Behavior |
|---|---|
| Data source not synced / stale | Answer with what's available + flag staleness + offer to re-sync. |
| Partial family consent | Answer for consented members; state who is excluded. |
| Tool call fails / times out | Retry once; if still failing, say so plainly, don't fabricate. |
| Ambiguous question | Ask one clarifying question. |
| No data for the question | "You don't have any ETFs linked yet" — not an error, a helpful state. |
| Model unsure | Say so and offer to show raw data instead of guessing. |

Principle: **an honest "I can't get that right now" beats a confident wrong answer.**

---

## 15. Proactive & Personalized Experience

Move from reactive Q&A to a helpful companion:

- **Suggested questions** on open, tuned to the user's portfolio ("Your tech exposure rose this month — see why?").
- **Insights / nudges.** Concentration risk, idle cash, SIP due, goal drift, expense spikes — surfaced (not as advice; as observations).
- **Personalized defaults.** Remember preferred period, view, language.
- **Summaries.** "Your month in review" — opt-in digest.
- **Learning from feedback.** Thumbs up/down refines future responses.

All within SEBI-safe (observational, not directive) and consent boundaries.

---

## 16. Security & Access Control

- **Auth on every query.** Verify the requesting user; scope all data access to their identity + consented family.
- **Consent check per request**, not just at link time (consent can be revoked).
- **Least privilege.** The data API exposes only what the chat needs; no raw table access from the LLM layer.
- **Full audit trail.** Who asked what, which tools ran, what was returned.
- **Encryption** at rest and in transit; secrets in a vault.
- **Right to delete.** User can wipe conversation history + memory (DPDP).

---

## 17. Model Selection

### 17.1 Options compared

| Option | Data leaves? | Cost | Quality | Verdict |
|---|---|---|---|---|
| External API (Claude, etc.) | Yes | Per-token | Best | Prototype only |
| Self-hosted open (Qwen2.5, Llama 3.x) | No | Fixed GPU | Very good | Production choice |
| Train own LLM from scratch | No | Millions | Worse | Never |

### 17.2 Recommendation
- Prototype on an external API to build and validate the function-calling interface fast.
- Swap to a self-hosted open model before real user data flows. The tool interface is identical, so the swap is configuration, not a rewrite.

### 17.3 Self-hosted candidates

| Model | Size | Strengths | Hardware (rough) |
|---|---|---|---|
| Qwen2.5-Instruct | 14B / 32B | Strong tool-calling, structured output | 14B: 1×24GB; 32B: 1× A100/H100 or 2×24GB |
| Llama 3.1 / 3.3 Instruct | 8B / 70B | Broad ecosystem, reliable | 8B: 1×24GB; 70B: 2× A100/H100 |

Start with a mid-size model (14B–32B). Serve with **vLLM** for throughput and an OpenAI-compatible function-calling API (eases the swap). For multilingual strength, Qwen and Llama both handle Hindi/Hinglish reasonably; evaluate on your own test set.

### 17.4 Fine-tuning — later, not v1
- Use **LoRA** (cheap: hundreds of dollars, hours) to teach Indian-finance vocabulary, your app's phrasing, answer format, and Hinglish handling.
- Fine-tune tone and tool-calling reliability, never holdings facts.
- Requires real chat logs as training data → Phase 3+.

---

## 18. Numeric ML — the real "own models"

Small, tabular, CPU-friendly models trained on your own data.

| Capability | Approach | Notes |
|---|---|---|
| Portfolio analytics | Math / statistics (not ML) | Allocation %, MF overlap, concentration (Herfindahl), XIRR, risk score. Highest leverage, build first. |
| Forecasting | Time-series models | SIP projection, goal probability, Monte Carlo corpus. Runs on CPU. |
| Classification | Small supervised model | Categorize transactions, tag spending, flag unusual activity. |
| Recommendation | Rules first, ML ranking later | Rebalance / tax-save hints. Educational framing only (SEBI). |

Key insight: much of the "analysis" value is deterministic math, not ML. Build the math layer first.

---

## 19. Evaluation & Quality Loop

Cannot ship "very good" without measuring it.

- **Golden eval set.** A fixed list of real user questions with known-correct answers. Run on every model/prompt change. Track accuracy, especially on numbers.
- **Hallucination checks.** Automated check that every stated number maps to a tool output.
- **In-product feedback.** Thumbs up/down + optional reason on each answer.
- **Human review** of a sample of real conversations weekly.
- **Latency + cost dashboards.**
- **A/B testing** for prompt / model / UX changes.
- **Regression guard.** New model must beat old on the golden set before promotion.

---

## 20. Roadmap

### Phase 0 — Data + Tools Layer (no AI)
- Clean query API over AA data: `get_holdings()`, `get_transactions()`, `get_balances()` with entity/family/asset-class/date filters + consent enforcement.
- Analytics service (pure math): allocation, MF overlap, concentration, XIRR, risk score. Precompute on sync.
- **Delivers ~60% of value with zero AI. Build first.**

### Phase 1 — Holdings Q&A + Core Chat UX
- Orchestrator LLM + function calling over Phase 0 tools.
- Streaming, follow-up chips, clarifying questions, "as of" grounding, Indian number format.
- Prototype on API; validate interface + eval set.

### Phase 2 — Analysis & Insights + Rich Output
- LLM narrates analytics. Charts, tables, callouts.
- Trust layer: citations, show-the-working, staleness flags.

### Phase 3 — Forecasting + Personalization + Self-host
- Time-series ML: projections, goal probability, Monte Carlo.
- Long-term memory (goals, preferences), proactive insights.
- Swap orchestrator to self-hosted open model. Begin collecting logs.
- Add Hindi / Hinglish.

### Phase 4 — Recommendations (careful) + Fine-tune
- Rules-based, educational, SEBI-safe. ML ranking later.
- LoRA fine-tune on collected logs for domain tone + Hinglish + tool reliability.
- Regional languages.

---

## 21. Infrastructure Notes

- **Serving:** vLLM (OpenAI-compatible endpoint, high throughput, function-calling).
- **GPU sizing:** start 1×24GB (14B) or 1× A100/H100-class (32B). Scale by concurrency.
- **Data store:** existing AA store; add read-optimized query API + analytics service + precompute jobs.
- **Vector store:** only for unstructured docs — pgvector or lightweight vector DB. Keep small.
- **Conversation + memory store:** per-user, consent-scoped, deletable.
- **Caching:** hot holdings snapshot + analytics results, short TTL.
- **Observability:** log every tool call (inputs/outputs), latency, answer; dashboards.
- **Guardrails:** consent enforcement, SEBI framing filter, PII redaction, grounding checks, prompt-injection defense.

---

## 22. Key Decisions & Open Questions

- Confirm consent artifact includes "AI analysis of holdings."
- Confirm SEBI stance on recommendation framing with legal before Phase 4.
- Choose specific self-hosted model + GPU budget before Phase 3.
- Decide vector store technology (pgvector likely).
- Decide chart rendering (client-side spec vs. server-rendered images).
- Language priority order after Hindi.
- Build the golden eval set early — it gates every model change.

---

## 23. Mental Model — one-liner reference

```
LLM       = language + orchestration (rent, then self-host).
            NEVER holds facts.
Your DB   = truth for holdings/values. Always fresh, "as of" tagged.
Your ML   = numbers: analytics, forecast, classify, score.
            Your moat. Tabular. Cheap.
Retrieval = tool-calling/SQL for structured (main);
            vector RAG for docs (small).
Chat UX   = stream, ground, clarify, chips, charts, memory,
            local language. This is what users feel.
Fine-tune = polish tone/terms later, from real logs. Not v1.
Trust     = every number sourced + timed. One wrong = lost user.
```
