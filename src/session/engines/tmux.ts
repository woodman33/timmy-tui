// The tmux engine (round R22): one program in one terminal on a tmux server of its own.
//
// Like Timmy's lane monitor (src/agent/core.ts, lane-server.ts) it never touches the operator's tmux: every
// command names a private socket (-L) and no configuration (-f /dev/null). Unlike a lane, a session outlives
// the command that opened it, so the server is per session, not per process: `timmy-s-<id>`. That also means
// the program starts with the opener's environment (a route's key reaches it there, never through argv or a
// file) and closing a session ends exactly one server.
//
// The program is started directly (through `env`), never through a shell string. When it ends, its last
// screen and its exit status stay readable until the session is closed.
import { execFileSync } from 'node:child_process';
import { lstatSync, unlinkSync } from 'node:fs';
import { basename } from 'node:path';
import type { EngineOpen, EngineProbe, EngineRef, SessionEngine } from '../engine.js';
import { shown } from '../contract.js';
import { programFound } from '../program.js';

const KEY = /^(?:[CMS]-)*(?:[A-Za-z0-9]|Enter|Escape|Tab|BTab|Space|BSpace|Up|Down|Left|Right|Home|End|PageUp|PageDown|DC|IC|F(?:[1-9]|1[0-2]))$/;
const SOCKET = /^timmy-s-[a-z0-9]{8,24}$/;
/** text a terminal can take: no control characters but newline and tab */
const BAD_TEXT = /[\u0000-\u0008\u000b-\u001f\u007f]/;
export const SEND_MAX_BYTES = 16 * 1024;

export const tmuxSocketOf = (id: string): string => `timmy-s-${id.replace(/^s_/, '')}`;

/** tmux reads a word that ends in `;` as the end of its own command, and backslash-semicolon at a word's end as a plain `;`.
 * So a program's word that ends in `;` is given with a backslash before it, and reaches the program as it was. */
export const tmuxWord = (word: string): string => (word.endsWith(';') ? `${word.slice(0, -1)}\\;` : word);

/**
 * What the program is started through (round R24, slice 4). A program that prints and ends within about a millisecond of
 * starting (a one-task branch: `/bin/sh -c 'echo …'`) sometimes left an EMPTY screen for good: measured here with tmux 3.4
 * on Linux, 4 of 40 runs, the exit status right and the output gone. Starting it a twentieth of a second after the terminal
 * exists lost none in 60 runs of this engine and none in 80 through the session service (docs/sessions.md, Limits). So the
 * terminal first runs this fixed line, which waits and then BECOMES the program (exec):
 * the program is still the terminal's own process, with its own exit status and signals, and its words reach it as they
 * were given ("$@": no shell reads them). Not measured on macOS.
 */
const STARTS_AFTER_TMUX = ['/bin/sh', '-c', 'sleep 0.05; exec "$@"', 'timmy-session'] as const;

export class TmuxEngine implements SessionEngine {
  readonly id = 'tmux' as const;
  constructor(private readonly bin: string = process.env.TIMMY_TMUX_BIN || 'tmux') {}

