// Model routes for sessions (round R22): a named endpoint plus the model id that endpoint knows.
//
// A route is how "this harness, that model" is said once and recorded on the receipt, so harness and model
// are always shown apart. Every endpoint here speaks the OpenAI chat API, so one set of variables points a
// program at any of them. Whether a given harness reads those variables is that harness's business: it is
// recorded per harness as it is exercised, never assumed.
//
// Keys: an endpoint names the variable that holds its key. At open, that variable's value is handed to the
// session's program in its environment and nowhere else: not in argv, not in a file, not on a receipt.
import type { ModelRoute } from './contract.js';

export interface Endpoint {
  id: string;
  label: string;
  /** the OpenAI-compatible base URL */
  baseUrl: string;
  /** the variable that holds this endpoint's key; null when it needs none */
  keyEnv: string | null;
  local: boolean;
  /** how to see which models it has */
  models: string;
}

export const ENDPOINTS: readonly Endpoint[] = [
  {
    id: 'ollama', label: 'Ollama on this machine', baseUrl: 'http://127.0.0.1:11434/v1', keyEnv: null, local: true,
    models: '`ollama list`. Any GGUF on Hugging Face can be pulled by name: `ollama pull hf.co/<user>/<repository>`',
  },
  {
    id: 'openrouter', label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', keyEnv: 'OPENROUTER_API_KEY', local: false,
    models: 'GET /models on the endpoint',
  },
  {
    id: 'venice', label: 'Venice', baseUrl: 'https://api.venice.ai/api/v1', keyEnv: 'VENICE_API_KEY', local: false,
    models: 'GET /models on the endpoint',
  },
  {
    id: 'huggingface', label: 'Hugging Face Inference Providers', baseUrl: 'https://router.huggingface.co/v1', keyEnv: 'HF_TOKEN', local: false,
    models: 'GET /models on the endpoint; a model id may name its provider, as <org>/<model>:<provider>',
  },
];

/** `TIMMY_SESSION_ENDPOINT_<ID>_URL` points a named endpoint somewhere else (an Ollama on another machine). */
const overrideVar = (id: string): string => `TIMMY_SESSION_ENDPOINT_${id.toUpperCase().replace(/-/g, '_')}_URL`;

export function endpointFor(id: string, env: NodeJS.ProcessEnv = process.env): Endpoint | undefined {
  const e = ENDPOINTS.find((x) => x.id === id);
  if (!e) return undefined;
  const moved = env[overrideVar(id)];
  return moved && /^https?:\/\/[^\s]+$/.test(moved) ? { ...e, baseUrl: moved.replace(/\/+$/, '') } : e;
}

/** `<endpoint>:<model>`; the model id may itself hold colons and slashes. */
export function parseRoute(text: string): ModelRoute | { error: string } {
  const at = text.indexOf(':');
  if (at < 1 || at === text.length - 1) return { error: `a route is <endpoint>:<model>, for example ollama:qwen3 (got "${text.slice(0, 60)}")` };
  const endpoint = text.slice(0, at);
  const model = text.slice(at + 1);
  if (!ENDPOINTS.some((e) => e.id === endpoint)) return { error: `no endpoint "${endpoint.slice(0, 40)}": this build knows ${ENDPOINTS.map((e) => e.id).join(', ')}` };
  if (model.length > 200 || /[\u0000-\u001f\u007f]/.test(model)) return { error: 'a model id is at most 200 characters with no control characters' };
  return { endpoint, model };
}

export interface RouteEnv {
  /** variables added to the session program's environment; a key's value is in here and goes nowhere else */
  env: Record<string, string>;
  /** the names (never the values) of the variables set, for the receipt */
  names: string[];
  /** set when the endpoint needs a key and the variable holding it is empty */
  missingKey?: string;
}

/** The variables that point an OpenAI-compatible program at a route. */
export function routeEnv(route: ModelRoute, env: NodeJS.ProcessEnv = process.env): RouteEnv {
  const e = endpointFor(route.endpoint, env);
  if (!e) return { env: {}, names: [] };
  const out: Record<string, string> = {
    OPENAI_BASE_URL: e.baseUrl,
    OPENAI_API_BASE: e.baseUrl,
    OPENAI_MODEL: route.model,
    TIMMY_SESSION_ENDPOINT: e.id,
    TIMMY_SESSION_MODEL: route.model,
  };
  if (e.keyEnv) {
    const key = env[e.keyEnv];
    if (!key) return { env: {}, names: [], missingKey: e.keyEnv };
    out.OPENAI_API_KEY = key;
  } else {
    // a local server takes any non-empty key; this word is not a secret
    out.OPENAI_API_KEY = 'local';
  }
  return { env: out, names: Object.keys(out).sort() };
}
