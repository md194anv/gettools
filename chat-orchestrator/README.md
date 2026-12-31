# Growmint Chat Orchestrator

Conversational assistant over Growmint Account-Aggregator data. The LLM identifies
what the user wants and calls existing SPs / analytics APIs — it never touches bulk
DB data. Only the small result of each tool call goes into the model.

```
User → Orchestrator (LLM + tool registry) → existing SPs / APIs → GROWMINT_MOBILE_V2
```

## Architecture

- **LLM** — self-hosted `gemma-4-12B-it` via MLX on the Mac Studio (M3 Ultra, .133),
  served OpenAI-compatible. Data never leaves the boundary (RBI-AA compliant).
- **Tools** — `src/tools/registry.js` maps intents → SPs (AA DB) and HTTP endpoints
  (growmint-aiml, bank_analyzer, stock-doctor). See `../TOOL_REGISTRY.md`.
- **Identity** — `src/identity/resolve.js` resolves user once (`sp_aa_resolve_client`)
  and injects it into every tool call. The model never handles IDs.
- **Loop** — `src/orchestrator.js`: message → LLM → tools → repeat → answer.

## Setup

```bash
cp .env.example .env      # fill AA_DB_PASSWORD; point OPENAI_BASE_URL at the Mac
npm install
```

## Run

```bash
npm run test:db     # prove DB + tools work, no LLM needed
npm run test:chat   # full end-to-end (needs MLX server up on the Mac)
npm start           # HTTP server on :8010
```

## Endpoints

| Method | Path | Purpose |
|---|---|---|
| GET | `/health` | liveness + DB ping |
| GET | `/tools` | the tool menu the LLM sees |
| POST | `/chat` | `{ identifier, message, history? }` → `{ answer, toolTrace }` |

## LLM backend (MLX on the Mac)

The model is served on the Mac Studio and exposed OpenAI-compatible:

```bash
# on the Mac (.133), inside ~/GROWMINT_CHAT
mlx_lm.server --model mlx-community/gemma-4-12B-it-8bit --host 0.0.0.0 --port 8080
```

Then set in `.env`:
```
LLM_PROVIDER=openai
OPENAI_BASE_URL=http://<your-llm-host>:8080/v1
LLM_MODEL=mlx-community/gemma-4-12B-it-8bit
```

Swapping to a fine-tuned adapter later = change `LLM_MODEL`, no code change.

## Security notes

- `identifier` must come from the authenticated session/JWT in production, not the
  request body.
- Consent is checked per user (`usp_GetUserConsentAndFIStatus`); family views must
  enforce each member's consent before including them.
- Recommendations/rebalancing tools are framed as educational only (SEBI).