  private run(ref: EngineRef, args: string[], env?: NodeJS.ProcessEnv): string {
    const socket = ref.socket ?? '';
    if (!SOCKET.test(socket)) throw new Error('not a session socket');
    return execFileSync(this.bin, ['-L', socket, '-f', '/dev/null', ...args], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 15_000, maxBuffer: 8 * 1024 * 1024,
      ...(env ? { env } : {}),
    });
  }

  available(): { ok: boolean; version?: string; why?: string } {
    try {
      const v = execFileSync(this.bin, ['-V'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000 }).trim();
      return { ok: true, version: v };
    } catch {
      return { ok: false, why: `${this.bin} did not answer -V (is tmux installed?)` };
    }
  }

  /** A program that is not there would end at once with status 127, and tmux can close a terminal that ends at once
   * before reading what it printed (seen with tmux 3.4): the reason would be lost. So it is said here, before anything starts. */
  preflight(o: Omit<EngineOpen, 'id'>): string | null {
    const cmd = o.program[0] ?? '';
    if (programFound(cmd, o.env, o.cwd)) return null;
    return cmd.includes('/') ? `there is no program at ${shown(cmd)}` : `${shown(cmd)} is not on this machine's PATH`;
  }

  open(o: EngineOpen): EngineRef {
    const ref: EngineRef = { socket: tmuxSocketOf(o.id) };
    // nested-tmux markers of the opener's own terminal must not follow the program in
    const env: NodeJS.ProcessEnv = { ...o.env };
    delete env.TMUX;
    delete env.TMUX_PANE;
    this.run(ref, [
      'start-server', ';',
      // the last screen and the exit status stay readable after the program ends
      'set-option', '-g', 'remain-on-exit', 'on', ';',
      'set-option', '-g', 'history-limit', '50000', ';',
      'new-session', '-d', '-s', 'main', '-x', '200', '-y', '50', '-c', o.cwd,
      // more than one word, so tmux starts it directly and no shell reads it
      'env', ...STARTS_AFTER_TMUX, ...o.program.map(tmuxWord),
    ], env);
    // where tmux put this server's socket, so close can remove the file tmux leaves behind
    try {
      const file = this.run(ref, ['display-message', '-p', '-t', 'main', '#{socket_path}']).trim();
      if (basename(file) === ref.socket) ref.socket_path = file;
    } catch { /* close then leaves the file, as tmux does */ }
    return ref;
  }

  send(ref: EngineRef, text: string, enter: boolean): void {
    if (BAD_TEXT.test(text)) throw new Error('text may hold no control characters except newline and tab; use keys for those');
    if (Buffer.byteLength(text, 'utf8') > SEND_MAX_BYTES) throw new Error(`text is over ${SEND_MAX_BYTES} bytes`);
    if (text.includes('\n')) {
      // several lines go in as one paste, so a program that asked for bracketed paste gets them as one
      this.run(ref, ['set-buffer', '-b', 'timmy-send', '--', tmuxWord(text)]);
      this.run(ref, ['paste-buffer', '-p', '-d', '-b', 'timmy-send', '-t', 'main']);
    } else if (text.length > 0) {
      this.run(ref, ['send-keys', '-t', 'main', '-l', '--', tmuxWord(text)]);
    }
    if (enter) this.run(ref, ['send-keys', '-t', 'main', 'Enter']);
  }

  keys(ref: EngineRef, keys: string[]): void {
    const bad = keys.find((k) => !KEY.test(k));
    if (bad !== undefined) throw new Error(`not a key name: "${bad.slice(0, 20)}" (use names such as Enter, Escape, Tab, Up, C-c)`);
    if (keys.length > 0) this.run(ref, ['send-keys', '-t', 'main', ...keys]);
  }

  read(ref: EngineRef, lines: number): string {
    const n = Math.max(1, Math.min(5000, Math.floor(lines)));
    // -J joins a long line the terminal wrapped back into one line. Spaces at a line's end are not kept (a program that
    // paints its whole width would otherwise fill every line with them), nor are the empty rows below the last line.
    const out = this.run(ref, ['capture-pane', '-p', '-J', '-t', 'main', '-S', `-${n}`]);
    const kept = out.split('\n').map((l) => l.replace(/[ \t]+$/, ''));
    while (kept.length > 0 && kept[kept.length - 1] === '') kept.pop();
    // once the program has ended, tmux writes a line of its own on the bottom row ("Pane is dead (status …)"). That line and
    // the empty rows above it are tmux's, not the program's: what is read is the screen as the program left it
    if (/^Pane is dead\b/.test(kept[kept.length - 1] ?? '') && this.probe(ref).exited) {
      kept.pop();
      while (kept.length > 0 && kept[kept.length - 1] === '') kept.pop();
    }
    return kept.slice(-n).join('\n');
  }

  private pane(ref: EngineRef): { dead: boolean; status: string; signal: string; server: number } {
    const line = this.run(ref, ['list-panes', '-t', 'main', '-F', '#{pane_dead}:#{pane_dead_status}:#{pane_dead_signal}:#{pid}']).trim().split('\n')[0] ?? '';
    const [dead = '', status = '', signal = '', pid = ''] = line.split(':');
    return { dead: dead === '1', status, signal, server: /^\d{1,9}$/.test(pid) ? Number(pid) : 0 };
  }

  probe(ref: EngineRef): EngineProbe {
    try {
      let p = this.pane(ref);
      // Seen with tmux 3.4 on Linux, in a build that links libutempter (21 of 80 runs in the sandbox): the pane is dead, yet
      // tmux never collects its child, so the exit status never arrives and the child stays a zombie. That fits
      // libutempter running its helper with SIGCHLD at its default action as the pane closes: the child's own exit signal,
      // landing then, is dropped. A SIGCHLD to this session's own tmux server makes it look again (it recovered the status
      // in all 21); when the status still does not come, it stays unknown (null), never a guess.
      if (p.dead && p.status === '' && p.signal === '' && p.server > 1) {
        try { process.kill(p.server, 'SIGCHLD'); } catch { /* the server is gone */ }
        for (let i = 0; i < 10 && p.dead && p.status === '' && p.signal === ''; i++) {
          Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
          p = this.pane(ref);
        }
      }
      return { held: true, exited: p.dead, exit_status: p.dead && /^\d+$/.test(p.status) ? Number(p.status) : null };
    } catch {
      return { held: false, exited: false, exit_status: null };
    }
  }

  interrupt(ref: EngineRef): void {
    this.run(ref, ['send-keys', '-t', 'main', 'C-c']);
  }

  close(ref: EngineRef): void {
    try { this.run(ref, ['kill-server']); } catch { /* already gone */ }
    // tmux 3.4 leaves an ended server's socket file in its socket folder (one per session, for good). It is removed here
    // only when it is this session's own: a socket, named for the session, that no server answers on any more.
    const file = ref.socket_path;
    if (!file || basename(file) !== ref.socket || !SOCKET.test(ref.socket ?? '')) return;
    for (let i = 0; i < 10; i++) {
      try { this.run(ref, ['list-sessions']); } catch { break; }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
      if (i === 9) return; // a server still answers: nothing is removed
    }
    try { if (lstatSync(file).isSocket()) unlinkSync(file); } catch { /* not there */ }
  }

  attachCommand(ref: EngineRef): string {
    return `${this.bin} -L ${ref.socket} attach -t main`;
  }
}
