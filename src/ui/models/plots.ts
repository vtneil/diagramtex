import { captions } from '../../i18n/messages';
import { message as msg } from '../../i18n';
import { runtime as TD } from '../../runtime';
import { CMAPS, usesExprOnly, usesDataOnly, GRID_KINDS, evalSeries, withVars, KINDS3, KINDS2, MARKS, KIND_DEF, newSeries, seriesColours, recolour, isAcross, layBars } from '../../domain/plots.ts';
import { axisLook, balanced, DASHES, HATCHES } from '../../domain/plot-parts';
import { ROLES, type Role } from '../../domain/plot-data';
import { PALETTES } from '../../domain/palettes';
import type { FormRow } from '../forms';
import { row, section, errors, help, txAttrs, captioned } from '../forms';

TD.panels = TD.panels || {};
// the plots with points, whose lines, marks, values and error bars the panel sets
const POINTS = ['line', 'scatter', 'area', 'bar'], isCurve = (q: any) => ['line', 'area', 'scatter'].includes(q.kind);
const DASH_CAPTION: Record<string, any> = { solid: msg('plot.solid', 'Solid'), dashed: msg('plot.dashed', 'Dashed'), dotted: msg('plot.dotted', 'Dotted') };
const ROLE: Record<Role, any> = { x: msg('plot.role.x', 'x values'), y: msg('plot.role.y', 'Series'), err: msg('plot.role.err', '± error'), plus: msg('plot.role.plus', '+ error'), minus: msg('plot.role.minus', '− error'), xerr: msg('plot.role.xerr', '± x error'), skip: msg('plot.role.skip', 'Not used') };
const KIND: Record<string, any> = {
  line: msg('plot.kind.line', 'Line  y = f(x)'), scatter: msg('plot.kind.scatter', 'Scatter / points'), area: msg('plot.kind.area', 'Area'), bar: msg('plot.kind.bar', 'Bar'), contour: msg('plot.kind.contour', 'Contour'), heatmap: msg('plot.kind.heatmap', 'Heatmap'),
  ineq: msg('plot.kind.ineq', 'Inequality  y < f(x)'), between: msg('plot.kind.between', 'Region  f(x) < y < g(x)'), xofy: 'x = f(y)', param: msg('plot.kind.param', 'Parametric (x(t), y(t))'), polar: msg('plot.kind.polar', 'Polar  r(θ)'),
  implicit: msg('plot.kind.implicit', 'Implicit  F(x, y) = 0'), fill: msg('plot.kind.fill', 'Fill between two series'), key: msg('plot.kind.key', 'Legend entry only'), vectors: msg('plot.kind.vectors', 'Vectors'), field: msg('plot.kind.field', 'Vector field'), phase: msg('plot.kind.phase', 'Phase portrait'),
  surface: msg('plot.kind.surface', 'Surface'), mesh: msg('plot.kind.mesh', 'Mesh'), param3d: msg('plot.kind.param3d', 'Parametric surface'), curve3d: msg('plot.kind.curve3d', 'Space curve'), scatter3d: msg('plot.kind.scatter3d', 'Scatter 3D'),
};
const HATCH: Record<string, any> = { 'vertical lines': msg('color.pat.vlines', 'Vertical lines'), 'horizontal lines': msg('color.pat.hlines', 'Horizontal lines'), grid: msg('color.pat.grid', 'Grid'), 'north east lines': msg('color.pat.ne', 'North-east lines'), 'north west lines': msg('color.pat.nw', 'North-west lines'), crosshatch: msg('color.pat.cross', 'Crosshatch'), bricks: msg('color.pat.bricks', 'Bricks'), dots: msg('color.pat.dots', 'Dots') };
const FILL = 1000; // (a colour row's index past it: the series' fill, not its line)
/** A series' name for another to name it by (name path), given when it has none. */
function pathName(s: any, i: number) {
  const ser = s.series[i];
  if (!ser.namePath) { let k = i + 1; while (s.series.some((q: any) => q.namePath === `s${k}`)) k++; ser.namePath = `s${k}`; }
  return ser.namePath;
}
TD.panels.plot = {
    model(s) {
      const I = (key: any, value: any, attrs = {}, type = 'text', caps: Record<string, any> = {}) => captioned({ kind: 'input' as const, value: value ?? '', attrs: txAttrs({ type, 'data-p': key, ...attrs }) }, caps);
      const AUTO = { placeholder: msg('plot.auto', 'auto') };
      const S = (key: any, options: any, value: any) => ({ kind: 'select' as const, value, options, attrs: { 'data-p': key } });
      const C = (key: any, checked: any) => ({ kind: 'input' as const, value: '', checked: !!checked, attrs: { type: 'checkbox', 'data-p': key } });
      const is3 = s.dim === 3;
      const axis: FormRow[] = [row(captions["ui.title"], I('title', s.title, { 'data-tx': 'text' })), row(msg('plot.xlabel', 'x label'), I('xlabel', s.xlabel, { 'data-tx': 'text' })), row(msg('plot.ylabel', 'y label'), I('ylabel', s.ylabel, { 'data-tx': 'text' }))];
      if (is3) axis.push(row(msg('plot.zlabel', 'z label'), I('zlabel', s.zlabel, { 'data-tx': 'text' })));
      axis.push(row(msg('plot.xrange', 'x range'), I('xmin', s.xmin, { placeholder: 'auto' }, 'text', AUTO), I('xmax', s.xmax, { placeholder: 'auto' }, 'text', AUTO)), row(msg('plot.yrange', 'y range'), I('ymin', s.ymin, { placeholder: 'auto' }, 'text', AUTO), I('ymax', s.ymax, { placeholder: 'auto' }, 'text', AUTO)));
      if (is3) axis.push(row(msg('plot.zrange', 'z range'), I('zmin', s.zmin, { placeholder: 'auto' }, 'text', AUTO), I('zmax', s.zmax, { placeholder: 'auto' }, 'text', AUTO)), row(msg('form.view', 'View (az, el)'), I('view0', s.view?.[0] ?? 25, { step: '5' }, 'number'), I('view1', s.view?.[1] ?? 30, { step: '5' }, 'number')));
      else axis.push(row(msg('plot.axisLines', 'Axis lines'), S('axisLines', [['box', msg('plot.axis.box', 'Box')], ['left', msg('plot.axis.left', 'Left (arrows)')], ['middle', msg('plot.axis.middle', 'Middle (through 0)')]], s.axisLines)),
        ...(s.axisLines !== 'middle' ? [row(msg('plot.yside', 'y axis'), S('yside', [['left', msg('plot.yside.left', 'On the left')], ['right', msg('plot.yside.right', 'On the right')]], s.yRight ? 'right' : 'left'))] : []),
        row(msg('plot.xnumbers', 'x numbers'), C('xnumbers', !s.xticklabelsNone)), row(msg('plot.ynumbers', 'y numbers'), C('ynumbers', !s.yticklabelsNone)));
      if (!is3) {
        axis.push(row(msg('plot.scale', 'Axis scale'), S('scale', [['', msg('plot.scale.linear', 'Linear')], ['x', msg('plot.scale.x', 'Log x')], ['y', msg('plot.scale.y', 'Log y')], ['xy', msg('plot.scale.xy', 'Log x and y')]], (s.xlog ? 'x' : '') + (s.ylog ? 'y' : ''))));
        // (a logarithmic axis has its own minor ticks, at 2, 3 … 9)
        for (const a of ['x', 'y'] as const) if (!s[a + 'log']) axis.push(row(a === 'x' ? msg('plot.xminor', 'x minor ticks') : msg('plot.yminor', 'y minor ticks'), I(a + 'minor', s[a + 'minor'] || '', { min: '0', max: '9', placeholder: '0' }, 'number')));
      }
      // the axis' other pgfplots options, as written; what the drawing doesn't follow is named
      const bad = !balanced(String(s.opts || '')), look = bad || is3 ? null : axisLook(s.opts), undrawn = look?.undrawn || [], own = s.legendPos === 'default' && !!look?.legend.at;
      axis.push(row(captions["ui.grid"], is3 ? C('grid', s.grid) : S('gridMode', [['none', msg('plot.grid.none', 'None')], ['major', msg('plot.grid.major', 'At ticks')], ['both', msg('plot.grid.both', 'At all ticks')], ['x', msg('plot.grid.x', 'x ticks only')], ['y', msg('plot.grid.y', 'y ticks only')]], !s.grid ? 'none' : s.gridOnly || (s.gridMinor ? 'both' : 'major'))), row(captions["ui.variables"], I('vars', s.vars || '', { placeholder: 'a = 2, b = 0.5', spellcheck: 'false', title: 'Constants for every function and domain' }, 'text', { title: msg('plot.vars.title', 'Constants for every function and domain') })),
        row(msg('plot.colormap', 'Colour map'), S('colormap', [...(s.cmap ? [['', msg('plot.colormap.own', 'The file’s own')]] : []), ...Object.keys(CMAPS).map(k => [k, k])], s.cmap ? '' : s.colormap)), row(msg('plot.colorbar', 'Colour bar'), C('colorbar', s.colorbar)),
        row(msg('plot.legend', 'Legend'), S('legendPos', [...(own ? [['default', msg('plot.legend.own', 'In other options')]] : []), ['north east', msg('plot.legend.ne', 'Top right')], ['north west', msg('plot.legend.nw', 'Top left')], ['south east', msg('plot.legend.se', 'Bottom right')], ['south west', msg('plot.legend.sw', 'Bottom left')], ['outer north east', msg('plot.legend.out', 'Outside right')], ['none', msg('plot.legend.hidden', 'Hidden')]], own || s.legendPos !== 'default' ? s.legendPos : 'north east')));
      if (!is3) axis.push(row(msg('plot.palette', 'Series colours'), S('palette', [['', msg('plot.palette.standard', 'Standard')], ...PALETTES.map((p) => [p.key, p.name])], s.palette || '')));
      // bars all stand up or all lie down; series on top of each other
      const bars = is3 ? [] : s.series.filter((q: any) => q.kind === 'bar');
      if (bars.length && bars.every((q: any) => q.source === 'data')) axis.push(row(msg('plot.bars', 'Bars'), S('bars', [['', msg('plot.bars.up', 'Upright')], ['across', msg('plot.bars.across', 'Sideways')]], bars.some(isAcross) ? 'across' : '')));
      if (!is3 && (s.stack || s.series.filter((q: any) => POINTS.includes(q.kind)).length > 1)) axis.push(row(msg('plot.stack', 'Stacked'), C('stack', s.stack)));
      axis.push(row(msg('plot.opts', 'Other options'), I('opts', s.opts || '', { spellcheck: 'false', placeholder: 'tick align=outside', title: 'pgfplots options, as in \\begin{axis}[…]' }, 'text', { title: msg('plot.opts.title', 'pgfplots options, as in \\begin{axis}[…]') })));
      if (bad) axis.push(...errors(msg('plot.opts.bad', 'Brackets don’t match')));
      else if (undrawn.length) axis.push(help(msg('plot.opts.undrawn', 'In the LaTeX only, not drawn here: '), { code: undrawn.join(', ') }));
      const sections = [section(msg('plot.axis', 'Axis'), axis, 'sec')];
      // the data file its series come from: what each column is for
      if (s.sheet && !is3) sections.push({ ...section(msg('plot.sheet', 'Data: {name}', { name: String(s.sheet.name) }), s.sheet.heads.map((h: string, c: number) =>
        row(h || msg('plot.column', 'Column {n}', { n: c + 1 }), S(`role:${c}`, ROLES.map((q) => [q, ROLE[q]]), s.sheet.roles[c])))), remove: { action: 'rmsheet', index: 0, title: msg('plot.removeSheet', 'Forget the file, keep its series') } });
      s.series.forEach((ser: any, i: any) => {
        const inp = (key: any, value: any, attrs = {}, type = 'text') => ({ kind: 'input' as const, value: value ?? '', attrs: txAttrs({ type, 'data-i': i, 'data-sk': key, ...attrs }) });
        const sel = (key: any, options: any, value: any) => ({ kind: 'select' as const, value, options, attrs: { 'data-i': i, 'data-sk': key } });
        const exprOnly = usesExprOnly(ser.kind), dataOnly = usesDataOnly(ser.kind), useExpr = exprOnly || (!dataOnly && ser.source !== 'data');
        const grid = GRID_KINDS.includes(ser.kind), result = evalSeries(withVars(ser, s.vars));
        const rows: FormRow[] = [row(captions["ui.type"], sel('kind', (is3 ? KINDS3 : KINDS2).map(([k, v]) => [k, KIND[k] ?? v]), ser.kind))];
        if (ser.kind === 'key') rows.push(row(msg('plot.key', 'Picture'), sel('key', [['line', msg('plot.key.line', 'Line')], ['scatter', msg('plot.key.marks', 'Marks')], ['area', msg('plot.key.area', 'Box')], ['ybar', msg('plot.key.bars', 'Bars')], ['xbar', msg('plot.key.across', 'Bars sideways')]], ser.key || 'line')));
        else if (!exprOnly && !dataOnly && ser.kind !== 'fill') rows.push(row(captions["ui.source"], sel('source', [['expr', msg('ui.function', 'Function')], ['data', msg('plot.dataTable', 'Data table')]], ser.source)));
        const XD = msg('plot.xdomain', 'x domain'), YD = msg('plot.ydomain', 'y domain'), TR = msg('plot.trange', 't range');
        const labels = ({
          ineq: ['f(x)', null, XD], between: [msg('plot.lower', 'f(x) (lower)'), msg('plot.upper', 'g(x) (upper)'), XD], xofy: ['x = f(y)', null, YD],
          param: ['x(t)', 'y(t)', TR], polar: [msg('plot.polar', 'r(θ)  (use t)'), null, msg('plot.thetaRange', 'θ range')], implicit: ['F(x, y) = 0', null, XD, 1],
          field: ['dx = P(x, y)', 'dy = Q(x, y)', XD, 1], phase: ["x' = P(x, y)", "y' = Q(x, y)", XD, 1],
          param3d: ['x(u, v)', 'y(u, v)', msg('plot.urange', 'u range'), msg('plot.vrange', 'v range'), 'z(u, v)'], curve3d: ['x(t)', 'y(t)', TR, 0, 'z(t)'],
        } as Record<string, any>)[ser.kind];
        const points = !is3 && POINTS.includes(ser.kind), boxKey = ser.kind === 'key' && /^(area|.bar)$/.test(ser.key || ''), filled = !is3 && (ser.kind === 'bar' || ser.kind === 'area' || boxKey);
        // how many numbers a line of its data holds: x y, then the error bars'
        const cols = 'x y' + (ser.yerr?.by === 'data' ? ' ±y' : ser.yerr?.by === 'data2' ? ' +y −y' : '') + (ser.xerr?.by === 'data' ? ' ±x' : ser.xerr?.by === 'data2' ? ' +x −x' : '');
        if (ser.kind === 'fill') {
          const list = s.series.map((q: any, k: number) => [String(k), q.legend || msg('plot.series', 'Series {n}', { n: k + 1 })]).filter((_q: any, k: number) => k !== i && isCurve(s.series[k]));
          const of = (w: number) => { const v = ser.of?.[w]; return Array.isArray(v) ? 'path' : String(s.series.findIndex((q: any) => v && q.namePath === v)); };
          const opts = (w: number) => (of(w) === 'path' ? [['path', msg('plot.fill.path', 'A path in the axis')], ...list] : of(w) === '-1' ? [['-1', '–'], ...list] : list);
          rows.push(row(msg('plot.fill.from', 'From'), sel('of0', opts(0), of(0))), row(msg('plot.fill.to', 'To'), sel('of1', opts(1), of(1))),
            row(msg('plot.fill.range', 'x range'), inp('clip0', ser.clip?.[0] > -1e9 ? ser.clip[0] : '', { placeholder: 'auto' }), inp('clip1', ser.clip?.[1] < 1e9 ? ser.clip[1] : '', { placeholder: 'auto' })),
            row(captions["ui.color"], { kind: 'colour' as const, index: i, value: ser.fill || ser.color || 'none', css: TD.css(ser.fill || ser.color) }),
            row(msg('plot.fillOpacity', 'Fill opacity'), inp('fillOpacity', ser.fillOpacity ?? 1, { min: '0', max: '1', step: '0.05' }, 'number')));
        } else if (labels) {
          if (ser.kind === 'ineq') rows.push(row(msg('plot.relation', 'Relation'), sel('rel', [['<', 'y < f(x)'], ['<=', 'y ≤ f(x)'], ['>', 'y > f(x)'], ['>=', 'y ≥ f(x)']], ser.rel || '<')));
          rows.push(row(labels[0], inp('expr', ser.expr, { spellcheck: 'false' })));
          if (labels[1]) rows.push(row(labels[1], inp('expr2', ser.expr2 || '', { spellcheck: 'false' })));
          if (labels[4]) rows.push(row(labels[4], inp('expr3', ser.expr3 || '', { spellcheck: 'false' })));
          rows.push(row(labels[2], inp('domain0', ser.domain[0]), inp('domain1', ser.domain[1])));
          if (labels[3]) rows.push(row(typeof labels[3] === 'object' ? labels[3] : YD, inp('ydomain0', ser.ydomain[0]), inp('ydomain1', ser.ydomain[1])));
          rows.push(row(ser.kind === 'field' || ser.kind === 'phase' ? msg('plot.gridSide', 'Grid (per side)') : msg('plot.samples', 'Samples'), inp('samples', ser.samples, { min: '2' }, 'number')));
          if (ser.kind === 'ineq' || ser.kind === 'between') rows.push(row(msg('plot.fillOpacity', 'Fill opacity'), inp('fillOpacity', ser.fillOpacity ?? 0.25, { min: '0', max: '1', step: '0.05' }, 'number')));
        } else if (ser.kind === 'key') { /* nothing to plot */ } else if (ser.kind === 'vectors') {
          rows.push({ kind: 'column' as const, label: [msg('plot.vectors.a', 'One vector per line: '), { code: 'x y' }, msg('plot.vectors.b', ' (from the origin) or '), { code: 'x y u v' }, msg('plot.vectors.c', ' (from x, y)')], value: ser.data, attrs: { 'data-i': i, 'data-sk': 'data', spellcheck: 'false' } });
        } else if (useExpr) {
          rows.push(row(grid ? 'z = f(x, y)' : 'y = f(x)', inp('expr', ser.expr, { spellcheck: 'false' })), row(XD, inp('domain0', ser.domain[0]), inp('domain1', ser.domain[1])));
          if (grid) rows.push(row(YD, inp('ydomain0', ser.ydomain[0]), inp('ydomain1', ser.ydomain[1])));
          rows.push(row(msg('plot.samples', 'Samples'), inp('samples', ser.samples, { min: '2' }, 'number')));
        } else rows.push({ kind: 'column' as const, label: [msg('plot.dataPerLine', 'Data ({cols} per line)', { cols: ser.kind === 'scatter3d' ? 'x y z' : cols })], value: ser.data, attrs: { 'data-i': i, 'data-sk': 'data', spellcheck: 'false' } });
        rows.push(...errors(result.error));
        if (ser.kind === 'contour') rows.push(row(msg('plot.levels', 'Levels'), inp('levels', ser.levels, { min: '1' }, 'number')));
        if (!['heatmap', 'contour', 'surface', 'param3d', 'fill'].includes(ser.kind) || ser.kind === 'contour') {
          if (!['contour', 'surface', 'heatmap', 'mesh'].includes(ser.kind)) rows.push(row(captions["ui.color"], { kind: 'colour' as const, index: i, value: ser.color || 'none', css: ser.color ? TD.css(ser.color) : 'transparent' }));
          if (filled) {
            const fill = ser.fill === 'none' ? 'none' : ser.fill || ser.color;
            rows.push(row(msg('plot.fill', 'Fill'), { kind: 'colour' as const, index: FILL + i, value: fill, css: fill === 'none' ? 'transparent' : TD.css(fill) }), row(msg('plot.hatch', 'Hatch'), sel('hatch', [['', msg('plot.hatch.none', 'None')], ...HATCHES.map((h) => [h, HATCH[h] || h])], ser.hatch?.name || '')));
          }
          rows.push(row(captions["ui.line.width"], inp('width', ser.width, { min: '0.25', step: '0.25' }, 'number')));
        }
        if (['line', 'area', 'ineq', 'between', 'xofy', 'param', 'polar', 'implicit', 'phase', 'curve3d'].includes(ser.kind) || (ser.kind === 'key' && !boxKey && ser.key !== 'scatter')) rows.push(row(msg('plot.dash', 'Dash'), sel('dash', DASHES.map((d) => [d, DASH_CAPTION[d] || d]), ser.dash)));
        if (!is3 && (ser.kind === 'line' || ser.kind === 'area')) rows.push(row(msg('plot.join', 'Joined'), sel('join', [['', msg('plot.join.straight', 'Straight')], ['smooth', msg('plot.join.smooth', 'Smooth')], ['left', msg('plot.join.steps', 'Steps')], ['right', msg('plot.join.stepsBefore', 'Steps before')], ['mid', msg('plot.join.stepsMid', 'Steps at midpoints')], ...(ser.kind === 'line' ? [['stem', msg('plot.join.stems', 'Stems')]] : [])], ser.steps || (ser.smooth ? 'smooth' : ''))));
        if (['line', 'scatter', 'scatter3d', ...(is3 ? [] : ['area'])].includes(ser.kind) || (ser.kind === 'key' && !boxKey)) {
          rows.push(row(msg('plot.marker', 'Marker'), sel('mark', MARKS, ser.mark)));
          if (!is3 && (ser.mark !== 'none' || ser.kind === 'scatter' || ser.key === 'scatter')) rows.push(row(msg('plot.markSize', 'Marker size'), inp('markSize', ser.markSize ?? 2, { min: '0.25', step: '0.25' }, 'number'), { kind: 'text' as const, text: 'pt', class: 'val' }));
        }
        if (ser.kind === 'bar') rows.push(row(msg('plot.barWidth', 'Bar width'), inp('barWidth', ser.barWidth, { min: '1' }, 'number'), { kind: 'text' as const, text: 'px', class: 'val' }));
        if (points) {
          const fromData = ser.source === 'data';
          for (const a of ['y', 'x'] as const) {
            if (ser.kind === 'bar' && a === (isAcross(ser) ? 'y' : 'x')) continue; // (a bar's error is along it)
            const e = ser[a + 'err'], own = e && (e.by === 'fixed' || e.by === 'percent');
            rows.push(row(a === 'y' ? msg('plot.yerr', 'y error bars') : msg('plot.xerr', 'x error bars'), sel(a + 'err', [['', msg('plot.err.none', 'None')], ['fixed', msg('plot.err.fixed', 'Fixed')], ['percent', msg('plot.err.percent', 'Percent')], ...(fromData ? [['data', msg('plot.err.data', 'From the data')], ['data2', msg('plot.err.data2', 'From the data, + and −')]] : [])], e?.by || ''),
              ...(own ? [inp(a + 'errv', e.v ?? '', { 'aria-label': a === 'y' ? 'y error' : 'x error' })] : [])));
          }
          rows.push(row(msg('plot.values', 'Show values'), { kind: 'input' as const, value: '', checked: !!ser.values, attrs: { type: 'checkbox', 'data-i': i, 'data-sk': 'values' } }));
          if (ser.opts) { rows.push(row(msg('plot.opts', 'Other options'), inp('opts', ser.opts, { spellcheck: 'false' }))); if (!balanced(String(ser.opts))) rows.push(...errors(msg('plot.opts.bad', 'Brackets don’t match'))); }
        }
        rows.push(row(msg('plot.legend', 'Legend'), inp('legend', ser.legend, { 'data-tx': 'text', placeholder: '(none)' })));
        // the list's order is the drawing order (later on top) and the legend's
        const tools = s.series.length > 1 ? [
          { action: 'serup', index: i, icon: 'moveUp' as const, title: msg('plot.moveSeriesUp', 'Move series up'), disabled: i === 0 },
          { action: 'serdown', index: i, icon: 'moveDown' as const, title: msg('plot.moveSeriesDown', 'Move series down'), disabled: i === s.series.length - 1 }] : undefined;
        sections.push({ ...section(msg('plot.series', 'Series {n}', { n: i + 1 }), rows), tools, remove: { action: 'rmser', index: i, title: msg('plot.removeSeries', 'Remove series') } });
      });
      sections.push({ class: 'sec', rows: [{ kind: 'button' as const, class: 'wide', action: 'addser', label: msg('plot.addSeries', '+ Add series') },
        ...(is3 ? [] : [{ kind: 'button' as const, class: 'wide', action: 'datafile', label: msg('plot.addFile', 'Add Series from File…') }]),
        help(msg('plot.help.use', 'Functions use '), { code: 'x' }, ...(is3 ? [', ', { code: 'y' }] : [' (', { code: 't' }, msg('plot.help.param', ' for parametric / polar, '), { code: 'y' }, msg('plot.help.fields', ' for x = f(y) and fields)')]),
          msg('plot.help.vars', ', your variables, '), { code: 'pi' }, ', ', { code: 'e' }, ', ', { code: '^' }, msg('plot.help.trig', ', sin, cos, tan, exp, ln, sqrt, abs… (radians)'))] });
      return { sections };
    },
    // returns true when the panel should be re-rendered
    apply(s, t) {
      if (t.dataset.p) {
        const k = t.dataset.p;
        if (k === 'view0' || k === 'view1') { s.view = [...(s.view || [25, 30])]; s.view[+k.slice(-1)] = parseFloat(t.value) || 0; return false; }
        // x numbers / y numbers: the ticks stay; only their labels go (xticklabels={})
        if (k === 'xnumbers' || k === 'ynumbers') { if (t.checked) delete s[k[0] + 'ticklabelsNone']; else s[k[0] + 'ticklabelsNone'] = true; return false; }
        if (k === 'yside') { if (t.value === 'right') s.yRight = true; else delete s.yRight; return false; }
        if (k === 'palette') { recolour(s, t.value); return true; }
        if (k === 'bars') { layBars(s, t.value === 'across'); return true; }
        if (k === 'stack') { if (t.checked) s.stack = true; else { delete s.stack; delete s.stackNeg; } return true; }
        if (k === 'colormap') { if (t.value) { s.colormap = t.value; delete s.cmap; } return true; }
        if (k === 'scale') { for (const a of ['x', 'y']) if (t.value.includes(a)) s[a + 'log'] = true; else delete s[a + 'log']; return true; }
        if (k === 'xminor' || k === 'yminor') { const v = Math.round(parseFloat(t.value)); if (v > 0) s[k] = Math.min(9, v); else delete s[k]; return false; }
        if (k === 'gridMode') {
          s.grid = t.value !== 'none';
          if (t.value === 'both') s.gridMinor = true; else if (t.value !== 'none') delete s.gridMinor;
          if (t.value === 'x' || t.value === 'y') s.gridOnly = t.value; else delete s.gridOnly;
          return false;
        }
        if (k === 'opts') { if (t.value.trim()) s.opts = t.value; else delete s.opts; return true; }
        if (k.startsWith('role:')) {
          const c = +k.slice(5), roles = [...s.sheet.roles] as Role[];
          roles[c] = t.value;
          if (t.value === 'x') roles.forEach((q, j) => { if (j !== c && q === 'x') roles[j] = 'skip'; }); // (one column of x values)
          s.sheet = { ...s.sheet, roles };
          TD.plotData.applySheet(s);
          return true;
        }
        s[k] = t.type === 'checkbox' ? t.checked : t.value;
        return false;
      }
      if (t.dataset.sk) {
        const ser = s.series[+t.dataset.i], k = t.dataset.sk;
        if (k.startsWith('domain') || k.startsWith('ydomain')) { const base = k.slice(0, -1); ser[base] = [...ser[base]]; ser[base][+k.slice(-1)] = t.value; return false; }
        if (['samples', 'width', 'levels', 'barWidth', 'markSize'].includes(k)) { const v = parseFloat(t.value); if (isFinite(v) && v > 0) ser[k] = v; return false; }
        if (k === 'fillOpacity') { const v = parseFloat(t.value); if (isFinite(v)) ser[k] = Math.max(0, Math.min(1, v)); return false; }
        if (k === 'hatch') { if (t.value) ser.hatch = { ...ser.hatch, name: t.value }; else delete ser.hatch; return false; }
        if (k === 'key') { if (t.value === 'line') delete ser.key; else ser.key = t.value; if (t.value === 'scatter' && ser.mark === 'none') ser.mark = '*'; return true; }
        if (k === 'values') { if (t.checked) ser.values = true; else delete ser.values; return false; }
        if (k === 'join') { delete ser.smooth; delete ser.steps; delete ser.tension; if (t.value === 'smooth') ser.smooth = true; else if (t.value) ser.steps = t.value; return false; }
        if (k === 'opts') { if (t.value.trim()) ser.opts = t.value; else delete ser.opts; return false; }
        if (k === 'yerr' || k === 'xerr') { if (!t.value) delete ser[k]; else ser[k] = { by: t.value, ...(t.value === 'percent' ? { v: '10' } : t.value === 'fixed' ? { v: ser[k]?.by === 'fixed' ? ser[k].v : '1' } : {}), ...(ser[k]?.dir ? { dir: ser[k].dir } : {}) }; return true; }
        if (k === 'yerrv' || k === 'xerrv') { const e = k.slice(0, 4); if (ser[e]) ser[e] = { ...ser[e], v: t.value }; return false; }
        if (k === 'of0' || k === 'of1') { const of = [...(ser.of || [null, null])], j = +t.value; if (t.value !== 'path' && j >= 0) of[+k.slice(-1)] = pathName(s, j); ser.of = of; return false; }
        if (k === 'clip0' || k === 'clip1') {
          const r = [...(ser.clip || [-1e9, 1e9])], v = TD.evalNumber(t.value, NaN);
          r[+k.slice(-1)] = Number.isFinite(v) ? v : k === 'clip0' ? -1e9 : 1e9;
          ser.clip = r[0] <= -1e9 && r[1] >= 1e9 ? null : r;
          return false;
        }
        if (k === 'kind' && t.value === 'fill' && ser.kind !== 'fill') {
          const near = s.series.map((_q: any, j: number) => j).filter((j: number) => s.series[j] !== ser && isCurve(s.series[j])).slice(0, 2);
          Object.assign(ser, { of: [0, 1].map((w) => (near[w] != null ? pathName(s, near[w]) : null)), reverse: 'auto', fillOpacity: 0.25, legend: '' });
        }
        if (k === 'kind' && t.value !== ser.kind) {
          delete ser.key;
          if (t.value === 'key') Object.assign(ser, { source: 'data', data: '', legend: ser.legend || 'Entry' });
          if (t.value === 'bar' && s.series.some((q: any) => q !== ser && isAcross(q))) ser.across = true; else delete ser.across;
        }
        if (k === 'kind' && KIND_DEF[t.value] && ser.kind !== t.value) Object.assign(ser, JSON.parse(JSON.stringify(KIND_DEF[t.value])));
        // data written over, or a function in its place: no longer the file's
        const freed = Number.isInteger(ser.from) && ((k === 'data' && t.value !== ser.data) || (k === 'source' && t.value !== 'data'));
        if (freed) TD.plotData.release(s, ser);
        ser[k] = t.value;
        return freed || k === 'kind' || k === 'source' || k === 'mark';
      }
      return false;
    },
    action(s, act, i) {
      if (act === 'addser') {
        const is3 = s.dim === 3, n = s.series.length, colours = seriesColours(s);
        s.series.push(newSeries(is3 ? { kind: 'surface' as const, expr: 'x*y/4', domain: ['-2', '2'], ydomain: ['-2', '2'], samples: 15, color: colours[n % colours.length] }
          : { expr: 'x', domain: [...(s.series[0]?.domain || ['-5', '5'])], color: colours[n % colours.length] }));
      }
      if (act === 'datafile') TD.app.cmd.choosePlotFile(s.id);
      if (act === 'rmsheet') { delete s.sheet; delete s.sheetNames; delete s.sheetAxis; for (const ser of s.series) delete ser.from; }
      if (act === 'rmser') {
        TD.plotData.release(s, s.series[i]);
        s.series.splice(i, 1);
      }
      if (act === 'serup' || act === 'serdown') {
        const j = act === 'serup' ? i - 1 : i + 1;
        if (j >= 0 && j < s.series.length) [s.series[i], s.series[j]] = [s.series[j], s.series[i]];
      }
    },
    color(s: any, i: any) {
      const ser = s.series[i % FILL], fill = i >= FILL;
      return { get: () => (fill ? (ser.fill === 'none' ? null : ser.fill || ser.color) : (ser.kind === 'fill' && ser.fill) || ser.color),
        set: (v: any) => { if (fill) ser.fill = v || 'none'; else { ser.color = v || '#000000'; if (ser.kind === 'fill') ser.fill = v || '#000000'; } }, nullable: fill };
    },
  };

