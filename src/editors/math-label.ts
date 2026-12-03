// A label edited as maths (the label box and the maths fields of the block editors) may start with a size switch:
// \small is text, not maths ($\small x$ is an error TeX skips and the label keeps its size), so it is written before
// the formula (\small $x$) and shown back at the start of the box (\small x).

const LEAD = /^\s*\\(?:tiny|scriptsize|footnotesize|small|normalsize|large|Large|LARGE|huge|Huge)(?![A-Za-z])\s*/;

/** `f` applied to what follows a leading size switch, the switch put back before it (only the switch when that is
 * empty); `f(t)` when `t` has none */
export function aroundSize(t: string, f: (rest: string) => string): string {
  const s = String(t ?? ''), m = LEAD.exec(s);
  if (!m) return f(s);
  const body = f(s.slice(m[0].length));
  return body ? `${m[0].trim()} ${body}` : m[0].trim();
}
