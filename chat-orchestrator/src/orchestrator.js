/**
 * orchestrator.js — the chat loop.
 *
 *   user message
 *     → LLM (with tool schemas)
 *     → if it asks for tools: execute them (real SPs/APIs), feed results back
 *     → repeat until the LLM returns a final text answer
 *
 * Identity is resolved ONCE up front and injected as ctx into every tool call.
 * The model never sees the DB, SP names, or IDs. Every tool call is logged
 * (audit + future fine-tune data).
 */
import { chat, chatStream } from './llm/client.js';
import { buildSystemPrompt } from './llm/systemPrompt.js';
import { executeTool } from './tools/executors.js';
import { selectToolNames } from './tools/registry.js';

const MAX_TOOL_ROUNDS = 5; // safety cap on tool-call loops per user turn

/**
 * @param {object} p
 * @param {object} p.ctx        resolved identity { userId, clientId, name, ... }
 * @param {string} p.message    the user's message
 * @param {Array}  p.history    prior [{role, content}] turns (optional)
 * @returns {Promise<{answer:string, toolTrace:Array, rounds:number}>}
 */
export async function runChat({ ctx, message, history = [] }) {
  const system = buildSystemPrompt(ctx);
  const messages = [...history, { role: 'user', content: message }];
  const toolTrace = [];
  const toolNames = selectToolNames(message);

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    const { text, toolCalls, raw } = await chat({ system, messages, tools: true, toolNames });

    if (!toolCalls || toolCalls.length === 0) {
      return { answer: text, toolTrace, rounds: round };
    }

    // Record the assistant's tool-call turn (OpenAI message shape) for the next call.
    messages.push({
      role: 'assistant',
      content: text || null,
      tool_calls: toolCalls.map((tc) => ({
        id: tc.id, type: 'function',
        function: { name: tc.name, arguments: JSON.stringify(tc.args ?? {}) },
      })),
    });

    // Execute each requested tool against the real backend.
    for (const tc of toolCalls) {
      const result = await executeTool(tc.name, tc.args ?? {}, ctx);
      toolTrace.push({ tool: tc.name, args: tc.args, ok: result.ok, error: result.error });
      messages.push({
        role: 'tool',
        tool_call_id: tc.id,
        content: JSON.stringify(result.ok ? result.data : { error: result.error }).slice(0, 4000),
      });
    }
  }

  // Ran out of rounds — ask the model for a final answer with no more tools.
  const final = await chat({ system, messages, tools: false });
  return { answer: final.text || 'Sorry, I could not complete that request.', toolTrace, rounds: MAX_TOOL_ROUNDS };
}

/**
 * Streaming variant. Calls onEvent with:
 *   { type:'status', tool }   — a tool is being run
 *   { type:'token', text }    — a piece of the streamed answer
 *   { type:'done', toolTrace }
 * The answer streams live in the same call that generates it; tool-call turns
 * emit status events, then the loop continues.
 */
export async function runChatStream({ ctx, message, history = [], onEvent }) {
  const system = buildSystemPrompt(ctx);
  const messages = [...history, { role: 'user', content: message }];
  const toolTrace = [];
  const toolNames = selectToolNames(message);

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    let text = '';
    let toolCalls = null;
    for await (const ev of chatStream({ system, messages, tools: true, toolNames })) {
      if (ev.type === 'text') { text += ev.value; onEvent({ type: 'token', text: ev.value }); }
      else if (ev.type === 'tool_calls') { toolCalls = ev.value; }
    }

    if (!toolCalls || toolCalls.length === 0) {
      onEvent({ type: 'done', toolTrace });
      return { answer: text, toolTrace, rounds: round };
    }

    messages.push({
      role: 'assistant',
      content: text || null,
      tool_calls: toolCalls.map((tc) => ({
        id: tc.id, type: 'function',
        function: { name: tc.name, arguments: JSON.stringify(tc.args ?? {}) },
      })),
    });

    for (const tc of toolCalls) {
      onEvent({ type: 'status', tool: tc.name });
      const result = await executeTool(tc.name, tc.args ?? {}, ctx);
      toolTrace.push({ tool: tc.name, args: tc.args, ok: result.ok, error: result.error });
      messages.push({
        role: 'tool',
        tool_call_id: tc.id,
        content: JSON.stringify(result.ok ? result.data : { error: result.error }).slice(0, 4000),
      });
    }
  }
  onEvent({ type: 'done', toolTrace });
  return { answer: '', toolTrace, rounds: MAX_TOOL_ROUNDS };
}
