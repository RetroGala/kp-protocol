// Smart Magnetic Cursor (Alternatif D3) for PROTOCOL // RR.
// Zero-lag native center dot (via CSS) + GPU-composited magnetic target outline
// that snaps its corner radius immediately on hover (zero round-corner lag).

const MAGNETIC_SEL = [
  'a',
  'button',
  'summary',
  '[role="button"]',
  '[role="tab"]',
  '.btn',
  '.nav-tab',
  '.cal-day:not(.cal-blank):not(.is-future)',
  '.profile-pill-btn',
  '.profile-row',
  '.season-pill-btn',
  '.cloud-pill-btn',
  '.target-rank-trigger',
  '.rank-grid-opt',
  '.kp-select-trigger:not(:disabled)',
  '.kp-select-opt',
  '.tag-chip',
  '.seg-btn',
  '.subtab-btn',
  '.auth-tab',
  '.squad-pill',
  '.squad-code-chip',
  '.pub-search-row',
  '.icon-action',
  '.byok-summary',
  '.modal-close',
].join(', ');

const SUPPRESS_SEL = 'input, textarea, select, :disabled, [aria-disabled="true"], .is-future, .is-disabled, .has-tip';

const IDLE_SIZE = 18;
const IDLE_RADIUS = 9; // Exact half of 18px circle (never 999)
const HUG_PAD = 3;
const MAX_HUG_WIDTH = 460;
const MAX_HUG_HEIGHT = 140;

function getTargetBorderRadius(el, rect, pad) {
  const raw = parseFloat(getComputedStyle(el).borderRadius);
  const base = Number.isFinite(raw) ? raw : 8;
  const clampedBase = Math.min(Math.max(0, base), rect.height / 2);
  const padded = clampedBase + pad;
  return Math.min(padded, (rect.height + pad * 2) / 2);
}

function findMagneticTarget(node) {
  if (!(node instanceof Element)) return null;
  if (node.closest(SUPPRESS_SEL)) return null;
  const candidate = node.closest(MAGNETIC_SEL);
  if (!candidate || candidate.closest(SUPPRESS_SEL)) return null;
  const rect = candidate.getBoundingClientRect();
  if (
    rect.width <= 0 ||
    rect.height <= 0 ||
    rect.width > MAX_HUG_WIDTH ||
    rect.height > MAX_HUG_HEIGHT
  ) {
    return null;
  }
  return candidate;
}

