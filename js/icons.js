/**
 * CarbonGlobe — icons
 * Tabler Icons v3.59.0 (https://tabler.io/icons), MIT License,
 * Copyright (c) 2020-2026 Paweł Kuna. Full licence text: licenses/tabler-icons.txt
 *
 * The SVG bodies are inlined (not a sprite file) so they work over file:// and can be
 * drawn onto the map canvas. Usage:
 *   CG.icons.html('plane')                     → '<svg class="icon">…</svg>' (uses currentColor)
 *   CG.icons.html('dot', { color: '#ef4444' }) → coloured
 *   CG.icons.draw(ctx, 'plane', x, y, 24)      → draws onto a canvas (map badges)
 */
window.CG = window.CG || {};

CG.icons = (() => {
  const ICONS = {
    plane: { filled: false, body: '<path d="M16 10h4a2 2 0 0 1 0 4h-4l-4 7h-3l2 -7h-4l-2 2h-3l2 -4l-2 -4h3l2 2h4l-2 -7h3l4 7"/>' },
    train: { filled: false, body: '<path d="M21 13c0 -3.87 -3.37 -7 -10 -7h-8"/><path d="M3 15h16a2 2 0 0 0 2 -2"/><path d="M3 6v5h17.5"/><path d="M3 11v4"/><path d="M8 11v-5"/><path d="M13 11v-4.5"/><path d="M3 19h18"/>' },
    car: { filled: false, body: '<path d="M5 17a2 2 0 1 0 4 0a2 2 0 1 0 -4 0"/><path d="M15 17a2 2 0 1 0 4 0a2 2 0 1 0 -4 0"/><path d="M5 17h-2v-6l2 -5h9l4 5h1a2 2 0 0 1 2 2v4h-2m-4 0h-6m-6 -6h15m-6 0v-5"/>' },
    ecar: { filled: false, body: '<path d="M18 7l-1 1"/><path d="M14 11h1a2 2 0 0 1 2 2v3a1.5 1.5 0 0 0 3 0v-7l-3 -3"/><path d="M4 20v-14a2 2 0 0 1 2 -2h6a2 2 0 0 1 2 2v14"/><path d="M9 11.5l-1.5 2.5h3l-1.5 2.5"/><path d="M3 20l12 0"/><path d="M4 8l10 0"/>' },
    bus: { filled: false, body: '<path d="M4 17a2 2 0 1 0 4 0a2 2 0 1 0 -4 0"/><path d="M16 17a2 2 0 1 0 4 0a2 2 0 1 0 -4 0"/><path d="M4 17h-2v-11a1 1 0 0 1 1 -1h14a5 7 0 0 1 5 7v5h-2m-4 0h-8"/><path d="M16 5l1.5 7l4.5 0"/><path d="M2 10l15 0"/><path d="M7 5l0 5"/><path d="M12 5l0 5"/>' },
    'file-plus': { filled: false, body: '<path d="M14 3v4a1 1 0 0 0 1 1h4"/><path d="M17 21h-10a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2h7l5 5v11a2 2 0 0 1 -2 2"/><path d="M12 11l0 6"/><path d="M9 14l6 0"/>' },
    save: { filled: false, body: '<path d="M6 4h10l4 4v10a2 2 0 0 1 -2 2h-12a2 2 0 0 1 -2 -2v-12a2 2 0 0 1 2 -2"/><path d="M10 14a2 2 0 1 0 4 0a2 2 0 1 0 -4 0"/><path d="M14 4l0 4l-6 0l0 -4"/>' },
    'folder-open': { filled: false, body: '<path d="M5 19l2.757 -7.351a1 1 0 0 1 .936 -.649h12.307a1 1 0 0 1 .986 1.164l-.996 5.211a2 2 0 0 1 -1.964 1.625h-14.026a2 2 0 0 1 -2 -2v-11a2 2 0 0 1 2 -2h4l3 3h7a2 2 0 0 1 2 2v2"/>' },
    'arrow-right': { filled: false, body: '<path d="M5 12l14 0"/><path d="M13 18l6 -6"/><path d="M13 6l6 6"/>' },
    leaf: { filled: false, body: '<path d="M5 21c.5 -4.5 2.5 -8 7 -10"/><path d="M9 18c6.218 0 10.5 -3.288 11 -12v-2h-4.014c-9 0 -11.986 4 -12 9c0 1 0 3 2 5h3l.014 0"/>' },
    'map-pin': { filled: false, body: '<path d="M9 11a3 3 0 1 0 6 0a3 3 0 0 0 -6 0"/><path d="M17.657 16.657l-4.243 4.243a2 2 0 0 1 -2.827 0l-4.244 -4.243a8 8 0 1 1 11.314 0"/>' },
    user: { filled: false, body: '<path d="M8 7a4 4 0 1 0 8 0a4 4 0 0 0 -8 0"/><path d="M6 21v-2a4 4 0 0 1 4 -4h4a4 4 0 0 1 4 4v2"/>' },
    x: { filled: false, body: '<path d="M18 6l-12 12"/><path d="M6 6l12 12"/>' },
    check: { filled: false, body: '<path d="M5 12l5 5l10 -10"/>' },
    'round-trip': { filled: false, body: '<path d="M21 17l-18 0"/><path d="M6 10l-3 -3l3 -3"/><path d="M3 7l18 0"/><path d="M18 20l3 -3l-3 -3"/>' },
    focus: { filled: false, body: '<path d="M11.5 12a.5 .5 0 1 0 1 0a.5 .5 0 1 0 -1 0" fill="currentColor"/><path d="M5 12a7 7 0 1 0 14 0a7 7 0 1 0 -14 0"/><path d="M12 3l0 2"/><path d="M3 12l2 0"/><path d="M12 19l0 2"/><path d="M19 12l2 0"/>' },
    plus: { filled: false, body: '<path d="M12 5l0 14"/><path d="M5 12l14 0"/>' },
    info: { filled: false, body: '<path d="M3 12a9 9 0 1 0 18 0a9 9 0 0 0 -18 0"/><path d="M12 9h.01"/><path d="M11 12h1v4h1"/>' },
    dot: { filled: true, body: '<path d="M7 3.34a10 10 0 1 1 -4.995 8.984l-.005 -.324l.005 -.324a10 10 0 0 1 4.995 -8.336z"/>' },
  };

  function _svg(name, extra = '', color = 'currentColor') {
    const icon = ICONS[name];
    if (!icon) return '';
    const paint = icon.filled
      ? `fill="${color}"`
      : `fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"`;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" ${paint}${extra}>${icon.body}</svg>`;
  }

  /** Inline SVG for HTML templates. Size follows font-size (1em), colour follows text colour. */
  function html(name, { color, cls = '', title } = {}) {
    const extra = ` class="icon icon-${name}${cls ? ' ' + cls : ''}"` +
                  (title ? ` role="img" aria-label="${title}"` : ' aria-hidden="true"') +
                  (color ? ` style="color:${color}"` : '');
    return _svg(name, extra);
  }

  /**
   * Draws an icon straight onto a canvas (24×24 units at x, y, scaled by `size / 24`).
   * Uses Path2D, so it is synchronous: no image loading, no canvas tainting.
   */
  function draw(ctx, name, x, y, size = 24, color = '#0f172a') {
    const icon = ICONS[name];
    if (!icon) return;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(size / 24, size / 24);
    ctx.lineWidth   = 2;
    ctx.lineCap     = 'round';
    ctx.lineJoin    = 'round';
    ctx.strokeStyle = color;
    ctx.fillStyle   = color;
    for (const [, d] of icon.body.matchAll(/<path d="([^"]+)"/g)) {
      const path = new Path2D(d);
      if (icon.filled) ctx.fill(path); else ctx.stroke(path);
    }
    ctx.restore();
  }

  return { html, draw, has: name => name in ICONS };
})();
