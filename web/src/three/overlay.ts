/**
 * Rótulos HTML encima de una escena (canvas o three). Siempre con `textContent`: los nombres de
 * producto vienen del feed y nunca se interpretan como HTML.
 */

export function addLabel(
  overlay: HTMLElement,
  text: string,
  { className = "vs-lb", strong }: { className?: string; strong?: string } = {},
): HTMLSpanElement {
  const el = document.createElement("span");
  el.className = className;
  if (strong !== undefined) {
    const b = document.createElement("b");
    b.textContent = strong;
    el.append(b, document.createTextNode(` ${text}`));
  } else {
    el.textContent = text;
  }
  overlay.append(el);
  return el;
}

/** Coloca un rótulo en píxeles CSS del recuadro. */
export function placeAt(el: HTMLElement, x: number, y: number, transform?: string) {
  el.style.left = `${x}px`;
  el.style.top = `${y}px`;
  if (transform !== undefined) el.style.transform = transform;
}
