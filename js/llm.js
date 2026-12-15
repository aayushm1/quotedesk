// Thin wrapper around the official Anthropic TypeScript SDK, loaded in the browser.
// The key is supplied by whoever runs the demo and never leaves their browser
// except to api.anthropic.com.

let SDK = null;
export const MODELS = [
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5 (best quality)' },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5 (faster, cheaper)' },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5 (fastest, cheapest)' },
];

export function getKey() { return sessionStorage.getItem('qd_key') || localStorage.getItem('qd_key') || ''; }
export function setKey(k, remember) {
  sessionStorage.setItem('qd_key', k);
  if (remember) localStorage.setItem('qd_key', k); else localStorage.removeItem('qd_key');
}
export function getModel() { return localStorage.getItem('qd_model') || 'claude-opus-5-5'; }
export function setModel(m) { localStorage.setItem('qd_model', m); }
export const isLive = () => !!getKey();

async function client() {
  if (!SDK) SDK = (await import('https://esm.sh/@anthropic-ai/sdk@1.21.0')).default;
  return new SDK({ apiKey: getKey(), dangerouslyAllowBrowser: true, maxRetries: 2 });
}

// One Messages API call, streamed (long inputs/outputs), returning the final message.
export async function call({ system, messages, tools, effort = 'medium', maxTokens = 32000, onText }) {
  const c = await client();
  const model = getModel();
  const params = { model, max_tokens: maxTokens, system, messages, thinking: { type: 'adaptive' }, output_config: { effort } };
  if (tools) params.tools = tools;
  let stream;
  if (model.startsWith('claude-haiku')) stream = c.messages.stream(params);
  else stream = c.beta.messages.stream({ ...params, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' });
  if (onText) stream.on('text', onText);
  const msg = await stream.finalMessage();
  if (msg.stop_reason === 'refusal') throw new Error('The model declined this request (refusal).');
  return msg;
}

export const textOf = msg => msg.content.filter(b => b.type === 'text').map(b => b.text).join('\n');

export function parseJSON(text) {
  let t = text.trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) t = fence[1];
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a < 0 || b < 0) throw new Error('No JSON object in the model output.');
  return JSON.parse(t.slice(a, b + 1));
}

export function friendlyError(e) {
  const s = String(e?.message || e);
  if (/401|authentication|invalid x-api-key/i.test(s)) return 'The API key was rejected (401). Check it in Settings.';
  if (/429|rate/i.test(s)) return 'Rate limited by the API (429). Wait a moment and retry.';
  if (/Failed to fetch|NetworkError/i.test(s)) return 'Network error reaching api.anthropic.com.';
  return s.slice(0, 400);
}
