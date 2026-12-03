// Shows a picked colour on a ColourButton (.cbtn and its .cval) while the picker is open, before the panel is drawn
// again. The name goes into the text node Svelte made rather than through textContent: textContent puts a new node in
// its place, Svelte goes on writing to the old one, and the field keeps showing this colour's name for every object
// selected after it. Svelte skips a value equal to the last one it wrote, so the panel must still be drawn again from
// the model once the colour is set (on input or when the picker closes), or the next object with the old colour keeps
// this one's swatch and name.
export function paintColourButton(btn: Element, css: string, none: boolean, label: string) {
  btn.classList.toggle('none', none);
  const sw = btn.querySelector('span');
  if (sw) sw.style.background = css;
  const cv = btn.parentElement?.querySelector('.cval');
  if (!cv) return;
  const node = cv.firstChild;
  if (node && node.nodeType === Node.TEXT_NODE && !node.nextSibling) node.nodeValue = label;
  else cv.textContent = label;
}
