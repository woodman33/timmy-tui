// Single shared offscreen Rive canvas pool for lightweight LIVE agent nodes.
//
// Guarantees near-zero compute cost for up to 50 simultaneous LIVE nodes:
//   - At most ONE shared offscreen 2D canvas across the entire page.
//   - ZERO per-node WebGL contexts and ZERO per-node <canvas> elements.
//   - Uses the existing `/assets/rive/timmy-ui/timmy-ui.riv` asset (artboard `AgentConsole`,
//     state machine `TimmyUI`, inputs `State` [0 Idle, 1 Working, 2 Approval, 3 Stopped, 4 Failed]
//     and `Pressed` Bool for the birth pop impulse).
//   - Caches lightweight pose frames keyed by lifecycle phase (`birth`, `working`, `idle`, `failed`)
//     and degrades gracefully to pure data/CSS state when Rive WASM is absent (SSR / headless / tests).

export const LIVE_RIVE_ASSET = '/assets/rive/timmy-ui/timmy-ui.riv';
export const LIVE_RIVE_ARTBOARD = 'AgentConsole';
export const LIVE_RIVE_STATE_MACHINE = 'TimmyUI';

/** Mapping from LIVE node lifecycle phases to TimmyUI state machine inputs. */
export const LIVE_RIVE_POSES = Object.freeze({
  birth: Object.freeze({ State: 1, Pressed: true, label: 'spawning' }),
  working: Object.freeze({ State: 1, Pressed: false, label: 'working' }),
  idle: Object.freeze({ State: 0, Pressed: false, label: 'idle' }),
  done: Object.freeze({ State: 0, Pressed: false, label: 'idle' }),
  failed: Object.freeze({ State: 4, Pressed: false, label: 'failed' }),
  error: Object.freeze({ State: 4, Pressed: false, label: 'failed' }),
});

const CANVAS_W = 160;
const CANVAS_H = 96;

async function blobToDataUrl(blob) {
  if (typeof blob.arrayBuffer === 'function' && typeof btoa === 'function') {
    const buf = await blob.arrayBuffer();
    const bytes = new Uint8Array(buf);
    if (!bytes.length) return '';
    let bin = '';
    for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
    return `data:${blob.type || 'image/png'};base64,${btoa(bin)}`;
  }
  if (typeof FileReader !== 'undefined') {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : '');
      reader.onerror = () => resolve('');
      reader.readAsDataURL(blob);
    });
  }
  return '';
}

class SharedLiveRivePool {
  constructor() {
    this.canvas = null;
    this.rive = null;
    this.ready = false;
    this.loading = false;
    this.failed = false;
    this.currentPhase = 'idle';
    this.frames = new Map();
    this.listeners = new Set();
    this.transitions = [];
    this.phaseCounts = { birth: 0, working: 0, idle: 0, done: 0, failed: 0, error: 0 };
  }