// a pgf-pie \pie (s.pgf): its own options, written back as \pie[…]
function pgfPieModel(s: any) {
  const P = { ...TD.pgfPie.defaults(), ...s.pgf };
  const I = (key: string, value: any, attrs = {}, type = 'text', caps: Record<string, any> = {}) => captioned({ kind: 'input' as const, value: value ?? '', attrs: txAttrs({ type, 'data-p': key, ...attrs }) }, caps);
  const C = (key: string, on: boolean) => ({ kind: 'input' as const, value: '', checked: !!on, attrs: { type: 'checkbox', 'data-p': key } });
  return { sections: [
    section(msg('plot.pieData', 'Pie data'), [
      { kind: 'column' as const, label: [msg('plot.slices', 'One slice per line: '), { code: 'label value [#color]' }], value: s.data, attrs: { 'data-p': 'data', spellcheck: 'false' } },
    ], 'sec'),
    section(msg('plot.pgfpie', 'pgf-pie'), [
      row(captions['ui.labels'], { kind: 'select' as const, value: P.text, options: [['label', msg('plot.pie.label', 'Beside')], ['pin', msg('plot.pie.pin', 'Pins')], ['inside', msg('plot.inside', 'Inside')], ['legend', msg('plot.pie.legend', 'Legend')], ['none', msg('plot.pie.none', 'None')]], attrs: { 'data-p': 'pgf.text' } }),
      row(msg('plot.pie.sum', 'Sum'), I('pgf.sum', String(P.sum), { placeholder: '100' }, 'text', { title: msg('plot.pie.sumHelp', 'Values’ total: a number, or auto') })),
      row(msg('plot.pie.rotate', 'Rotate'), I('pgf.rotate', P.rotate, { step: '15' }, 'number'), { kind: 'text' as const, text: '°', class: 'val' }),
      row(msg('plot.pie.explode', 'Explode'), I('pgf.explode', P.explode.join(', '), { placeholder: '0' }, 'text', { title: msg('plot.pie.explodeHelp', 'Slice offsets: one number, or a list') }), { kind: 'text' as const, text: 'cm', class: 'val' }),
      row(msg('plot.pie.before', 'Before number'), I('pgf.before', P.before, { 'data-tx': 'text' })),
      row(msg('plot.pie.after', 'After number'), I('pgf.after', P.after, { 'data-tx': 'text' })),
      row(msg('plot.pie.hideNumber', 'Hide numbers'), C('pgf.hideNumber', P.hideNumber)),
      row(msg('plot.pie.polar', 'Polar area'), C('pgf.polar', P.polar)),
    ], 'sec'),
  ] };
}
function applyPgfPie(s: any, k: string, t: any) {
  const P = (s.pgf ||= {});
  const v = t.type === 'checkbox' ? t.checked : String(t.value);
  if (k === 'sum') {
    const w = v.trim(), n = parseFloat(w);
    if (w !== 'auto' && !(n > 0)) return;
    // the number after each value follows the sum while it is the one the old sum gave (% for 100)
    if ((P.after ?? '\\%') === TD.pgfPie.after(P.sum ?? 100)) P.after = TD.pgfPie.after(w === 'auto' ? 'auto' : n);
    P.sum = w === 'auto' ? 'auto' : n;
  } else if (k === 'rotate') P.rotate = parseFloat(v) || 0;
  else if (k === 'explode') { const xs = v.split(',').map((x: string) => parseFloat(x)).filter(Number.isFinite); P.explode = xs.length ? xs : [0]; }
  else if (k === 'text' && TD.pgfPie.TEXT.includes(v)) P.text = v;
  else if (k === 'before' || k === 'after') P[k] = v;
  else if (k === 'hideNumber' || k === 'polar') P[k] = !!v;
}

