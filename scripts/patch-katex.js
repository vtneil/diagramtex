// KaTeX with the layout rules where it differs from TeX, made once at maintenance time (like
// scripts/generate-label-glyphs.js): public/vendor/katex/katex.min.js as published, written to katex-td4.min.js with
// these edits of its minified code. Each must match exactly once, so a new KaTeX fails here instead of being half
// patched. A changed patch gets a new file name (td3 …): vendor files are cached for a year.
//
//   node scripts/patch-katex.js           (--check: fail when the patched file is stale)
const fs = require('fs');
const path = require('path');
const dir = path.resolve(__dirname, '../public/vendor/katex');
const source = fs.readFileSync(path.join(dir, 'katex.min.js'), 'utf8');
if (!source.includes('version:"0.19.1"')) throw new Error('patch-katex: written for KaTeX 0.19.1');

// The position option, read before the rows: gathered takes any [text] (only t and b count), aligned only [t], [c] or
// [b] (with anything else, the brackets and what they hold are the first row's: measured in TeX Live 2026)
const POSITION = '(e=>{e.consumeSpaces();if("["!==e.fetch().text)return"";let t="";for(e.consume();"]"!==e.fetch().text&&"EOF"!==e.fetch().text;e.consume())t+=e.fetch().text;return"]"===e.fetch().text&&e.consume(),t.trim()})(e.parser)';
const ALIGNED_POSITION = '(e=>{e.consumeSpaces();if("["!==e.fetch().text)return"";const g=e.gullet,t=g.future();if(1!==t.text.length||!"tcb".includes(t.text))return"";g.popToken();if("]"!==g.future().text)return g.pushToken(t),"";return g.popToken(),e.consume(),t.text})(e.parser)';
// Computer Modern's font parameters at its 9pt, 8pt and 6pt designs (KaTeX's table has 10pt, 7pt and 5pt): cmsy9, cmsy8 and
// cmsy6 for the symbol font's, cmex9, cmex8 and cmex7 for the extension font's (LaTeX's cmex at 6pt), from TeX Live 2026's
// TFM files (tftopl), in ems of the font. The rest are KaTeX's constants, as for 10pt.
const CM_DESIGNS = {
  xHeight: [0.43056, 0.43056, 0.43055], quad: [1.02777, 1.06252, 1.27777],
  num1: [0.64674, 0.69633, 0.8127], num2: [0.4097, 0.40883, 0.39233], num3: [0.44982, 0.45744, 0.48492],
  denom1: [0.67822, 0.74911, 0.86362], denom2: [0.33933, 0.39217, 0.42936],
  sup1: [0.48037, 0.41542, 0.50297], sup2: [0.42481, 0.35292, 0.41963], sup3: [0.28704, 0.28472, 0.28704],
  sub1: [0.11111, 0.125, 0.16667], sub2: [0.17593, 0.25, 0.33333], supDrop: [0.35186, 0.39583, 0.41203], subDrop: [0.05556, 0.0625, 0.08333],
  delim1: [2.65556, 1.4875, 1.98333], delim2: [1.01111, 1.1375, 1.35], axisHeight: [0.25, 0.25, 0.25],
  defaultRuleThickness: [0.04222, 0.045, 0.04857], bigOpSpacing1: [0.11111, 0.11111, 0.11111], bigOpSpacing2: [0.16667, 0.16667, 0.16667],
  bigOpSpacing3: [0.2, 0.2, 0.2], bigOpSpacing4: [0.60494, 0.60764, 0.61111], bigOpSpacing5: [0.11111, 0.125, 0.14286],
};
const J_OLD = source.match(/J=\{slant:\[[^\]]*\](?:,\w+:\[[^\]]*\])*\}/)[0];
const J_NEW = J_OLD.replace(/(\w+):\[([^\]]*)\]/g, (_, k, v) => { const a = v.split(','); return `${k}:[${[...a, ...(CM_DESIGNS[k] || [a[0], a[0], a[0]])].join(',')}]`; });
const PATCHES = [
  // KaTeX's font parameters with Computer Modern's 9pt, 8pt and 6pt designs as columns 3 to 5 (CM_DESIGNS)
  [J_OLD, J_NEW],
  // Limits on an operator with an italic correction δ (\int\limits): TeX moves the upper limit δ/2 right and the
  // lower one δ/2 left, in a box as wide as the widest of the three (TeX §750: shift_amount, width(v)); KaTeX widened
  // the box by δ, and put a spacer of δ before a lower limit
  ['{type:"elem",elem:a.elem,marginLeft:N(-s)}', '{type:"elem",elem:a.elem,marginLeft:N(-s/2),marginRight:N(s/2)}', 2],
  ['{type:"elem",elem:c.elem,marginLeft:N(s)}', '{type:"elem",elem:c.elem,marginLeft:N(s/2),marginRight:N(-s/2)}', 2],
  ['if(a&&0!==s&&!l){const e=We(["mspace"],[],n);e.style.marginRight=N(s),u.unshift(e)}', ''],
  // amsmath's rows (aligned, gathered, split, align* …: \spread@equation is \openup\jot) are lines of a paragraph:
  // TeX's interline glue puts baselines \baselineskip+\jot (15pt) apart, or \lineskip+\jot (4pt) between depth and
  // height when they come closer than \lineskiplimit+\jot (3pt). KaTeX's rows are depth+\jot+height apart: 1pt
  // short whenever a row's depth and the next one's height are more than the strut's 12pt
  ['for(x(i[0]),r=0;r<e.body.length;++r){', 'const tdI="CD"!==e.colSeparationType&&e.addJot;let tdP=0;for(x(i[0]),r=0;r<e.body.length;++r){'],
  // (inside an array, matrix or cases, whose \baselineskip and \lineskip are 0: \lineskip+\jot is \jot, as KaTeX has it;
  // mathtools' multlined, written as a gathered marked \tdmultlined (math-rewrite.ts), has its first two lines 1pt nearer
  // unless the first is deeper and the second taller than the strut: measured in TeX Live)
  ['c<e.depth&&(c=e.depth),s<e.height&&(s=e.height),h.cells[o]=e}const m=e.rowGaps[r];',
    'c<e.depth&&(c=e.depth),s<e.height&&(s=e.height),h.cells[o]=e}tdI&&!e.tdArr&&r>0&&tdP+s>p+1e-6&&(y+=d/3),e.tdML&&1===r&&!(tdP>b+1e-6&&s>f+1e-6)&&(y-=d/3),tdP=c;const m=e.rowGaps[r];'],
  // An array's lengths are TeX's at any size: \arraycolsep 5pt, \jot 3pt, and rows as far apart as the text size's
  // \baselineskip (\strutbox: 18pt at \Large, 11pt at \small; LaTeX's size10.clo); KaTeX had 0.5em, 0.3em and 1.2em
  // of the current size (at \Large, columns 7.2pt apart and rows 17.28pt). Arrays in a script style (\substack,
  // smallmatrix) keep KaTeX's own; sizes.tdSkip: a maths font's sizes (newtx's \tiny is 5.5pt maths) to their text's
  ['m=1/t.fontMetrics().ptPerEm;let u=5*m;', 'm=1/t.fontMetrics().ptPerEm/(t.style.size<2?t.sizeMultiplier:1);let u=5*m;'],
  [':12*m,d=3*m,g=e.arraystretch*p', ':(t.style.size<2&&(Yt.tdSkip?Yt.tdSkip(t.textSize):[6,7,8,9.5,11,12,14,18,22,25,30][t.textSize-1])||12)*m,d=3*m,g=e.arraystretch*p'],
  // (whether an environment is inside an array, matrix or cases: parseArray marks it on the parser while it reads one)
  ['function an(e,t,r){let o=t.hskipBeforeAndAfter,', 'function an(e,t,r){const tdO=e.tdArr;t.addJot||(e.tdArr=!0);let o=t.hskipBeforeAndAfter,'],
  ['return e.gullet.endGroup(),e.gullet.endGroup(),{type:"array",mode:e.mode,addJot:s,', 'return e.gullet.endGroup(),e.gullet.endGroup(),e.tdArr=tdO,{type:"array",mode:e.mode,tdArr:!!tdO,addJot:s,'],
  // … and their \\[dim] is a \vskip of dim after the row (amsmath's \math@cr@@@), where array's \\[dim] deepens the
  // row's strut
  ['m&&(u=H(m,t),u>0&&(u+=b,c<u&&(c=u),u=0))', 'm&&(u=H(m,t),tdI||u>0&&(u+=b,c<u&&(c=u),u=0))'],
  // aligned[t] and gathered[t] set the first row on the baseline (\vtop), [b] the last (\vbox); centred on the axis
  // otherwise (\vcenter)
  ['const w=y/2+t.fontMetrics().axisHeight', 'const w="t"===e.tdPos&&s?a[0].pos:"b"===e.tdPos&&s?a[s-1].pos:y/2+t.fontMetrics().axisHeight'],
  ['pn=function(e,t){e.envName.includes("ed")||on(e);const r=[],', `pn=function(e,t){e.envName.includes("ed")||on(e);const tdV="aligned"===e.envName?${ALIGNED_POSITION}:"",r=[],`],
  ['return s.colSeparationType=c?"align":"alignat",s}', 'return s.colSeparationType=c?"align":"alignat",s.tdPos=tdV,s}'],
  ['handler(e){sn.has(e.envName)&&on(e);const t={cols:[{type:"align",align:"c"}],addJot:!0,colSeparationType:"gather",autoTag:ln(e.envName),emptySingleRow:!0,leqno:e.parser.settings.leqno};return an(e.parser,t,"display")}',
    `handler(e){sn.has(e.envName)&&on(e);const tdV="gathered"===e.envName?${POSITION}:"",t={cols:[{type:"align",align:"c"}],addJot:!0,colSeparationType:"gather",autoTag:ln(e.envName),emptySingleRow:!0,leqno:e.parser.settings.leqno},tdR=an(e.parser,t,"display");return tdR.tdML=tdV.includes("\\\\tdmultlined"),tdR.tdPos=tdV.replace("\\\\tdmultlined","").trim(),tdR}`],
  // An array's column padding (\hskip\arraycolsep) as space after an empty mark, as \kern is, not a box that wide:
  // WebKit sizes a box by the furthest thing in it, so a padding a negative kern pulls back past the formula's start
  // (math-rewrite.ts's @{…}) would widen the formula and move it right
  ['0!==i&&(z=We(["arraycolsep"],[]),z.style.width=N(i),k.push(z))', '0!==i&&(z=We(["arraycolsep"],[]),z.style.marginRight=N(i),k.push(z))', 2],
  // a single-column aligned or align* (no &) has no gap between columns: KaTeX wrote columnspacing="" in its MathML,
  // which Firefox reports as an error
  ['s.setAttribute("columnspacing",r.trim())', 'r&&s.setAttribute("columnspacing",r.trim())'],
  // The spaces between atoms of a formula that is all one size or style switch (\\tiny a=b, \\scriptstyle a=b) are worked
  // out at that size (its mu, from its own cmsy quad) but put outside the switch's box, at the formula's own size: in
  // TeX they are that size's. A space is made the switched size's length in the outer box's em
  ['let s=t;if(1===e.length){', 'let s=t;const tdO=t;if(1===e.length){'],
  ['if(l)return Qe(l,s)}', 'if(l){const g=Qe(l,s);return s.sizeMultiplier!==tdO.sizeMultiplier&&(g.style.marginRight=N(H(l,s)*s.sizeMultiplier/tdO.sizeMultiplier)),g}}'],
  // A mu is an 18th of the quad of the symbol font at the size: TeX's own cmsy at each size up to 9pt (cmsy8's 1.0625em at
  // 8pt), cmsy10's 1em from 10pt; KaTeX has three, for 10pt and up, 7pt and 8pt, and 5pt and 6pt
  // (a maths font of its own replaces that table with sizes.tdMu, below; a size it hasn't reads the font parameters)
  ['else if("mu"===e.unit)r=t.fontMetrics().cssEmPerMu;', 'else if("mu"===e.unit)r=(Yt.tdMu||[0,1.472241,1.277771,1.170641,1.062515,1.027771])[t.size]/18||t.fontMetrics().cssEmPerMu;'],
  // Another maths font (src/domain/katex-fonts.ts: newtxmath's Times, newpxmath's Palatino): KaTeX's tables open to replace while a file in it
  // is drawn: the glyph metrics, the font parameters, the size each style is set at (Times' scripts are 7.3pt and 5.5pt
  // at 10pt, sizes KaTeX hasn't: sizes beyond its eleven are added) and which column of the parameters a size reads
  // (sizes.tdCol: newtx's 5pt and 7pt designs by the size's own points, not KaTeX's size number)
  // Computer Modern's own: each size's parameters from TeX's design for it (cmsy9 at 9pt, cmsy8 at 8pt, cmsy6 at 6pt:
  // columns 3 to 5, CM_DESIGNS below); KaTeX read cmsy10's at 9pt and cmsy7's at 8pt (cmsy9's \delim1 is 2.66em, cmsy10's
  // 2.39em: a display \binom at \small took a smaller parenthesis than LaTeX's)
  ['if(t=e>=5?0:e>=3?1:2,!te[t])', 'if(t=Yt.tdCol?Yt.tdCol(e):e>=6?0:[2,5,1,4,3][e-1],!te[t])'],
  // and a symbol's metrics from the design its size is set in (sizes.tdFace: 'Math-Italic@7' for a script in ntxmi7, whose
  // letters are wider, with italic corrections the 10pt design's haven't)
  ['const s=Pe(e,t,r),i=s.metrics;', 'const tdF=n&&Yt.tdFace?Yt.tdFace(t,n.size):t,s=Pe(e,tdF,r),i=s.metrics;'],
  ['l=new W(e,i.height,i.depth,t,i.skew,i.width,o)}', 'l=new W(e,i.height,i.depth,t,i.skew,i.width,o),Yt.tdKern&&"math"===r&&(l.tdF=tdF)}'],
  // and TeX's kerns between two symbols of one font in maths (sizes.tdKern: newtx's d and x, \mathrm{AV}), before
  // neighbours are combined
  ['if(Ye(o),!r)return o;', 'if(Yt.tdKern&&Yt.tdKern(o),Ye(o),!r)return o;'],
  // and a negative italic correction kept, as TeX keeps it (newtx's c, -0.0065em; KaTeX's own fonts have none), and a
  // maths font's (sizes.tdKeep: newtx's upright \Pi before \Sigma); and two operators or two punctuation marks not run
  // together, which lost the thin space TeX puts between them (\int\int); and a symbol kerned to the next (tdK: cmr's
  // f before ), +0.078em) kept apart, so the kern isn't lost
  ['||0!==e.italic&&e.hasClass("mathnormal"))return!1;', '||e.italic<0||e.tdK||e.hasClass("mop")||e.hasClass("mpunct")||0!==e.italic&&(e.hasClass("mathnormal")||Yt.tdKeep&&Yt.tdKeep(e)))return!1;'],
  // \mathit's last letter keeps its italic correction, as TeX adds it after a letter no letter of its font follows
  // (\mathit{V}: cmti10's 0.185em); the letters before it lose theirs when KaTeX runs them together, as in TeX
  ['let t=i.italic;("text"===r||n&&"mathit"===n.font)&&(t=0)', 'let t=i.italic;"text"===r&&(t=0)'],
  // no break after a binary operator or relation when a relation follows (tex.web §767): \relbar\joinrel\rightarrow is
  // one box, so \joinrel's -3mu brings the arrow back over the bar (in a box of its own it moved nothing)
  ['r||(s.push(Tt(l,t)),l=[])}else n[e].hasClass("katex-newline")', 'r||n[e+1]&&n[e+1].hasClass("mrel")||(s.push(Tt(l,t)),l=[])}else n[e].hasClass("katex-newline")'],
  // amsmath's \dots, \cdots and \dotsc put a thin space after the dots before a closing $ (\extra@): the end of an
  // inline formula is its $ (a display's isn't)
  ['",":!0};en("\\\\dotso",function(e){return e.future().text in eo?', '",":!0},tdEo=e=>{const t=e.future().text;return t in eo||"EOF"===t&&!e.settings.displayMode};en("\\\\dotso",function(e){return tdEo(e)?'],
  ['en("\\\\dotsc",function(e){const t=e.future().text;return t in eo&&","!==t?', 'en("\\\\dotsc",function(e){const t=e.future().text;return(t in eo||"EOF"===t&&!e.settings.displayMode)&&","!==t?'],
  ['en("\\\\cdots",function(e){return e.future().text in eo?', 'en("\\\\cdots",function(e){return tdEo(e)?'],
  ['return this.italic>0&&(t=document.createElement("span")', 'return 0!==this.italic&&(t=document.createElement("span")'],
  ['let r="";this.italic>0&&(r+="margin-right:"', 'let r="";0!==this.italic&&(r+="margin-right:"'],
  // and the size a text size's maths is set at (sizes.tdSize: newtx's \\tiny maths is 5.5pt, its \\scriptsize maths
  // 7.3pt), and the script sizes a \\sqrt's sign is sized from (sizes.tdBase: 7.3pt and 5.5pt, not 7pt and 5pt)
  ['havingSize(e){return this.size===e&&', 'havingSize(e){return e=Yt.tdSize?Yt.tdSize(e):e,this.size===e&&'],
  ['case 4:case 5:e=3;break;case 6:case 7:e=1;break;default:e=6}', 'case 4:case 5:e=Yt.tdBase?Yt.tdBase[0]:3;break;case 6:case 7:e=Yt.tdBase?Yt.tdBase[1]:1;break;default:e=6}'],
  // and \\sqrt's sign in the font's own radicals (sizes.tdSqrt: their advances and heights; tdSqrtPath: their outlines
  // with the rule, as KaTeX's sqrtMain … sqrtTall are Computer Modern's; the extensible one as tall as TeX makes it, its
  // top and bottom and whole repeats), its script size the font's (tdBase)
  ['const s=function(e,t,r){t*=1e3;let n="";switch(e){case"sqrtMain":', 'const s=function(e,t,r){t*=1e3;if(Yt.tdSqrtPath)return Yt.tdSqrtPath(e,t,r);let n="";switch(e){case"sqrtMain":'],
  ['let i,l,a,c,h;return"small"===n.type?(c=1e3+1e3*s+80,e<1?o=1:e<1.4&&(o=.7),l=(1+s+Rr)/o,a=(1+s)/o,i=Or("sqrtMain",l,c,s,t),i.style.minWidth="0.853em",h=.833/o):"large"===n.type?(c=1080*Dr[n.size],a=(Dr[n.size]+s)/o,l=(Dr[n.size]+s+Rr)/o,i=Or("sqrtSize"+n.size,l,c,s,t),i.style.minWidth="1.02em",h=1/o):(l=e+s+Rr,a=e+s,c=Math.floor(1e3*e+s)+80,i=Or("sqrtTall",l,c,s,t),i.style.minWidth="0.742em",h=1.056)',
   'let i,l,a,c,h;const Q=Yt.tdSqrt,H0=Q?Q.h[0]:1;return"small"===n.type?(c=1e3*H0+1e3*s+80,e<1?o=1:e<1.4&&(o=Q&&Yt.tdBase?Yt[Yt.tdBase[0]-1]:.7),l=(H0+s+Rr)/o,a=(H0+s)/o,i=Or("sqrtMain",l,c,s,t),i.style.minWidth=Q?Q.w[0]+.02+"em":"0.853em",h=(Q?Q.w[0]:.833)/o):"large"===n.type?(c=Q?1e3*Q.h[n.size]+1e3*s+80:1080*Dr[n.size],a=((Q?Q.h[n.size]:Dr[n.size])+s)/o,l=((Q?Q.h[n.size]:Dr[n.size])+s+Rr)/o,i=Or("sqrtSize"+n.size,l,c,s,t),i.style.minWidth=Q?Q.w[n.size]+.02+"em":"1.02em",h=(Q?Q.w[n.size]:1)/o):(Q&&(e=Q.tall(e)),l=e+s+Rr,a=e+s,c=Math.floor(1e3*e+s)+80,i=Or("sqrtTall",l,c,s,t),i.style.minWidth=Q?Q.w[5]+.02+"em":"0.742em",h=Q?Q.w[5]:1.056)'],
  // and a stacked delimiter's pieces in the font's (sizes.tdInner: the width of each repeated piece and its bars, as
  // KaTeX draws \left| and a tall \left( from rectangles at Computer Modern's places, or whole in its shapes)
  ['Tr=function(e,t,r){const n=K["Size4-Regular"][e.charCodeAt(0)]?K["Size4-Regular"][e.charCodeAt(0)][4]:K["Size1-Regular"][e.charCodeAt(0)][4],o=new $("inner",function(e,t){switch(e){',
   'Tr=function(e,t,r){const q=Yt.tdInner&&Yt.tdInner[e.charCodeAt(0)],n=q?q[0]:K["Size4-Regular"][e.charCodeAt(0)]?K["Size4-Regular"][e.charCodeAt(0)][4]:K["Size1-Regular"][e.charCodeAt(0)][4],o=new $("inner",q?q[1].map(b=>C("M"+b[0]+" 0 H"+b[1]+" V"+Math.round(1e3*t)+" H"+b[0]+"z")).join(""):function(e,t){switch(e){'],
  ['if(h.length>0){const e=k-d-y,t=Math.round(1e3*k),r=function(e,t){switch(e){case"lbrack":', 'if(h.length>0&&!Yt.tdInner){const e=k-d-y,t=Math.round(1e3*k),r=function(e,t){switch(e){case"lbrack":'],
  // and \vec's arrow in the font's (sizes.tdVec: its advance, height and outline; KaTeX's own is cmmi's, drawn whole)
  ['nt=function(e,t){const r=rt[e],n=r[0],o=r[1],s=r[2],i=new $(n),', 'nt=function(e,t){const r="vec"===e&&Yt.tdVec?["vec",...Yt.tdVec]:rt[e],n=r[0],o=r[1],s=r[2],i=new $(n,r[3]),'],
  ['"\\\\vec"===n.label?(e=nt("vec",t),r=rt.vec[1])', '"\\\\vec"===n.label?(e=nt("vec",t),r=Yt.tdVec?Yt.tdVec[0]:rt.vec[1])'],
  // and a symbol with a subscript alone as wide as TeX makes it: its italic correction left out, the subscript where it
  // ends (KaTeX kept the correction and moved the subscript back under it: a subscript narrower than the correction,
  // newtx's display \int_0, left the correction's width)
  ['else if(a){u=Math.max(u,c.sub1,a.height-.8*c.xHeight);b=Je(', 'else if(a){u=Math.max(u,c.sub1,a.height-.8*c.xHeight),i instanceof W&&0!==i.italic&&(i.italic=0,y=null);b=Je('],
  // and mathtools' rcases, dcases and drcases set as mathtools sets them (an \ialign of \strut@ rows, \jot apart:
  // amsmath's cases alone has \arraystretch 1.2), so their brace is the size TeX picks (newpx's \bigg\} for two rows)
  ['handler(e){const t=an(e.parser,{arraystretch:1.2,cols:', 'handler(e){const t=an(e.parser,{..."cases"===e.envName?{arraystretch:1.2}:{arraystretch:1,addJot:!0},cols:'],
  ['__setFontMetrics:function(e,t){K[e]=t}', '__setFontMetrics:function(e,t){K[e]=t},__tdFonts:{metrics:K,sigmas:J,styles:Ut,sizes:Yt,reset(){for(const e of Object.keys(te))delete te[e]}}'],
  // Delimiters at the size of the text they're in, as TeX takes them from the fonts at the current size (KaTeX drew
  // every \left, \big and \binom delimiter at \normalsize, whatever the size: at \Huge, \left(x\right)'s parentheses
  // were 10pt ones). havingDelimStyle: a style at the text's own size (havingBaseStyle's is \normalsize's); a large
  // or stacked one at the current style's size (tdL), as TeX tries the extension font at the current size first.
  ['havingBaseStyle(e){e=e||this.style.text();const t=Xt(Wt.BASESIZE,e);return this.size===t&&this.textSize===Wt.BASESIZE&&this.style===e?this:this.extend({style:e,size:t})}',
   'havingBaseStyle(e){e=e||this.style.text();const t=Xt(Wt.BASESIZE,e);return this.size===t&&this.textSize===Wt.BASESIZE&&this.style===e?this:this.extend({style:e,size:t})}havingDelimStyle(e){const t=Xt(this.textSize,e);return this.size===t&&this.style===e?this:this.extend({style:e,size:t})}'],
  ['},zr=function(e,t,r,n){const o=r.havingBaseStyle(t),', '},tdL=function(n){return n.style.size<2?S.TEXT:2===n.style.size?S.SCRIPT:S.SCRIPTSCRIPT},tdV=function(a,n){const p=n.fontMetrics().ptPerEm,P=65536*p*n.sizeMultiplier;return Math.max(Math.floor(a*P/500)*901/P,2*a-5/p/n.sizeMultiplier)},zr=function(e,t,r,n){const o=r.havingDelimStyle(t),'],
  ['Sr=function(e,t,r){const n=t.havingBaseStyle(r),', 'Sr=function(e,t,r){const n=t.havingDelimStyle(r),'],
  ['l=zr(We(["delimsizing","size"+t],[i],n),S.TEXT,n,s);return r&&Sr(l,n,S.TEXT),l}', 'l=zr(We(["delimsizing","size"+t],[i],n),tdL(n),n,s);return r&&Sr(l,n,tdL(n)),l}'],
  // the heights compared in ems of the current size (KaTeX's were \normalsize's: a delimiter's glyphs were that size's)
  // (\sqrt's sign is picked as KaTeX picks it, at \normalsize, and scaled: jr's fifth argument)
  ['jr=function(e,t,r,n){', 'jr=function(e,t,r,n,B){'],
  ['let l=i.height+i.depth;if("small"===s.type){l*=n.havingBaseStyle(s.style).sizeMultiplier}if(l>t)return s}', 'let l=i.height+i.depth;l*=B?"small"===s.type?n.havingBaseStyle(s.style).sizeMultiplier:1:n.havingDelimStyle("small"===s.type?s.style:tdL(n)).sizeMultiplier/n.sizeMultiplier;if(l>t)return s}'],
  ['n=jr("\\\\surd",e*r.sizeMultiplier,Vr,r);', 'n=jr("\\\\surd",e*r.sizeMultiplier,Vr,r,1);'],
  ['Ir=function(e,t,r,n,o,s){let i,l,a,c,h="",m=0;', 'Ir=function(e,t,r,n,o,s){const T0=n.havingDelimStyle(tdL(n));t*=n.sizeMultiplier/T0.sizeMultiplier;let i,l,a,c,h="",m=0;'],
  ['let z=n.fontMetrics().axisHeight;r&&(z*=n.sizeMultiplier);const M=k/2-z', 'let z=n.fontMetrics().axisHeight*n.sizeMultiplier/T0.sizeMultiplier;const M=k/2-z'],
  ['const T=n.havingBaseStyle(S.TEXT),C=Je({positionType:"bottom",positionData:M,children:A});return zr(We(["delimsizing","mult"],[C],T),S.TEXT,n,s)}', 'const T=T0,C=Je({positionType:"bottom",positionData:M,children:A});return zr(We(["delimsizing","mult"],[C],T),tdL(n),n,s)}'],
  // \left…\right: the size asked of the delimiter in the current size's ems (TeX's \delimitershortfall is 5pt at any size)
  // (and in TeX's arithmetic: (delta1 div 500)*\delimiterfactor in scaled points, which rounds down, so a display
  // \frac at \footnotesize asks for 14.394pt and takes the 14.4pt parenthesis; tdV)
  ['Yr=function(e,t,r,n,o,s){const i=n.fontMetrics().axisHeight*n.sizeMultiplier,l=5/n.fontMetrics().ptPerEm,a=Math.max(t-i,r+i),c=Math.max(a/500*901,2*a-l);', 'Yr=function(e,t,r,n,o,s){const i=n.fontMetrics().axisHeight,a=Math.max(t-i,r+i),c=tdV(a,n);'],
  ['if(s*=t.sizeMultiplier,i*=t.sizeMultiplier,n="."===e.left?', 'if(n="."===e.left?'],
  // \big … \Bigg as amsmath sets them: \left<delim>\vcenter to <1, 1.5, 2, 2.5>\big@size{}\right., \big@size 1.2 times
  // the height and depth of ( in the text font at the text size, so they grow with the text (KaTeX's had \normalsize's
  // four sizes, plain TeX's); the box as tall and deep as the \vcenter at least
  [',Er.has(e)||Nr.has(e))return Mr(e,t,!1,r,o,s);if(Hr.has(e))return Ir(e,Dr[t],!1,r,o,s);throw new n("Illegal delimiter: \'"+e+"\'")}',
   ',!Er.has(e)&&!Nr.has(e)&&!Hr.has(e))throw new n("Illegal delimiter: \'"+e+"\'");const q=kr("(","Main-Regular","math"),X=[0,1,1.5,2,2.5][t]*1.2*(q.height+q.depth)*r.havingDelimStyle(S.TEXT).sizeMultiplier/r.sizeMultiplier,a=r.fontMetrics().axisHeight,d=Ur(e,tdV(X/2,r),!0,r,o,s);return d.height=Math.max(d.height,X/2+a),d.depth=Math.max(d.depth,X/2-a),d}'],
];
let out = source;
for (const [from, to, count = 1] of PATCHES) {
  const n = out.split(from).length - 1;
  if (n !== count) throw new Error(`patch-katex: ${JSON.stringify(from.slice(0, 60))} found ${n} times, not ${count}`);
  out = out.split(from).join(to);
}
out = '/*! KaTeX 0.19.1 with DiagramTeX\'s layout patches (scripts/patch-katex.js); see LICENSE */\n' + out;
const target = path.join(dir, 'katex-td4.min.js');
if (process.argv.includes('--check')) {
  if (fs.readFileSync(target, 'utf8') !== out) throw new Error('katex-td4.min.js is stale: run node scripts/patch-katex.js');
} else fs.writeFileSync(target, out);
console.log(`${PATCHES.length} patches; ${out.length} bytes`);
