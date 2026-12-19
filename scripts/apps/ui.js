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
