// The size switch in a maths label (src/editors/math-label.ts): \small typed in the label box or a maths field of the
// Graph, Automata, K-map, Timing, Feynman and 3D editors is written before the formula (\small $x$), not inside it
// ($\small x$, which TeX skips with a warning), and shown back at the start of the box.
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const result = await build({ entryPoints: ['src/editors/math-label.ts'], bundle: true, write: false, format: 'esm' });
const { aroundSize } = await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString('base64')}`);

const wrap = (t) => aroundSize(t, (r) => (r.trim() ? `$${r.trim()}$` : ''));
const unwrap = (t) => aroundSize(t, (r) => { const m = /^\$([\s\S]*)\$$/.exec(r.trim()); return m ? m[1] : r; });

assert.equal(wrap('x'), '$x$', 'no switch: as before');
assert.equal(wrap(''), '', 'empty stays empty');
assert.equal(wrap('\\small x'), '\\small $x$', 'the switch goes before the formula');
assert.equal(wrap('\\Large  x+y'), '\\Large $x+y$');
assert.equal(wrap('\\small'), '\\small', 'only the switch: kept as typed');
assert.equal(wrap('\\smallint x'), '$\\smallint x$', 'a longer command is maths');
assert.equal(wrap('\\tiny\\alpha'), '\\tiny $\\alpha$', 'a switch straight before a command');
assert.equal(unwrap('\\small $x$'), '\\small x', 'shown back at the start of the box');
assert.equal(unwrap('$x$'), 'x');
assert.equal(wrap(unwrap('\\footnotesize $a_1$')), '\\footnotesize $a_1$', 'round trip');
assert.equal(aroundSize('\\small \\(x\\)', (r) => r.replace(/^\\\(([\s\S]*)\\\)$/, '$1')), '\\small x', 'other delimiters');

console.log('[PASSED] math-label: a size switch goes before a maths label\'s formula, and back at the start of its box');
