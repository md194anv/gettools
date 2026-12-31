# Growmint AI Chat — Development Roadmap

**Purpose:** the build plan. Concrete engineering steps, in order, with status. Review
and adjust priorities here.

**Last updated:** 2026-07-02
**Related:** [AI_CHAT_DESIGN.md](AI_CHAT_DESIGN.md) · [TOOL_REGISTRY.md](TOOL_REGISTRY.md) · [CHAT_SCOPE.md](CHAT_SCOPE.md)

**Legend:** ✅ done · 🔄 in progress · ⬜ todo

---

## Infrastructure snapshot

| Piece | Where | Status |
|---|---|---|
| AA data + 60 SPs | `GROWMINT_MOBILE_V2` @ <your-db-host> | ✅ exists |
| MF analytics API (18 endpoints) | growmint-aiml (:8002) | ✅ exists |
| Bank / equity APIs | bank_analyzer, stock-doctor | ✅ exists |
| LLM host | Mac Studio M3 Ultra, 256GB @ .133 | ✅ provisioned |
| Model | `mlx-community/gemma-4-12B-it-8bit` | 🔄 downloading |
| Orchestrator | `chat-orchestrator/` (Node) | ✅ scaffold, DB-validated |

---

## Phase 0 — Foundations ✅ (done)

- ✅ DB analyzed (86 tables, 60 SPs, sp_aa_* AI procs)
- ✅ Tool Registry drafted (`TOOL_REGISTRY.md`)
- ✅ Design + Scope docs
- ✅ Mac provisioned: uv, Python 3.11, MLX (`mlx_lm.server`, `mlx_lm.lora`, `mlx_lm.fuse`)
- ✅ Orchestrator scaffold: DB pool, 18-tool registry, executors, identity resolve, LLM
  client (MLX + Anthropic), system prompt, chat loop, HTTP server, test scripts
- ✅ Validated against REAL data (UCC361/UCC391): identity, summary, holdings,
  transactions, sector, bank
- ✅ Fixed type-vocab (`mf/stock/etf/bank/all`)

---

## Phase 1 — Live LLM end-to-end ✅ (done)

Goal: a real Gemma-powered answer on real data.

- ✅ Gemma downloaded (12GB, mlx-community/gemma-4-12B-it-8bit)
- ✅ **Server: `mlx_vlm.server` (NOT `mlx_lm.server` — gemma4_unified is a VLM arch)**
  on the Mac, OpenAI-compatible :8080, 42 tok/s, 12.8GB peak. Reachable across LAN.
- ✅ Perfect Hinglish generation confirmed
- ✅ **Tool-calling confirmed** — Gemma 4 emits correct OpenAI function-calls
- ✅ Orchestrator wired (`.env` → openai provider, Mac :8080)
- ✅ **Full end-to-end validated:** "list all MF + 2 worst performing" for UCC391 →
  Gemma called get_holdings + mf_holdings_detail → correct grounded Hinglish/English
  answer, Indian formatting, "as of" date, zero hallucination.

**Milestone: ✅ chatbot answers real questions from real data, fully local.**

**Serving command (on the Mac):**
```
cd ~/GROWMINT_CHAT
.venv/bin/mlx_vlm.server --model mlx-community/gemma-4-12B-it-8bit --host 0.0.0.0 --port 8080
```
Fine-tune later: `mlx_vlm.server --adapter-path <lora>` (swap = config, no code change).

---

## Phase 2 — Complete the tool registry 🔄 (mostly done — 31 tools)

Goal: cover every question type; sharpen selection.

- ✅ Add `mf_holdings_detail` — per-fund current/invested/PnL. **Tested live: answered
  "list all MF + 2 least performing" for UCC391 correctly (Axis Silver FoF −12.9%).**
- ✅ Add remaining MF analytics: rolling-returns, next-best-action, recommendations,
  peer-benchmark, rebalancing, tax-harvest, scheme-alternatives
- ✅ Add bank_analyzer HTTP tools (overview, overview-transactions, compare) — keyed by mobile
- ✅ Add equity stock-doctor tool (`/analyze`)
- ✅ Add more SP tools: stock-wise, txn-summary, monthly-history, MF sector/marketcap
- ✅ growmint-aiml service confirmed running (:8003), analytics endpoints reachable
- ⬜ Add family tools (dashboard, holdings, bank) + family-id resolution (deferred → Phase 4)
- ⬜ Add IPO tools
- 🔄 Sharpen tool descriptions (ongoing; drives correct picking)
- ⬜ `GET /tools` review pass against `TOOL_REGISTRY.md`

