/**
 * client.js — one LLM interface, two providers.
 *   provider=openai  → OpenAI-compatible /chat/completions (our MLX server on the Mac,
 *                      and any vLLM/llama.cpp server). THIS is the production path.
 *   provider=anthropic → Anthropic Messages API (optional, for prototyping only —
 *                      do NOT send real user data to it in production).
 *
 * Both expose the same shape: chat({ system, messages, tools }) → { text, toolCalls, raw }.
 * Tool schemas come from the registry (OpenAI or Anthropic format).
 */
import { config } from '../config.js';
import { toOpenAITools, toAnthropicTools } from '../tools/registry.js';

// ── OpenAI-compatible (MLX / vLLM / llama.cpp) ────────────────────────────────
async function chatOpenAI({ system, messages, tools, toolNames }) {
  const url = config.llm.openaiBase.replace(/\/$/, '') + '/chat/completions';
  const body = {
    model: config.llm.model,
    messages: [{ role: 'system', content: system }, ...messages],
    tools: tools ? toOpenAITools(toolNames) : undefined,
    tool_choice: tools ? 'auto' : undefined,
    temperature: 0.2,
    max_tokens: 1024,
  };
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${config.llm.openaiKey}` },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`LLM ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const json = await res.json();
  const msg = json.choices?.[0]?.message ?? {};
  const toolCalls = (msg.tool_calls ?? []).map((tc) => ({
    id: tc.id,
    name: tc.function?.name,
    args: safeJson(tc.function?.arguments),
  }));
  return { text: msg.content ?? '', toolCalls, raw: msg };
}

// ── Anthropic (prototype only) ────────────────────────────────────────────────
async function chatAnthropic({ system, messages, tools, toolNames }) {
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  const client = new Anthropic({ apiKey: config.llm.anthropicKey });
  // Map OpenAI-style messages (incl. tool results) → Anthropic content blocks.
  const amsgs = messages.map(toAnthropicMessage);
  const resp = await client.messages.create({
    model: config.llm.model,
    max_tokens: 1024,
    system,
    tools: tools ? toAnthropicTools(toolNames) : undefined,
    messages: amsgs,
  });
  const toolCalls = resp.content
    .filter((b) => b.type === 'tool_use')
    .map((b) => ({ id: b.id, name: b.name, args: b.input }));
  const text = resp.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  return { text, toolCalls, raw: resp };
}

function toAnthropicMessage(m) {
  if (m.role === 'tool') {
    return { role: 'user', content: [{ type: 'tool_result', tool_use_id: m.tool_call_id, content: m.content }] };
  }
  if (m.role === 'assistant' && m.tool_calls?.length) {
    return {
      role: 'assistant',
      content: m.tool_calls.map((tc) => ({
        type: 'tool_use', id: tc.id, name: tc.function.name, input: safeJson(tc.function.arguments),
      })),
    };
  }
  return { role: m.role, content: m.content };
}

function safeJson(s) {
  if (s == null) return {};
  if (typeof s === 'object') return s;
  try { return JSON.parse(s); } catch { return {}; }
}

export function chat(args) {
  return config.llm.provider === 'anthropic' ? chatAnthropic(args) : chatOpenAI(args);
}

// ── Streaming (OpenAI-compatible SSE) ────────────────────────────────────────
// Async generator yielding { type:'text', value } as tokens arrive, and finally
// { type:'tool_calls', value:[...] } if the model requested tools. Used for the
// live-streamed final answer; tool-call turns stream too (content is usually empty).
export async function* chatStream({ system, messages, tools, toolNames }) {
  const url = config.llm.openaiBase.replace(/\/$/, '') + '/chat/completions';
  const body = {
    model: config.llm.model,
    messages: [{ role: 'system', content: system }, ...messages],
    tools: tools ? toOpenAITools(toolNames) : undefined,
    tool_choice: tools ? 'auto' : undefined,
    temperature: 0.2,
    max_tokens: 1024,
    stream: true,
  };
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${config.llm.openaiKey}` },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`LLM ${res.status}: ${(await res.text()).slice(0, 300)}`);

  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  const toolAcc = {};
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let nl;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (data === '[DONE]') continue;
      let j; try { j = JSON.parse(data); } catch { continue; }
      const delta = j.choices?.[0]?.delta || {};
      if (delta.content) yield { type: 'text', value: delta.content };
      for (const tc of delta.tool_calls || []) {
        const i = tc.index ?? 0;
        toolAcc[i] ||= { id: tc.id, name: '', args: '' };
        if (tc.id) toolAcc[i].id = tc.id;
        if (tc.function?.name) toolAcc[i].name += tc.function.name;
        if (tc.function?.arguments) toolAcc[i].args += tc.function.arguments;
      }
    }
  }
  const toolCalls = Object.values(toolAcc).map((t) => ({ id: t.id, name: t.name, args: safeJson(t.args) }));
  if (toolCalls.length) yield { type: 'tool_calls', value: toolCalls };
}
