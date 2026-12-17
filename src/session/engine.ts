// What every session engine does (round R22). The service above it never learns which engine it has.
import type { EngineId } from './contract.js';

export interface EngineOpen {
  /** the session id; an engine derives its own handle from it */
  id: string;
  /** the argv to start, never a shell string */
  program: string[];
  /** an absolute folder */
  cwd: string;
  /** the whole environment the program starts with (a route's variables already in it) */
  env: NodeJS.ProcessEnv;
}

export interface EngineProbe {
  /** the engine still holds the session */
  held: boolean;
  /** the program has ended (its last screen may still be readable) */
  exited: boolean;
  exit_status: number | null;
}

export type EngineRef = Record<string, string>;

export interface SessionEngine {
  readonly id: EngineId;
  /** can this machine run it now */
  available(): { ok: boolean; version?: string; why?: string };
  /** a reason this cannot start, known without starting anything (the program is not there); null when none is known */
  preflight?(o: Omit<EngineOpen, 'id'>): string | null;
  open(o: EngineOpen): EngineRef;
  /** types text exactly as given; `enter` presses Enter after it */
  send(ref: EngineRef, text: string, enter: boolean): void;
  /** presses named keys (Enter, Escape, C-c, Up …) */
  keys(ref: EngineRef, keys: string[]): void;
  /** the last `lines` lines on the screen and in its scrollback */
  read(ref: EngineRef, lines: number): string;
  probe(ref: EngineRef): EngineProbe;
  interrupt(ref: EngineRef): void;
  /** ends the session and whatever the engine made for it; safe to call twice */
  close(ref: EngineRef): void;
  /** the command a person runs to watch or type into it themselves */
  attachCommand(ref: EngineRef): string;
}
