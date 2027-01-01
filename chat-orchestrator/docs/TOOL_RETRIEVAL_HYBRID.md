# Hybrid tool retrieval (faster + more accurate shortlist)

The orchestrator sends the LLM only the tools retrieved for the current message
(`selectToolNames` in `src/tools/registry.js`). Sending all 41 JSON schemas was
the main prefill-latency cost and encouraged wrong picks.

The old selector was a substring keyword match over tool name + description and
always appended 7 "core" tools (~11–13 schemas). The new selector is a
**dependency-free hybrid** in [`src/tools/retrieval.js`](../src/tools/retrieval.js).

## How it works

Three lexical signals are fused with **Reciprocal Rank Fusion (RRF)**:

1. **Tool-document BM25** — tool name (weighted ~3×) + description.
2. **Labeled-example vote** — BM25 over the ~14k labeled questions in
   `training/output/questions.jsonl`; the 25 nearest examples vote for their
   labeled tool, weighted by score. Examples labeled
   `NONE / REFRAME / REDIRECT / DECLINE / FUNNEL / CONTEXT / REFUSE` vote for a
   special no-tool bucket.
3. **Curated phrase aliases** — high-precision English + Hinglish intents
   (credit score/CIBIL, vehicles/gaadi, IPO, sector, bank transactions, …),
   including the known tool-confusion pairs from `eval_result.txt`.

The registry builds the tool docs from its own `TOOLS` array and lazily loads and
indexes the JSONL on the first selection call, so importing the registry for
schema conversion stays cheap.

## Measured result (held-out 20%, `id % 5 === 0`)

2,562 questions whose label is a registry tool; 321 non-tool intents.

| Selector | hit@1 | hit@3 | **hit@5** | hit@8 | MRR | avg tools | schema chars |
|---|---:|---:|---:|---:|---:|---:|---:|
| Old keyword + core | – | – | 0.971 (within ~11.4) | – | – | 11.4 | 2,433 |
| **Hybrid RRF** | 0.703 | 0.987 | **0.995** | 0.996 | 0.840 | **5.0** | **914** |

The tool-description BM25 channel alone is weak on noisy/Hinglish wording
(hit@5 ≈ 0.67); the labeled-example vote supplies the paraphrase coverage and
the aliases supply deterministic guardrails and top-1 precision.

Run the same evaluation on a machine with Node 18+:

```bash
npm run eval:retrieval
# or: node scripts/eval_retrieval.js
```

It writes `training/output/retrieval_eval.json`. The script reads the registry
as text, so it does **not** need the `mssql`/`express` dependencies or a DB.

## Configuration

* `TOOL_SHORTLIST_K` — override the number of tools sent to the LLM (default 5).
* The retriever's weights (`exampleNeighbours=25`, `exampleWeight=1.2`,
  `rrfK=60`, alias boosts) are constants in `createRetriever` in
  `src/tools/retrieval.js`.

## Why this also speeds up answers

* ~2.7× fewer schema tokens on every tool-calling request → smaller prefill,
  faster time-to-first-token on the self-hosted model.
* Better top-1 ranking means fewer wrong tool rounds (each round is an LLM call
  plus an SP/HTTP execution).

## Optional next speed/accuracy layers (not enabled yet)

These match the architecture in the original full repo and can be added without
changing the registry contract:

1. **Confidence-gated fast path** — for the ~15 no-argument tools
   (`get_vehicles`, `get_credit_score`, `get_sector_allocation`,
   `get_marketcap_allocation`, `get_bank_summary`, …), when the alias/top-1
   margin is very high, execute the tool directly and use the LLM only for the
   final answer, skipping one selection round-trip. Validate on
   `eval_retrieval` + `eval_tools` before enabling.
2. **Small selection model** — point tool selection at the E2B/E4B model on its
   own port and reserve the 12B model for the final answer (the `2models`
   branch design). Add `TOOL_MODEL` / `TOOL_OPENAI_BASE_URL` in `config.js` and
   use it for the first tool-selection call.
3. **Semantic channel** — add bge-m3 embeddings (local
   `@huggingface/transformers` or an embedding endpoint) + a vector index over
   the labeled questions, fused with the lexical channels. This improves
   robustness to genuinely unseen phrasing; the lexical hybrid already covers
   the generated/noisy/Hinglish distribution well.
4. **Learned no-tool gate** — the current vote-only no-tool rule is conservative;
   the production version should use the labeled `NONE/REFRAME/...` classes in a
   calibrated classifier (or the vector vote probability threshold) rather than
   the simple score comparison.