  /** Ensure at most ONE shared offscreen 2D canvas exists (never WebGL, never per-node). */
  ensureCanvas() {
    if (this.canvas) return this.canvas;
    if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
      const el = document.createElement('canvas');
      el.width = CANVAS_W;
      el.height = CANVAS_H;
      this.canvas = el;
      return this.canvas;
    }
    if (typeof OffscreenCanvas !== 'undefined') {
      try {
        this.canvas = new OffscreenCanvas(CANVAS_W, CANVAS_H);
        return this.canvas;
      } catch { /* fallback below */ }
    }
    return null;
  }

  /** Load timmy-ui.riv ONCE into the single shared offscreen canvas when @rive-app/canvas is available. */
  ensureLoaded() {
    if (this.ready || this.loading || this.failed) return;
    const w = typeof window !== 'undefined' ? window : null;
    const RiveCtor = w && w.rive && typeof w.rive.Rive === 'function' ? w.rive.Rive : null;
    const canvas = this.ensureCanvas();
    if (!RiveCtor || !canvas) return;

    this.loading = true;
    try {
      const reduced = typeof w.matchMedia === 'function' && w.matchMedia('(prefers-reduced-motion: reduce)').matches;
      this.rive = new RiveCtor({
        src: LIVE_RIVE_ASSET,
        canvas,
        artboard: LIVE_RIVE_ARTBOARD,
        stateMachines: LIVE_RIVE_STATE_MACHINE,
        autoplay: !reduced,
        enableRiveAssetCDN: false,
        onLoad: () => {
          this.loading = false;
          this.ready = true;
          this.applyPhase(this.currentPhase);
          this.notify();
        },
        onLoadError: () => {
          this.loading = false;
          this.failed = true;
        },
      });
    } catch {
      this.loading = false;
      this.failed = true;
    }
  }

  /** Apply a lifecycle phase to the shared TimmyUI state machine and capture a reusable snapshot if available. */
  applyPhase(phase) {
    const key = LIVE_RIVE_POSES[phase] ? phase : 'idle';
    const pose = LIVE_RIVE_POSES[key];
    this.currentPhase = key;
    this.phaseCounts[key] = (this.phaseCounts[key] || 0) + 1;
    this.transitions.push({ phase: key, state: pose.State, pressed: pose.Pressed, at: Date.now() });
    if (this.transitions.length > 128) this.transitions.splice(0, this.transitions.length - 128);

    this.ensureLoaded();

    if (this.rive && this.ready && typeof this.rive.stateMachineInputs === 'function') {
      try {
        const inputs = this.rive.stateMachineInputs(LIVE_RIVE_STATE_MACHINE) || [];
        for (const inp of inputs) {
          if (inp.name === 'State') inp.value = pose.State;
          else if (inp.name === 'Pressed') inp.value = pose.Pressed;
          else if (inp.name === 'Hover') inp.value = false;
        }
        this.captureFrame(key);
      } catch { /* non-fatal: keep HTML/CSS fallback */ }
    }
    return pose;
  }

  /**
   * Drive a birth -> target (`working` | `idle` | `failed`) transition through the shared TimmyUI state machine.
   * `targetPhase` may be a phase string or a getter returning the latest phase when the timer fires.
   * Returns a cancel function for cleanup on unmount.
   */
  triggerBirthToIdle(targetPhase = 'idle', durationMs = 260) {
    this.applyPhase('birth');
    const timer = setTimeout(() => {
      const resolved = typeof targetPhase === 'function' ? targetPhase() : targetPhase;
      const next = LIVE_RIVE_POSES[resolved] ? resolved : 'idle';
      this.applyPhase(next);
      this.notify();
    }, Math.max(16, durationMs));
    if (typeof timer.unref === 'function') timer.unref();
    return () => clearTimeout(timer);
  }

  captureFrame(phaseKey) {
    const canvasRef = this.canvas;
    if (!canvasRef) return;
    if (typeof canvasRef.toDataURL === 'function') {
      try {
        const url = canvasRef.toDataURL('image/png');
        if (url && url.startsWith('data:image/')) this.frames.set(phaseKey, url);
      } catch { /* tainted canvas */ }
      return;
    }
    if (typeof canvasRef.convertToBlob === 'function') {
      try {
        void canvasRef.convertToBlob({ type: 'image/png' }).then(async (blob) => {
          if (!blob || this.canvas !== canvasRef) return;
          const url = await blobToDataUrl(blob);
          if (this.canvas !== canvasRef || !url || !url.startsWith('data:image/')) return;
          this.frames.set(phaseKey, url);
          this.notify();
        }).catch(() => { /* ignore offscreen capture errors */ });
      } catch { /* OffscreenCanvas capture unavailable */ }
    }
  }

  frameFor(phase) {
    const key = LIVE_RIVE_POSES[phase] ? phase : 'idle';
    return this.frames.get(key) || null;
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  notify() {
    for (const fn of this.listeners) {
      try { fn(); } catch { /* listener error isolated */ }
    }
  }

  stats() {
    return {
      canvasCount: this.canvas ? 1 : 0,
      webglContexts: 0,
      ready: this.ready,
      currentPhase: this.currentPhase,
      cachedFrames: this.frames.size,
      phaseCounts: { ...this.phaseCounts },
      transitions: this.transitions.slice(-128),
    };
  }

  dispose() {
    try { if (this.rive && typeof this.rive.cleanup === 'function') this.rive.cleanup(); } catch { /* gone */ }
    this.rive = null;
    this.canvas = null;
    this.ready = false;
    this.loading = false;
    this.failed = false;
    this.frames.clear();
    this.listeners.clear();
    this.transitions = [];
    this.phaseCounts = { birth: 0, working: 0, idle: 0, done: 0, failed: 0, error: 0 };
  }
}

let singleton = null;

export function getSharedRivePool() {
  if (!singleton) singleton = new SharedLiveRivePool();
  return singleton;
}

export function resetSharedRivePool() {
  if (singleton) singleton.dispose();
  singleton = null;
}
