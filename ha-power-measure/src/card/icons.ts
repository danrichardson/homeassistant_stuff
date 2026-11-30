// Small inline SVG icons (no icon font, no network). 24x24 viewBox, drawn with
// currentColor so they follow the Home Assistant theme.

import { html, svg, type TemplateResult } from "lit";

const icon = (size: number, inner: TemplateResult): TemplateResult =>
  html`<svg viewBox="0 0 24 24" width=${size} height=${size} fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;

/** Magnifier with a plus: zoom in. */
export const iconZoomIn = icon(20, svg`<circle cx="10.5" cy="10.5" r="6"></circle><path d="M15 15l5 5M8 10.5h5M10.5 8v5"></path>`);

/** Magnifier with a minus: undo the zoom. */
export const iconZoomOut = icon(20, svg`<circle cx="10.5" cy="10.5" r="6"></circle><path d="M15 15l5 5M8 10.5h5"></path>`);

/** Two bars with a double arrow between them: measure a span. */
export const iconMeasure = icon(20, svg`<path d="M4 5v14M20 5v14M7 12h10M7 12l3-3M7 12l3 3M17 12l-3-3M17 12l-3 3"></path>`);

/** Clock: type the times in. */
export const iconClock = icon(20, svg`<circle cx="12" cy="12" r="8.5"></circle><path d="M12 7v5l3 2"></path>`);

/** Small "i" in a circle: more information. */
export const iconInfo = icon(16, svg`<circle cx="12" cy="12" r="9"></circle><path d="M12 11v6"></path><path d="M12 7.6v.1" stroke-width="2.6"></path>`);

/** A cross: clear the selection. */
export const iconClose = icon(16, svg`<path d="M6 6l12 12M18 6L6 18"></path>`);

/** Plus: add another range. */
export const iconPlus = icon(18, svg`<path d="M12 5v14M5 12h14"></path>`);
