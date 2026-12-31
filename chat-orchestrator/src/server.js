/**
 * server.js — HTTP entry point for the chat orchestrator.
 *
 *   POST /chat   { identifier, message, history? }  → { answer, toolTrace }
 *   GET  /health                                    → liveness + DB ping
 *   GET  /tools                                     → the tool menu the LLM sees
 *
 * `identifier` is the authenticated user's id / PAN / mobile. In production this
 * comes from the session/JWT, NOT the request body — wire that in before launch.
 */
import express from 'express';
import cors from 'cors';
import { config } from './config.js';
import { ping } from './db/mssql.js';
import { resolveClient } from './identity/resolve.js';
import { runChat, runChatStream } from './orchestrator.js';
import { TOOLS } from './tools/registry.js';

const app = express();
app.use(cors());
app.use(express.json());

app.get('/health', async (_req, res) => {
  let db = false;
  try { db = await ping(); } catch { db = false; }
  res.json({ status: 'ok', service: 'growmint-chat', db, provider: config.llm.provider, model: config.llm.model });
});

app.get('/tools', (_req, res) => {
  res.json(TOOLS.map((t) => ({ name: t.name, description: t.description, input: t.input })));
});

app.post('/chat', async (req, res) => {
  try {
    const { identifier, message, history = [] } = req.body ?? {};
    if (!identifier || !message) return res.status(400).json({ error: 'identifier and message are required' });

    const ctx = await resolveClient(identifier);
    if (!ctx) return res.status(404).json({ error: 'client not found / not resolvable' });

    const out = await runChat({ ctx, message, history });
    res.json({ user: ctx.name, ...out });
  } catch (e) {
    console.error('[/chat] error', e);
    res.status(500).json({ error: String(e.message || e) });
  }
});

// Streaming chat over Server-Sent Events. Client reads events:
//   {type:'user',name} {type:'status',tool} {type:'token',text} {type:'done',toolTrace} {type:'error'}
app.post('/chat/stream', async (req, res) => {
  const { identifier, message, history = [] } = req.body ?? {};
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  const send = (obj) => res.write(`data: ${JSON.stringify(obj)}\n\n`);
  try {
    if (!identifier || !message) { send({ type: 'error', error: 'identifier and message are required' }); return res.end(); }
    const ctx = await resolveClient(identifier);
    if (!ctx) { send({ type: 'error', error: 'client not found' }); return res.end(); }
    send({ type: 'user', name: ctx.name });
    await runChatStream({ ctx, message, history, onEvent: send });
  } catch (e) {
    send({ type: 'error', error: String(e.message || e) });
  }
  res.end();
});

app.listen(config.port, () => {
  console.log(`growmint-chat orchestrator on :${config.port} (LLM=${config.llm.provider}/${config.llm.model})`);
});