export function initMagneticCursor() {
  if (typeof window === 'undefined' || !window.matchMedia) return;
  if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  if (document.getElementById('kpMagneticCursor')) return;

  const cursorEl = document.createElement('div');
  cursorEl.id = 'kpMagneticCursor';
  cursorEl.className = 'kp-magnetic-cursor';
  cursorEl.setAttribute('aria-hidden', 'true');
  document.body.appendChild(cursorEl);

  let visible = false;
  let mx = -100;
  let my = -100;
  let cx = -100;
  let cy = -100;
  let cw = IDLE_SIZE;
  let ch = IDLE_SIZE;
  let cr = IDLE_RADIUS;
  let lastWrittenW = '';
  let lastWrittenH = '';
  let lastWrittenR = '';
  let hoverEl = null;
  let rafId = null;
  let lastTs = 0;

  function scheduleTick() {
    if (rafId === null) {
      lastTs = 0;
      rafId = requestAnimationFrame(tick);
    }
  }

  function hideCursor() {
    visible = false;
    hoverEl = null;
    lastTs = 0;
    cursorEl.classList.remove('is-visible', 'is-hover', 'is-down');
  }

  function evaluateTargetAt(target) {
    if (target instanceof Element && target.closest(SUPPRESS_SEL)) {
      hideCursor();
      return;
    }
    if (!visible && mx >= 0 && my >= 0) {
      cx = mx - IDLE_SIZE / 2;
      cy = my - IDLE_SIZE / 2;
      cw = IDLE_SIZE;
      ch = IDLE_SIZE;
      cr = IDLE_RADIUS;
    }
    visible = true;
    hoverEl = findMagneticTarget(target);
    cursorEl.classList.add('is-visible');
    cursorEl.classList.toggle('is-hover', Boolean(hoverEl));
    scheduleTick();
  }

  function tick(ts) {
    const dt = lastTs ? Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000)) : 1 / 60;
    lastTs = ts;

    if (hoverEl && (!hoverEl.isConnected || hoverEl.offsetParent === null)) {
      hoverEl = null;
      cursorEl.classList.remove('is-hover');
    }

    let tx = mx - IDLE_SIZE / 2;
    let ty = my - IDLE_SIZE / 2;
    let tw = IDLE_SIZE;
    let th = IDLE_SIZE;
    let tr = IDLE_RADIUS;

    if (hoverEl) {
      const rect = hoverEl.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) {
        hoverEl = null;
        cursorEl.classList.remove('is-hover');
      } else {
        tx = rect.left - HUG_PAD;
        ty = rect.top - HUG_PAD;
        tw = rect.width + HUG_PAD * 2;
        th = rect.height + HUG_PAD * 2;
        tr = getTargetBorderRadius(hoverEl, rect, HUG_PAD);
      }
    }

    // Frame-rate-independent exponential smoothing (identical silky wrap across 60Hz/144Hz/240Hz)
    const posSpeed = hoverEl ? 13 : 16;
    const alpha = 1 - Math.exp(-posSpeed * dt);
    const radAlpha = 1 - Math.exp(-16 * dt);

    cx += (tx - cx) * alpha;
    cy += (ty - cy) * alpha;
    cw += (tw - cw) * alpha;
    ch += (th - ch) * alpha;
    cr += (tr - cr) * radAlpha;

    cursorEl.style.transform = `translate3d(${cx.toFixed(2)}px, ${cy.toFixed(2)}px, 0)`;
    const nextW = `${cw.toFixed(2)}px`;
    const nextH = `${ch.toFixed(2)}px`;
    const nextR = `${cr.toFixed(2)}px`;
    if (nextW !== lastWrittenW) {
      cursorEl.style.width = nextW;
      lastWrittenW = nextW;
    }
    if (nextH !== lastWrittenH) {
      cursorEl.style.height = nextH;
      lastWrittenH = nextH;
    }
    if (nextR !== lastWrittenR) {
      cursorEl.style.borderRadius = nextR;
      lastWrittenR = nextR;
    }

    const settled =
      Math.abs(tx - cx) < 0.25 &&
      Math.abs(ty - cy) < 0.25 &&
      Math.abs(tw - cw) < 0.25 &&
      Math.abs(th - ch) < 0.25 &&
      Math.abs(tr - cr) < 0.15;

    if (settled && !hoverEl) {
      cx = tx;
      cy = ty;
      cw = tw;
      ch = th;
      cr = tr;
      cursorEl.style.transform = `translate3d(${cx.toFixed(2)}px, ${cy.toFixed(2)}px, 0)`;
      const snapW = `${cw.toFixed(2)}px`;
      const snapH = `${ch.toFixed(2)}px`;
      const snapR = `${cr.toFixed(2)}px`;
      if (snapW !== lastWrittenW) { cursorEl.style.width = snapW; lastWrittenW = snapW; }
      if (snapH !== lastWrittenH) { cursorEl.style.height = snapH; lastWrittenH = snapH; }
      if (snapR !== lastWrittenR) { cursorEl.style.borderRadius = snapR; lastWrittenR = snapR; }
    }

    if (visible && (!settled || hoverEl)) {
      rafId = requestAnimationFrame(tick);
    } else {
      rafId = null;
      lastTs = 0;
    }
  }

  document.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType && e.pointerType !== 'mouse' && e.pointerType !== 'pen') {
        hideCursor();
        return;
      }
      mx = e.clientX;
      my = e.clientY;
      evaluateTargetAt(e.target);
    },
    { passive: true }
  );

  document.addEventListener(
    'pointerdown',
    (e) => {
      if (e.pointerType && e.pointerType !== 'mouse' && e.pointerType !== 'pen') return;
      if (visible) cursorEl.classList.add('is-down');
    },
    { passive: true }
  );

  window.addEventListener(
    'pointerup',
    () => {
      cursorEl.classList.remove('is-down');
    },
    { passive: true }
  );

  document.documentElement.addEventListener('pointerleave', hideCursor);
  window.addEventListener('blur', hideCursor);

  window.addEventListener(
    'scroll',
    () => {
      if (!visible || mx < 0 || my < 0) return;
      const under = document.elementFromPoint(mx, my);
      if (under) evaluateTargetAt(under);
    },
    { capture: true, passive: true }
  );
}