**Milestone: full coverage — MF ✅, equity ✅, bank ✅, ETF ✅ (via holdings); family + IPO pending.**

**Note:** `mf_holdings_detail` shows 13 analyzed MF vs 15 in `get_holdings` — 2 excluded
(closed/value-only). Reconcile counts before showing both in one answer.

---

## Phase 3 — Chat quality (the "no-1" layer) ⬜

Goal: how it feels. Implements `CHAT_SCOPE.md`.

- ⬜ Upgrade system prompt with full scope rules (in/out-of-scope, SEBI reframe, refusals)
- ⬜ Cross-class vs within-class ambiguity handling (snapshot + intent-class menu)
- ⬜ Dynamic follow-up chips (generated from user's actual holdings)
- ⬜ Streaming responses (token stream + tool-status line)
- ⬜ Grounding: "as of" dates, source tags, staleness flags, no-guess enforcement
- ⬜ Indian formatting (₹, lakh/crore, DD-MMM-YYYY)
- ⬜ Multi-turn context (resolve "that fund", "only mine")
- ⬜ Graceful degradation (no data, tool fail, partial consent)

**Milestone: chat feels helpful, grounded, never a dead-end.**

---

## Phase 4 — Identity, consent & security ⬜

Goal: production-safe.

- ⬜ Take `identifier` from authenticated session/JWT, not request body
- ⬜ Enforce consent per request (`usp_GetUserConsentAndFIStatus`) — caveat/refuse on gaps
- ⬜ Family consent boundaries (only consented members)
- ⬜ Audit log: who asked what, tools run, results
- ⬜ PII masking in output + logs
- ⬜ Rate limiting

**Milestone: safe to point at real users.**

---

## Phase 5 — Conversation store & logging ⬜

Goal: persistence + the fine-tune data asset.

- ⬜ Conversation + memory tables (per-user, consent-scoped, deletable)
- ⬜ Long-term memory (goals, risk profile, preferences)
- ⬜ Log every turn (message, tool calls, results, answer, thumbs) — scrubbed
- ⬜ In-product feedback (👍/👎)

**Milestone: logs accumulating for later fine-tune.**

---

## Phase 6 — Numeric ML (parallel, CPU) ⬜

Goal: the "own models" — trains on this PC, no GPU.

- ⬜ Forecasting refinement (goal probability, corpus) — validate existing Monte-Carlo
- ⬜ Transaction classification / spend tagging model
- ⬜ Risk / concentration scoring
- ⬜ Serve as tools the orchestrator can call

**Milestone: proprietary analytics beyond the existing engine.**

---

## Phase 7 — LLM fine-tune (LoRA on the Mac) ⬜

Goal: sharpen tone, Hinglish, tool-calling. Only after logs exist.

- ⬜ Build data pipeline: synthetic generator + real-log scrub/anonymize + eval split
- ⬜ Curate 1–5k clean examples
- ⬜ LoRA via `mlx_lm.lora` on the Mac Studio
- ⬜ Fuse / serve adapter (`mlx_lm.server --adapter-path`) — swap = config, no code change
- ⬜ Must beat base on golden set before promotion

**Milestone: domain-tuned model, still fully local.**

---

## Phase 8 — Evaluation ⬜

Goal: measure "no-1", gate every change.

- ⬜ Golden eval set (real questions + known-correct answers)
- ⬜ Hallucination check (every number maps to a tool output)
- ⬜ Latency + cost dashboards
- ⬜ Regression gate on model/prompt changes

**Milestone: quality is measured, not vibes.**

---

## Phase 9 — Productionize ⬜

- ⬜ Deploy orchestrator (where: Mac / existing server / container)
- ⬜ `mlx_lm.server` as a managed service (launchd) with health checks
- ⬜ Frontend chat UI integration
- ⬜ Load test, failover, monitoring

**Milestone: live to users.**

---

## Critical path (fastest to a usable chat)

```
Phase 1 (LLM live)  →  Phase 2 (tools)  →  Phase 3 (quality)  →  Phase 4 (security)  →  ship v1
Phases 5–8 run alongside; Phase 7 (fine-tune) only after Phase 5 logs accumulate.
```

## Open decisions

- Where does the orchestrator run in prod — on the Mac, or a separate Node host?
- Gemma 4 vs Qwen2.5 — confirm after Phase 1 tool-calling test on real schema.
- Chart rendering: client-side spec vs server images.
- Frontend: new chat UI or embed in existing app?
