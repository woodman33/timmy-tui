import { EventStream } from '@openrouter/sdk/lib/event-streams.js';
import { HTTPClient } from '@openrouter/sdk/lib/http.js';

export function parseSpendLimit(value: string | number | undefined): number {
  if (value === undefined) return 1;
  const amount = typeof value === 'string' && !value.trim() ? NaN : Number(value);
  if (!Number.isFinite(amount) || amount < 0) throw new Error('OpenRouter max cost must be a finite, nonnegative USD amount.');
  return amount;
}

function amount(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

interface WireUsage {
  cost?: number;
  is_byok?: boolean;
  cost_details?: { upstream_inference_cost?: number };
}

function reportedCost(usage?: WireUsage): number | null {
  const fee = amount(usage?.cost);
  if (usage?.is_byok !== true) return fee;
  const upstream = amount(usage.cost_details?.upstream_inference_cost);
  return fee !== null && upstream !== null ? fee + upstream : null;
}

async function readReportedCost(response: Response): Promise<number | null> {
  if (!response.headers.get('content-type')?.includes('text/event-stream')) {
    const body = await response.json();
    return reportedCost(body?.usage);
  }
  if (!response.body) return null;
  // Use the same SSE framing as the SDK. The original response still streams to the UI.
  const events = new EventStream(response.body, message =>
    message.data === '[DONE]' ? { done: true, value: undefined } : { done: false, value: message.data },
  );
  const reader = events.getReader();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return null;
      const event = JSON.parse(value!);
      if (['response.completed', 'response.incomplete', 'response.failed'].includes(event.type)) {
        return reportedCost(event.response?.usage);
      }
    }
  } finally {
    void reader.cancel().catch(() => {});
  }
}

export class OpenRouterRunBudget {
  private pending: Promise<void> = Promise.resolve();
  private unknown = false;
  private spent = 0;
  private reports = 0;

  constructor(
    private readonly limit: number,
    private readonly record: (cost: number | null, knownTotal: number) => void,
  ) {}

  async blockedReason(): Promise<string | undefined> {
    await this.pending;
    if (this.unknown) return 'OpenRouter did not confirm the cost of the previous request.';
    // USD is reported in decimal units. Treat a floating-point rounding residue as exhausted.
    const rounding = Number.EPSILON * this.limit * this.reports;
    if (this.limit - this.spent <= rounding) return 'OpenRouter spending limit reached.';
  }

  async requireRemaining(): Promise<void> {
    const reason = await this.blockedReason();
    if (reason) throw new Error(reason);
  }

  async settle(): Promise<void> {
    await this.pending;
  }

  private recordCost(cost: number | null): void {
    this.reports++;
    if (cost === null) this.unknown = true;
    else this.spent += cost;
    this.record(cost, this.spent);
  }

  readonly transport = new HTTPClient({ fetcher: async (input, init) => {
    await this.requireRemaining();
    let response: Response;
    try {
      response = await fetch(input, init);
    } catch (error) {
      // A disconnected client cannot infer whether the upstream already billed this request.
      this.recordCost(null);
      throw error;
    }
    this.pending = readReportedCost(response.clone()).catch(() => null).then(cost => this.recordCost(cost));
    return response;
  }});
}