TD.panels.pie = {
    model(s) {
      if (s.pgf) return pgfPieModel(s);
      return { sections: [section(msg('plot.pieData', 'Pie data'), [
        { kind: 'column' as const, label: [msg('plot.slices', 'One slice per line: '), { code: 'label value [#color]' }], value: s.data, attrs: { 'data-p': 'data', spellcheck: 'false' } },
        row(msg('plot.showPercent', 'Show %'), { kind: 'input' as const, value: '', checked: !!s.showPercent, attrs: { type: 'checkbox', 'data-p': 'showPercent' } }),
        row(captions["ui.labels"], { kind: 'select' as const, value: s.labelPos, options: [['outside', msg('plot.outside', 'Outside')], ['inside', msg('plot.inside', 'Inside')]], attrs: { 'data-p': 'labelPos' } }),
        row(msg('plot.startAngle', 'Start angle'), { kind: 'input' as const, value: s.startAngle, attrs: { type: 'number', 'data-p': 'startAngle', step: '15' } }, { kind: 'text' as const, text: '°', class: 'val' }),
      ], 'sec')] };
    },
    apply(s, t) {
      const k = t.dataset.p;
      if (!k) return false;
      if (k.startsWith('pgf.')) { applyPgfPie(s, k.slice(4), t); return false; }
      s[k] = t.type === 'checkbox' ? t.checked : k === 'startAngle' ? parseFloat(t.value) || 0 : t.value;
      return false;
    },
  };
