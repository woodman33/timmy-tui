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
  /**
   * a variable whose value is part of the address, written in `baseUrl` as {NAME} (an account's id). The table and every
   * listing keep the address with its placeholder; the value is put in only for the program a route starts.
   */
  inUrl?: string;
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
  // Round R23 (the master-screen order). Neither was contacted by this round: no key was entered and no request was sent.
  {
    id: 'orcarouter', label: 'OrcaRouter', baseUrl: 'https://api.orcarouter.ai/v1', keyEnv: 'ORCAROUTER_API_KEY', local: false,
    models: 'GET /models on the endpoint. `orcarouter/auto` lets the gateway choose the model for each request, so the model that answered is the endpoint\'s to report, not the route\'s',
  },
  // Round R26 (the operator's order of 2026-12-17 names it). The address is the one AnonRouter's own documentation gives
  // (docs.anonrouter.ai/authentication, read 2026-12-17: "use your inference key directly with https://api.anonrouter.ai/v1").
  // The variable's name is Timmy's: their documentation names none. Not contacted by this round: no key was entered here.
  {
    id: 'anonrouter', label: 'AnonRouter', baseUrl: 'https://api.anonrouter.ai/v1', keyEnv: 'ANONROUTER_API_KEY', local: false,
    models: 'GET /models on the endpoint',
  },
  {
    id: 'cloudflare', label: 'Cloudflare Workers AI', baseUrl: 'https://api.cloudflare.com/client/v4/accounts/{CLOUDFLARE_ACCOUNT_ID}/ai/v1',
    keyEnv: 'CLOUDFLARE_API_TOKEN', inUrl: 'CLOUDFLARE_ACCOUNT_ID', local: false,
    models: 'Workers AI model ids, written @cf/<maker>/<model>',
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

/** An account id or the like that goes into an address: letters, digits, dashes and underscores only. */
const URL_PART = /^[A-Za-z0-9_-]{1,64}$/;

/** The variables that point an OpenAI-compatible program at a route. */
export function routeEnv(route: ModelRoute, env: NodeJS.ProcessEnv = process.env): RouteEnv {
  const e = endpointFor(route.endpoint, env);
  if (!e) return { env: {}, names: [] };
  let baseUrl = e.baseUrl;
  if (e.inUrl && baseUrl.includes(`{${e.inUrl}}`)) {
    const part = env[e.inUrl];
    // nothing starts on an address with a hole in it, or with anything but an id put into it
    if (!part || !URL_PART.test(part)) return { env: {}, names: [], missingKey: e.inUrl };
    baseUrl = baseUrl.replace(`{${e.inUrl}}`, part);
  }
  const out: Record<string, string> = {
    OPENAI_BASE_URL: baseUrl,
    OPENAI_API_BASE: baseUrl,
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
