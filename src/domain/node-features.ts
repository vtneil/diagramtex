import { runtime as TD } from '../runtime';
import { objectScale, scaleInk } from './scale';
const { r2 } = TD.util;
const NODE_TYPES = new Set(['text', 'rect', 'ellipse']);
export const NODE_ANCHORS = ['center','north','north east','east','south east','south','south west','west','north west'];
const UV: Record<string, [number, number]> = { center:[.5,.5], north:[.5,0], 'north east':[1,0], east:[1,.5], 'south east':[1,1], south:[.5,1], 'south west':[0,1], west:[0,.5], 'north west':[0,0] };
function anchorUV(name: string, type?: string): [number,number] {
  const uv = Object.prototype.hasOwnProperty.call(UV,name) ? UV[name] : UV.center;
  return type === 'ellipse' && uv[0] !== .5 && uv[1] !== .5 ? [.5+(uv[0]-.5)/Math.SQRT2,.5+(uv[1]-.5)/Math.SQRT2] : uv;
}
const placements: Record<string, [number, number]> = { above:[0,-1], 'above right':[1,-1], right:[1,0], 'below right':[1,1], below:[0,1], 'below left':[-1,1], left:[-1,0], 'above left':[-1,-1] };
const plain = (s: any) => ({ ...s, nodeLabel:'', nodePin:'' });
const bodyBox = (s: any) => TD.bbox(s.nodeLabel || s.nodePin ? plain(s) : s);
const validName = (name: unknown): name is string => typeof name === 'string' && /^[A-Za-z][A-Za-z0-9_-]*$/.test(name);
const linked = (s: any, X: any) => {
  if (!X.nodeTargets) X.nodeTargets = new Set((X.scene || []).flatMap((q: any) => [q.link1?.id, q.link2?.id].filter(Boolean)));
  return X.nodeTargets.has(s.id);
};
// a name as code wrote it (an import's): what TikZ takes in ( ) as a node's name: 234, in 1, chain-2 (not a coordinate,
// an anchor's dot or a polar colon, nor TeX's own characters)
const texName = (name: unknown): name is string => typeof name === 'string' && /^[A-Za-z0-9_](?:[^.,;:()[\]{}$\\%#=\n]*[^.,;:()[\]{}$\\%#=\s])?$/.test(name);
function nameOf(s: any) { return validName(s.nodeName) ? s.nodeName : texName(s.nodeName) && s.tex ? s.nodeName : texName(s.tex?.nm?.[0]) ? s.tex.nm[0] : 'tdnode' + Array.from(String(s.id), c=>c.codePointAt(0)!.toString(16)).join('x'); }
const pinDistance = (s: any) => Number.isFinite(Number(s.nodePinDistance ?? 24)) ? Math.max(0,Number(s.nodePinDistance ?? 24)) : 24;
const labelDistance = (s: any) => Number.isFinite(Number(s.nodeLabelDistance ?? 6)) ? Math.max(0,Number(s.nodeLabelDistance ?? 6)) : 6;
const SEP = () => 3.333 / TD.PT_PER_PX; // TikZ's inner sep, .3333em
// half of what TeX makes of a text: its width, and the first line's height to the last one's depth
function texHalf(text: string, st: any, box: any) {
  const em = TD.sizePx(st.size || 'normalsize'), ls = text.split('\n'), hd = ls.map((l) => TD.texLineHD?.(l, em));
  return { w: Math.max(0, box.w - 2) / 2, h: hd.every(Boolean) ? (hd[0].ht + hd[hd.length - 1].dp + 1.2 * em * (ls.length - 1)) / 2 : box.h / 2 };
}
// how far above the middle of its box a text is drawn so that its ink is where TeX puts it
function lift(text: string, st: any, box: any) {
  const em = TD.sizePx(st.size || 'normalsize'), ls = text.split('\n'), f = TD.texLineHD?.(ls[0], em), l = TD.texLineHD?.(ls[ls.length - 1], em);
  return f && l ? TD.texLift(text, st, f.ht + (ls.length - 1) * 1.2 * em, l.dp) : 0;
}
// the node's border as TikZ has it: a text on its own has its inner sep round it
function border(s: any, b: any) {
  const turn = (+s.angle || 0) * Math.PI / 180;
  if (s.type === 'text' && !s.boxed && !(s.tw > 0)) {
    const st = { size: s.size || 'normalsize', font: s.font || 'default', bold: !!s.bold, italic: !!s.italic }, t = String(s.text || ''), h = texHalf(t, st, TD.textBox(t || ' ', st));
    return { x: s.x, y: s.y, hw: h.w + SEP(), hh: h.h + SEP(), round: false, turn };
  }
  const own = turn ? bodyBox({ ...s, angle: 0 }) : b;
  return { x: b.x + b.w / 2, y: b.y + b.h / 2, hw: own.w / 2, hh: own.h / 2, round: s.type === 'ellipse', turn };
}
// how far from a node's middle its border is, the way (x, y) points
function reach(B: any, x: number, y: number) {
  const c = Math.cos(B.turn || 0), n = Math.sin(B.turn || 0), ux = x * c - y * n, uy = x * n + y * c;
  return B.round ? 1 / Math.hypot(ux / (B.hw || 1), uy / (B.hh || 1)) : Math.min(Math.abs(ux) > 1e-9 ? B.hw / Math.abs(ux) : Infinity, Math.abs(uy) > 1e-9 ? B.hh / Math.abs(uy) : Infinity);
}
function annotations(s: any) {
  if (!s.nodeLabel && !s.nodePin) return [];
  const b = bodyBox(s), st = { size: s.size || 'normalsize', font: s.font || 'default', bold: !!s.bold, italic: !!s.italic, align:'center' };
  return ['Label','Pin'].filter(kind=>s['node'+kind]).map(kind=>{
    const text = String(s['node'+kind]), place = s['node'+kind+'Position'] || (kind==='Pin'?'right':'above');
    // TikZ: from the border where it faces the place (above right: 45°), the distance on the same way, and there the
    // corner or side of the label's own node (its text and inner sep) that faces back
    const [dx,dy] = Object.prototype.hasOwnProperty.call(placements,place) ? placements[place] : placements.above, distance = kind === 'Pin' ? pinDistance(s) : labelDistance(s);
    const B = border(s, b), n = Math.hypot(dx, dy), ux = dx / n, uy = dy / n;
    const r = reach(B, ux, uy);
    const textBox = TD.textBox(text, st), t = texHalf(text, st, textBox), hw = t.w + SEP(), hh = t.h + SEP();
    const x = B.x + ux * (r + distance) + dx * hw, y = B.y + uy * (r + distance) + dy * hh;
    // (a pin's line runs between the two borders, on the way from one middle to the other)
    const L = Math.hypot(x - B.x, y - B.y) || 1, vx = (x - B.x) / L, vy = (y - B.y) / L;
    const a = reach(B, vx, vy), e = reach({ hw, hh }, vx, vy);
    return { kind, text, st, x, y: y - lift(text, st, textBox), at: { x, y, hw, hh }, w:textBox.w, h:textBox.h, ax:B.x + vx * a, ay:B.y + vy * a, bx:x - vx * e, by:y - vy * e };
  });
}
TD.nodeFeatures = { types:NODE_TYPES, anchors:NODE_ANCHORS, placements:Object.keys(placements), bodyBox, nameOf, validName,
  // the boxes LaTeX gives a node's label and pin, and a text: the middle and half the size, with the inner sep
  labelBoxes: (s: any) => annotations(s).map((a) => a.at), textBorder: (s: any) => border(s, bodyBox(s)),
  anchorName(u: number,v: number,type?: string) { return NODE_ANCHORS.find(k => { const uv=anchorUV(k,type); return Math.abs(uv[0]-u)<1e-6 && Math.abs(uv[1]-v)<1e-6; }); },
  anchorUV,
};
// Preserve all legacy output unless native node features or attached node anchors are used.
for (const type of NODE_TYPES) {
  const T = TD.TYPES[type], original = { samples:T.samples, svg:T.svg, tikz:T.tikz };
  T.samples = function(s: any) {
    const points = original.samples.call(this,s);
    if (!s.nodeLabel && !s.nodePin) return points;
    const k = objectScale(s);
    if (k !== 1) { const c = TD.scaleCentre(s); return T.samples.call(this,{...s,objectScale:1}).map((p: any)=>({x:c.x+(p.x-c.x)*k,y:c.y+(p.y-c.y)*k})); }
    return [...points, ...annotations(s).flatMap(a=>[{x:a.x-a.w/2,y:a.y-a.h/2},{x:a.x+a.w/2,y:a.y+a.h/2}])];
  };
  T.svg = function(s: any, ctx: any) {
    // (drawn scaled whole: what is in and beside the node with it)
    const k = objectScale(s);
    if (k !== 1 && (s.nodeText || s.nodeLabel || s.nodePin)) {
      const c = TD.scaleCentre(s);
      return `<g class="object-scaled" transform="translate(${TD.fmt(c.x)} ${TD.fmt(c.y)}) scale(${k}) translate(${TD.fmt(-c.x)} ${TD.fmt(-c.y)})">${T.svg.call(this,{...s,objectScale:1},ctx)}</g>`;
    }
    const extra = annotations(s).map(a =>
      (a.kind==='Pin' ? `<path d="M${r2(a.ax)},${r2(a.ay)}L${r2(a.bx)},${r2(a.by)}" fill="none" stroke="#808080" stroke-width="${r2(0.2 / TD.PT_PER_PX)}"/>` : '') + // (every pin edge: help lines)
      TD.textSvg(a.text,a.st,s.color || '#000000',a.x,a.y,ctx)).join('');
    let body = '';
    if (type !== 'text' && s.nodeText) {
      const b = bodyBox(s), x = b.x+b.w/2, y = b.y+b.h/2;
      body = TD.textSvg(String(s.nodeText),s,s.color || '#000000',x,y,ctx,s.opacity < 1 ? ` opacity="${s.opacity}"` : '');
      if (+s.angle) body = `<g transform="rotate(${r2(-s.angle)} ${r2(x)} ${r2(y)})">${body}</g>`; // (it turns with its node, as rotate= turns it)
    }
    return original.svg.call(this,s,ctx) + body + (s.opacity < 1 && extra ? `<g opacity="${s.opacity}">${extra}</g>` : extra);
  };
  T.tikz = function(s: any, X: any) {
    if (!(s.nodeName || s.nodeText || s.nodeLabel || s.nodePin || linked(s,X))) return original.tikz.call(this,s,X);
    const k = objectScale(s);
    if (k !== 1 && type !== 'text') {
      const raw = scaleInk({ ...s, objectScale: 1 }, k), c = TD.scaleCentre(s);
      return `\\begin{scope}[scale around={${k}:${X.c(c.x,c.y)}}, transform shape]\n${T.tikz.call(this,raw,X)}\n\\end{scope}`;
    }
    const b = bodyBox(s), name = nameOf(s), extra: string[] = ['outer sep=0pt'];
    for (const kind of ['Label','Pin']) if (s['node'+kind]) {
      const where = Object.prototype.hasOwnProperty.call(placements,s['node'+kind+'Position']) ? s['node'+kind+'Position'] : kind==='Pin'?'right':'above';
      // (a label takes nothing of its node's: its font and colour are said again)
      const own = TD.textOpts({ size: s.size, font: s.font, bold: s.bold, italic: s.italic, color: s.color }, X);
      const at = kind==='Pin' ? [`pin distance=${X.len(pinDistance(s))}cm`] : labelDistance(s) ? [`label distance=${X.len(labelDistance(s))}cm`] : [], set = [...(+s.angle ? ['absolute'] : []), ...own, ...at].join(', '); // (beside a turned node: above is up the page)
      extra.push(`${kind.toLowerCase()}={${set ? `[${set}]` : ''}${where}:{${TD.tikzText(String(s['node'+kind]), s.font)}}}`);
    }
    if (type==='text') {
      const code = original.tikz.call(this,s,X), start = code.lastIndexOf('\\node');
      if (start<0) return code;
      const at = code.indexOf(' at ',start);
      if(at<0) return code;
      const prefix = code.slice(start+5,at).trim(), options = prefix.startsWith('[') ? prefix.slice(1,-1) : '';
      return code.slice(0,start) + `\\node[${[options,...extra].filter(Boolean).join(', ')}] (${name})` + code.slice(at);
    }
    const options = TD.styleOpts(s,X,{fill:true});
    if(s.stroke && !options.some((o:string)=>/^draw=/.test(o))) options.unshift('draw');
    if(!s.stroke) options.unshift('draw=none');
    if(type==='ellipse') X.libs.add('shapes.geometric');
    options.push(...TD.textOpts(s,X));
    options.push(type==='rect'?'rectangle':'ellipse','inner sep=0pt',`minimum width=${X.len(type==='rect'?s.w:2*s.rx)}cm`,`minimum height=${X.len(type==='rect'?s.h:2*s.ry)}cm`,...extra);
    if(s.angle) options.push(`rotate=${s.angle}`);
    if(s.radius && type==='rect') options.push(`rounded corners=${X.pt(s.radius)}`);
    return `\\node[${options.join(', ')}] (${name}) at ${X.c(b.x+b.w/2,b.y+b.h/2)} {${s.nodeText ? TD.tikzText(String(s.nodeText), s.font) : ''}};`;
  };
}
// Endpoints use the actual named node anchors. Forward references are declared
// before edges at export time; screen attachments continue to use the same frame.
for (const type of ['line','curve','spring']) {
  const T=TD.TYPES[type], original=T.tikz;
  T.tikz=function(s:any,X:any) {
    const refs=new Map(X.refs || []), base=X.c;
    if (!X.nodeById) X.nodeById = new Map((X.scene || []).map((q:any)=>[q.id,q]));
    for(const [key,x,y] of [['link1','x1','y1'],['link2','x2','y2']]) {
      const link=s[key], target=link && X.nodeById.get(link.id);
      const anchor=link && TD.nodeFeatures.anchorName(link.u,link.v,target?.type);
      if(target && NODE_TYPES.has(target.type) && link.border) refs.set(base(s[x],s[y]),`(${nameOf(target)})`);
      else if(target && NODE_TYPES.has(target.type) && anchor) refs.set(base(s[x],s[y]),`(${nameOf(target)}.${anchor})`);
    }
    if(!refs.size) return original.call(this,s,X);
    return original.call(this,s,{...X,c:(x:number,y:number)=>refs.get(base(x,y)) || base(x,y)});
  };
}
