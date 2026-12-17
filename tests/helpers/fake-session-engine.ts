/**
 * FAKE: a session engine that holds no terminal and starts no program. It records what it was asked and answers from
 * fields a test sets, so the session service's rules (who may do what, what is sealed) are tested without tmux.
 * Its id is `tmux` so the service treats it as the built engine; nothing here is tmux.
 */
import type { EngineOpen, EngineProbe, EngineRef, SessionEngine } from '../../src/session/engine.js';

export class FakeSessionEngine implements SessionEngine {
  readonly id = 'tmux' as const;
  opened: EngineOpen[] = [];
  sent: Array<{ text: string; enter: boolean }> = [];
  pressed: string[][] = [];
  interrupts = 0;
  closes = 0;
  /** what the next probe answers */
  held = true;
  exited = false;
  exitStatus: number | null = null;
  screen = '';
  on = true;
  failOpen: string | null = null;

  available(): { ok: boolean; version?: string; why?: string } {
    return this.on ? { ok: true, version: 'FAKE engine 0' } : { ok: false, why: 'the FAKE engine is off' };
  }
  open(o: EngineOpen): EngineRef {
    if (this.failOpen) throw new Error(this.failOpen);
    this.opened.push(o);
    return { socket: `timmy-s-${o.id.replace(/^s_/, '')}` };
  }
  send(_ref: EngineRef, text: string, enter: boolean): void {
    this.sent.push({ text, enter });
    this.screen += text + (enter ? '\n' : '');
  }
  keys(_ref: EngineRef, keys: string[]): void { this.pressed.push(keys); }
  /** as the real engine reads: no spaces at a line's end, no empty rows below the last line */
  read(_ref: EngineRef, lines: number): string {
    const kept = this.screen.split('\n').map((l) => l.replace(/[ \t]+$/, ''));
    while (kept.length > 0 && kept[kept.length - 1] === '') kept.pop();
    return kept.slice(-lines).join('\n');
  }
  probe(): EngineProbe { return { held: this.held, exited: this.exited, exit_status: this.exitStatus }; }
  interrupt(): void { this.interrupts += 1; }
  close(): void { this.closes += 1; this.held = false; }
  attachCommand(ref: EngineRef): string { return `FAKE attach ${ref.socket}`; }
}
