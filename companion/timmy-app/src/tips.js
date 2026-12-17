// Round R26 (the operator's order of 2026-12-17: "have hover pop ups over our tool bars"): one pop-up layer for the whole app.
//
// Every control already says what it does in its `title` (the dock's tools with their keys, a disabled tool with why it is
// off, the rail, the band). The browser shows a `title` late, small and not at all on a touch of the keyboard, so nobody read
// them. This layer shows the same words at once, on hover and on keyboard focus, in the app's own look.
//
// The `title` stays the source and stays in the page: nothing is renamed and no words are written here. While the pointer
// rests on an enabled control its `title` is held aside, so the browser's own tip does not also come up, and it is put back
// when the pointer leaves or presses. A disabled button takes no pointer events (app.css), so the browser never shows its
// tip; it is found by where the pointer is, inside its own group, and its `title` is left alone.

const SHOW_MS = 280;
/** Moving from one control to the next inside this long after a pop-up closed opens the next one at once. */
const WARM_MS = 500;
/** A key at the end of the words, as the dock writes it: "(V)", "(⇧1)". */
const KEY = /\s*\(([⇧⌘⌥⌃]?(?:[A-Za-z0-9]|Esc|Enter|Tab|Space|Del|F\d{1,2}))\)\s*$/;
/** Where a disabled button is looked for by position: the group it stands in. */
const GROUPS = '.tx-dock, .ta-band, .ta-toolsrow, .ta-topbar, .ta-footer, .tx-master-composer, [role="toolbar"], [role="group"], form';
/** Never touched: this layer's own pop-up, and tldraw's licence notice (not even its `title`). */
const NOT_OURS = '.ta-tip, [class*="tl-watermark"]';
/** tldraw's own controls have tldraw's own pop-ups. (Timmy's dock stands inside tldraw's layout, with its own classes.) */
const TLDRAWS = '[class*="tlui-"]';

const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
/** Words as compared: letters and digits only, so a glyph beside a label ("☲ Logs") does not make it a different word. */
const plain = (s) => clean(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), Math.max(lo, hi));

/** The parts of a control's words: { text, key }. */
export function tipParts(words) {
  const whole = clean(words);
  const m = KEY.exec(whole);
  return m ? { text: clean(whole.slice(0, m.index)), key: m[1] } : { text: whole, key: '' };
}

/** A control's short name, when it has one that its words do not already begin with. */
export function tipName(label, aria, text) {
  const short = clean(label);
  const name = short && short.length <= 24 ? short : clean(aria).length <= 40 ? clean(aria) : '';
  if (!name) return '';
  const a = plain(name);
  const b = plain(text);
  return !a || b === a || b.startsWith(a) ? '' : name;
}

/** Whether the words say more than the control already shows. */
export function tipWorth(words, shown) {
  const t = plain(tipParts(words).text);
  return !!t && t !== plain(shown);
}

/**
 * Starts the layer on a document; returns the function that stops it. Safe to call where there is no document (returns a
 * no-op), and once per document (a second call returns the first one's stop).
 */
