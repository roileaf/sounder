/**
 * Range inputs show their filled part with a CSS gradient driven by --fill.
 * Paint them once on render and keep them painted while they are dragged.
 */
export function paintRanges(root) {
  for (const input of root.querySelectorAll('input[type="range"]')) {
    paint(input);
    if (!input.dataset.sounderPainted) {
      input.dataset.sounderPainted = '1';
      input.addEventListener('input', () => paint(input));
    }
  }
}

function paint(input) {
  const min = Number(input.min) || 0;
  const max = Number(input.max) || 1;
  const pct = ((Number(input.value) - min) / (max - min || 1)) * 100;
  input.style.setProperty('--fill', `${Math.max(0, Math.min(100, pct))}%`);
}

/**
 * Text cut off with an ellipsis gets its full text as a tooltip, and only when it is cut off.
 * Mark it with data-sounder-overflow. Foundry reads data-tooltip-* when the pointer enters an
 * element (listening on the body), so fill it in just before, from the window.
 */
export function installOverflowTooltips() {
  window.addEventListener(
    'pointerenter',
    (event) => {
      const el = event.target;
      if (!(el instanceof HTMLElement) || !el.hasAttribute('data-sounder-overflow')) return;
      if (el.scrollWidth > el.clientWidth + 1) el.dataset.tooltipText = el.textContent.trim().replace(/\s+/g, ' ');
      else delete el.dataset.tooltipText;
    },
    { capture: true, passive: true },
  );
}