export function installTips(doc = typeof document === 'undefined' ? null : document) {
  if (!doc || !doc.body) return () => {};
  if (doc.__timmyTips) return doc.__timmyTips;
  const win = doc.defaultView;
  const tip = doc.createElement('div');
  tip.className = 'ta-tip';
  tip.id = 'ta-tip';
  tip.setAttribute('role', 'tooltip');
  tip.hidden = true;
  doc.body.appendChild(tip);

  let cur = null; // the control the pop-up is for (shown, or about to be)
  let byFocus = false;
  let held = null; // { el, title, described } while an enabled control's title is held aside
  let pressed = null; // the control that was just pressed: no pop-up again until the pointer leaves it
  let timer = 0;
  let closedAt = 0;
  let frame = 0;
  let last = null; // the last pointer position: { x, y, target }

  const wordsOf = (el) => clean(el.getAttribute('title') || (held && held.el === el ? held.title : '') || el.getAttribute('data-tip'));
  const shownOf = (el) => clean(el.innerText || el.textContent);
  const labelOf = (el) => { const part = el.querySelector && el.querySelector('.tx-dock-label, .ta-rail-word, .ta-rail-title, .ta-tool-label'); return clean(part ? part.textContent : shownOf(el)); };

  const release = () => {
    if (!held) return;
    const { el, title, described } = held;
    held = null;
    if (el.isConnected && !el.hasAttribute('title')) el.setAttribute('title', title);
    if (described && el.getAttribute('aria-describedby') === tip.id) el.removeAttribute('aria-describedby');
  };
  const hold = (el) => {
    const title = el.getAttribute('title');
    if (!title || el.disabled) return;
    release();
    held = { el, title, described: false };
    el.removeAttribute('title');
  };

  const close = () => {
    clearTimeout(timer);
    timer = 0;
    if (!tip.hidden) closedAt = Date.now();
    tip.classList.remove('is-on');
    tip.hidden = true;
    release();
    cur = null;
    byFocus = false;
  };

  const place = (el) => {
    const r = el.getBoundingClientRect();
    const vw = win.innerWidth;
    const vh = win.innerHeight;
    const tw = tip.offsetWidth;
    const th = tip.offsetHeight;
    const gap = 8;
    // a wide or tall thing (a line of words with a title): the pop-up stands by the pointer, not at the thing's middle
    const big = r.width > 360 || r.height > 120;
    const ax = big && last ? last.x : r.left + r.width / 2;
    const top = big && last ? last.y - 10 : r.top;
    const bottom = big && last ? last.y + 14 : r.bottom;
    let side = !big && el.closest('.ta-rail') ? 'right' : top > vh * 0.55 ? 'top' : 'bottom';
    if (side === 'right' && r.right + gap + tw > vw - 6) side = 'bottom';
    if (side === 'top' && top - gap - th < 6) side = 'bottom';
    if (side === 'bottom' && bottom + gap + th > vh - 6) side = 'top';
    const x = side === 'right' ? r.right + gap : ax - tw / 2;
    const y = side === 'right' ? r.top + r.height / 2 - th / 2 : side === 'top' ? top - gap - th : bottom + gap;
    tip.style.transform = `translate(${Math.round(clamp(x, 6, vw - tw - 6))}px, ${Math.round(clamp(y, 6, vh - th - 6))}px)`;
    tip.dataset.side = side;
  };

  const show = (el) => {
    timer = 0;
    if (cur !== el || !el.isConnected) return;
    const { text, key } = tipParts(wordsOf(el));
    if (!text) { close(); return; }
    const name = tipName(labelOf(el), el.getAttribute('aria-label'), text);
    const parts = [];
    if (name) { const b = doc.createElement('strong'); b.className = 'ta-tip-name'; b.textContent = name; parts.push(b); }
    const words = doc.createElement('span'); words.className = 'ta-tip-text'; words.textContent = text; parts.push(words);
    if (key) { const k = doc.createElement('kbd'); k.className = 'ta-tip-key'; k.textContent = key; parts.push(k); }
    tip.replaceChildren(...parts);
    tip.dataset.off = el.disabled ? 'yes' : 'no';
    tip.hidden = false;
    place(el);
    tip.classList.add('is-on');
    if (held && held.el === el && !el.hasAttribute('aria-describedby')) { el.setAttribute('aria-describedby', tip.id); held.described = true; }
  };

  const open = (el, focus) => {
    if (cur === el) return;
    close();
    cur = el;
    byFocus = focus;
    if (!focus) hold(el);
    const now = focus || Date.now() - closedAt < WARM_MS;
    if (now) show(el); else timer = setTimeout(() => show(el), SHOW_MS);
  };

  /** The control a node belongs to that has words worth showing, or null. */
  const targetOf = (node) => {
    if (!node || !node.closest || node.closest(NOT_OURS)) return null; // (over tldraw's notice nothing of ours shows, not even an ancestor's words)
    const el = held && held.el.contains(node) ? held.el : node.closest('[title], [data-tip]');
    if (!el || el === doc.body || el === doc.documentElement || el.closest(NOT_OURS) || el.matches(TLDRAWS)) return null;
    if (el.matches('input, textarea, select, [contenteditable="true"]')) return null; // a field being typed in is not covered
    if (el.getAttribute('aria-expanded') === 'true') return null; // its own menu or panel is open
    return tipWorth(wordsOf(el), shownOf(el)) ? el : null;
  };

  /** A disabled button with words under the pointer, inside the group the pointer is over. */
  const disabledAt = (node, x, y) => {
    const group = node && node.closest && !node.closest(NOT_OURS) ? node.closest(GROUPS) : null;
    if (!group || group.closest(NOT_OURS)) return null;
    for (const b of group.querySelectorAll('button:disabled')) {
      if ((!b.hasAttribute('title') && !b.hasAttribute('data-tip')) || b.matches(TLDRAWS)) continue;
      const r = b.getBoundingClientRect();
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return tipWorth(wordsOf(b), shownOf(b)) ? b : null;
    }
    return null;
  };

  const onOver = (e) => {
    if (e.pointerType === 'touch') return;
    const el = targetOf(e.target);
    if (pressed && el !== pressed) pressed = null;
    if (el && el === pressed) return;
    if (el) open(el, false);
    else if (cur && !byFocus && !cur.disabled) close();
  };
  const onMove = (e) => {
    if (e.pointerType === 'touch') return;
    last = { x: e.clientX, y: e.clientY, target: e.target };
    if (frame) return;
    frame = win.requestAnimationFrame(() => {
      frame = 0;
      if (!last || (cur && !cur.disabled && !byFocus)) return;
      const b = disabledAt(last.target, last.x, last.y);
      if (b) open(b, false);
      else if (cur && cur.disabled) close();
    });
  };
  const onOut = (e) => { if (!e.relatedTarget && cur && !byFocus) close(); };
  const onDown = () => { const was = cur; close(); pressed = was; };
  const onFocus = (e) => {
    const el = targetOf(e.target);
    let seen = false;
    try { seen = !!el && e.target.matches(':focus-visible'); } catch { seen = false; }
    if (el && seen) open(el, true);
  };
  const onBlur = () => { if (byFocus) close(); };
  const onKey = (e) => { if (e.key === 'Escape' && cur) close(); };
  const onAway = () => { if (cur) close(); };

  doc.addEventListener('pointerover', onOver, true);
  doc.addEventListener('pointermove', onMove, { capture: true, passive: true });
  doc.addEventListener('pointerout', onOut, true);
  doc.addEventListener('pointerdown', onDown, true);
  doc.addEventListener('focusin', onFocus, true);
  doc.addEventListener('focusout', onBlur, true);
  doc.addEventListener('keydown', onKey, true);
  doc.addEventListener('scroll', onAway, { capture: true, passive: true });
  doc.addEventListener('wheel', onAway, { capture: true, passive: true });
  win.addEventListener('blur', onAway);
  win.addEventListener('resize', onAway);

  const stop = () => {
    close();
    if (frame) win.cancelAnimationFrame(frame);
    doc.removeEventListener('pointerover', onOver, true);
    doc.removeEventListener('pointermove', onMove, { capture: true });
    doc.removeEventListener('pointerout', onOut, true);
    doc.removeEventListener('pointerdown', onDown, true);
    doc.removeEventListener('focusin', onFocus, true);
    doc.removeEventListener('focusout', onBlur, true);
    doc.removeEventListener('keydown', onKey, true);
    doc.removeEventListener('scroll', onAway, { capture: true });
    doc.removeEventListener('wheel', onAway, { capture: true });
    win.removeEventListener('blur', onAway);
    win.removeEventListener('resize', onAway);
    tip.remove();
    delete doc.__timmyTips;
  };
  doc.__timmyTips = stop;
  return stop;
}
