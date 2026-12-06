#!/usr/bin/env python3
# KaTeX's faces in another maths font (newtxmath's Times for now), made once at maintenance time (like
# scripts/generate-script-fonts.py): KaTeX lays formulas out from its own metrics and draws them in its own faces, which
# are Computer Modern. For a file whose maths font is another, each KaTeX face gets faces of its own (TDNewtx_Main-Regular
# …) with every glyph LaTeX would set from that package's fonts, and a metrics table KaTeX reads in place of its own
# (katex.__setFontMetrics), so formulas are as wide as pdfLaTeX sets them. A glyph the package takes from Computer
# Modern, or has none for, is KaTeX's own: the stylesheet names KaTeX's face after the package's (CSS fallback).
#
# Licences: each glyph is under its Type 1 font's licence, read from the font's own notice (newtx's symbol fonts made
# from txfonts say GPL; TeX Gyre's, GUST; STIX's and the AMS fonts', OFL), and the glyphs of one licence go in faces of
# their own: TDNewtx_ (LPPL 1.3c and the GUST Font License), TDNewtxOFL_ (SIL OFL 1.1), TDNewtxGPL_ (GPL with the
# font exception), so no file mixes licences. KaTeX's fonts (OFL) aren't copied. public/fonts/katex-<key>-LICENSE.txt
# gets each face's notices, what was changed, where the originals are, and the licences' texts.
#
# Where each glyph comes from is asked of TeX: every command KaTeX knows (its symbol table), every letter and digit in
# every maths alphabet, bold symbols, big operators and delimiters at each size, is typeset once with Computer Modern
# and once with the maths font's package, and \showbox says which font and slot each gave. KaTeX's own map
# (scripts/katex-mapping.json: its src/metrics/mapping.pl read as data, MIT) says which face and code point each
# Computer Modern glyph is in KaTeX, so each face's code point gets the package's glyph for the same command. Metrics
# come from the package's TFM files (tftopl), outlines from its Type 1 fonts (through its virtual fonts, vftovp, and
# pdfTeX's map file for the encoding). The font's 7pt and 5pt designs, its letter kerns and its font parameters come too
# (src/domain/katex-fonts.ts puts them to use). Writes src/domain/katex-font-<key>.ts, tracked: the build has no TeX.
#
#   uv run --no-project --with fonttools --with brotli python -I scripts/generate-math-font-katex.py times
#   (TeX Live on PATH)
import json, os, re, subprocess, sys, tempfile, collections
import logging
logging.getLogger('fontTools.ttLib.tables._h_e_a_d').setLevel(logging.ERROR)  # (KaTeX's fonts' old dates, read for their line metrics)

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
KATEX = os.path.join(ROOT, 'public', 'vendor', 'katex')
MAPPING = json.load(open(os.path.join(ROOT, 'scripts', 'katex-mapping.json')))

# the maths font's package as the app loads it (src/core/doc-fonts.ts MATH_FONTS and mathFontPreamble), beside
# Computer Modern text: its upright letters (digits, \sin, \mathrm) from the family it names
MATH_PACKAGES = {'times': ('newtxmath', 'ntxtlf'), 'palatino': ('newpxmath', 'zpltlf')}
PACKAGES = {k: r'\newcommand\bmmax{0}\newcommand\hmmax{0}' '\n' r'\let\tdtextfont\rmdefault\def\rmdefault{%s}\usepackage{%s}\let\rmdefault\tdtextfont' % (fam, pkg)
            for k, (pkg, fam) in MATH_PACKAGES.items()}
BASE = r'''\documentclass[10pt]{article}
\usepackage{amsmath,amssymb}
%s
\usepackage{mathrsfs}
\showboxdepth=1000 \showboxbreadth=100000 \tracingonline=0 \errorcontextlines=0
\begin{document}\newlinechar=-1
'''  # (\showbox prints slot 10, cmsy10's \otimes and cmr10's \Omega, as ^^J only with no \newlinechar and no TCX file: pdflatex -translate-file=empty.tcx)

def say(*a): print(*a, file=sys.stderr)

# ---- the probes: (name, maths) pairs, each typeset alone in a box
LETTERS = [chr(c) for c in range(65, 91)] + [chr(c) for c in range(97, 123)]
DIGITS = [str(d) for d in range(10)]
PUNCT = '()[]/<>.,;:!?+-=*|@'
GREEK = ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'varepsilon', 'zeta', 'eta', 'theta', 'vartheta', 'iota', 'kappa',
         'lambda', 'mu', 'nu', 'xi', 'pi', 'varpi', 'rho', 'varrho', 'sigma', 'varsigma', 'tau', 'upsilon', 'phi', 'varphi',
         'chi', 'psi', 'omega', 'Gamma', 'Delta', 'Theta', 'Lambda', 'Xi', 'Pi', 'Sigma', 'Upsilon', 'Phi', 'Psi', 'Omega']
DELIMS = ['(', ')', '[', ']', r'\{', r'\}', r'\lfloor', r'\rfloor', r'\lceil', r'\rceil', r'\langle', r'\rangle', '/',
          r'\backslash', '|', r'\|', r'\uparrow', r'\downarrow', r'\updownarrow', r'\Uparrow', r'\Downarrow',
          r'\Updownarrow', r'\lgroup', r'\rgroup', r'\lmoustache', r'\rmoustache', r'\arrowvert', r'\Arrowvert', r'\bracevert']
ACCENTS = ['acute', 'grave', 'ddot', 'tilde', 'bar', 'breve', 'check', 'hat', 'vec', 'dot', 'mathring']
TEX_SPECIAL = set('#$%&~_^\\{}')
# commands KaTeX puts together with \not (\neq: \not over =) that the maths font has a glyph of its own for, and the
# code point the glyph is given in the font's Main-Regular (KaTeX draws it with a macro the data carries)
NEGATED = {r'\neq': 0x2260, r'\notin': 0x2209}

def katex_table():
    """KaTeX's maths-mode symbols (its defineSymbol calls in katex.min.js): (name, face, code point or None, group, whether
    it's the character's own command: KaTeX reads the character as it), the face as KaTeX draws the symbol in a formula
    (a big operator: Size1-Regular, Size2-Regular in display style)."""
    src = open(os.path.join(KATEX, 'katex.min.js'), encoding='utf8').read()
    m = re.search(r'const (\w+)="math",(\w+)="text",[^;]*', src)
    consts = dict(re.findall(r'(\w+)="([\w-]+)"', m.group(0)))
    dec = lambda t: re.sub(r'\\(u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|.)', lambda e: chr(int(e.group(1)[1:], 16)) if e.group(1)[0] in 'ux' and len(e.group(1)) > 1 else e.group(1), t)
    out = []
    for mode, font, group, rep, name, own in re.findall(r'oe\((\w+),(\w+),(\w+),"((?:[^"\\]|\\.)*)","((?:[^"\\]|\\.)*)"(,!0)?\)', src):
        if consts.get(mode) != 'math': continue
        rep, group = dec(rep), consts.get(group)
        face = 'AMS-Regular' if consts.get(font) == 'ams' else 'Size1-Regular' if group == 'op-token' else 'Main-Regular'
        out.append((dec(name), face, ord(rep) if len(rep) == 1 else None, group, bool(own)))
    # and the ones it defines in a loop (digits, /, @, ., ")
    loop = re.search(r"const (\w+)='([^']*)';for\(let \w+=0;\w+<\d+;\w+\+\+\)\{const \w+=\1\.charAt\(\w+\);oe\((\w+),(\w+),(\w+),", src)
    if consts.get(loop.group(3)) == 'math' and consts.get(loop.group(4)) == 'main':
        out += [(ch, 'Main-Regular', ord(ch), consts.get(loop.group(5)), True) for ch in loop.group(2)]
    return out

def katex_symbols():
    r"""KaTeX's maths-mode symbol names: commands (with KaTeX's own names for LaTeX's: \@ngeqq) and plain characters."""
    out = []
    for name, *_ in katex_table():
        if re.fullmatch(r'\\@?[A-Za-z]+', name): out.append(name)
        elif len(name) == 1 and 32 < ord(name) < 127 and name not in TEX_SPECIAL and name not in "'`": out.append(name)
    return sorted(set(out))

# LaTeX's name for a KaTeX symbol: \@ngeqq is \ngeqq, \@cdots \cdots; KaTeX's \vdots is its \varvdots and a strut;
# newtx's \not reads the next token (\not{} stops TeX)
LATEX_NAME = {r'\varvdots': r'\vdots', r'\@not': r'\not\relax'}
def latex_name(s): return LATEX_NAME.get(s) or re.sub(r'^\\@', '\\\\', s)

def probes():
    P = []
    for s in katex_symbols():
        # (an empty group after each: an accent in KaTeX's table would take the next probe as its argument)
        P.append(('sym ' + s, latex_name(s) + '{}' if s.startswith('\\') else s))
        if s.startswith('\\'): P.append(('bold ' + s, r'\boldsymbol{%s{}}' % latex_name(s)))
    # (the punctuation: KaTeX names some of it \lt, \lparen, which LaTeX hasn't)
    for c in LETTERS + DIGITS + list(PUNCT):
        P.append(('chr ' + c, c))
        for alpha in ('mathrm', 'mathbf', 'mathit', 'boldsymbol', 'mathsf', 'mathtt'):
            P.append(('%s %s' % (alpha, c), r'\%s{%s}' % (alpha, c)))
    for c in LETTERS:
        for alpha in ('mathbb', 'mathcal', 'mathfrak', 'mathscr'):
            P.append(('%s %s' % (alpha, c), r'\%s{%s}' % (alpha, c)))
    for g in GREEK:
        for alpha in ('mathrm', 'mathbf', 'boldsymbol', 'mathit'):
            P.append(('%s \\%s' % (alpha, g), r'\%s{\%s}' % (alpha, g)))
    for a in ACCENTS:
        P.append(('accent \\' + a, r'\%s{}' % a))
        P.append(('boldaccent \\' + a, r'\boldsymbol{\%s{}}' % a))
    for d in DELIMS:
        for size in ('big', 'Big', 'bigg', 'Bigg'):
            P.append(('%s %s' % (size, d), r'\%s%s' % (size, d)))
        P.append(('ext ' + d, r'\left%s\vrule height 6cm depth 6cm\right.' % d))
    for op in [s for s in katex_symbols() if s.startswith('\\')]:
        P.append(('display ' + op, r'{\displaystyle%s{}}' % latex_name(op)))
    for name in NEGATED: P.append(('glyph ' + name, name + '{}'))
    return P

# ---- TeX: each probe's glyphs as (TFM name, slot)
def caret(s):
    """A character as \\showbox prints it: itself, ^^xx (hex) or ^^X (code ± 64)."""
    if s.startswith('^^'):
        r = s[2:]
        if len(r) == 2 and re.fullmatch(r'[0-9a-f]{2}', r): return int(r, 16)
        return ord(r) - 64 if ord(r) >= 64 else ord(r) + 64
    return ord(s)

def guarded(tex):
    """A probe typeset only where LaTeX has its commands (TeX stops after 100 errors)."""
    names = [n for n in re.findall(r'\\([A-Za-z]+)', tex) if n not in ('boldsymbol', 'displaystyle', 'left', 'right', 'vrule', 'big', 'Big', 'bigg', 'Bigg',
             'mathrm', 'mathbf', 'mathit', 'mathsf', 'mathtt', 'mathbb', 'mathcal', 'mathfrak', 'mathscr', 'height', 'depth')]
    return ''.join('\\ifdefined\\%s' % n for n in names) + '\\setbox0\\hbox{$%s$}\\showbox0' % tex + '\\fi' * len(names)

def run_tex(pkg, P, chunk=400):
    """Each probe's glyphs (TFM name, slot), typeset in documents of `chunk` probes."""
    out = {}
    for start in range(0, len(P), chunk):
        idx = range(start, min(len(P), start + chunk))
        shown, names = show(pkg, [P[i][1] for i in idx])
        for j, box in shown.items():
            glyphs = [(names.get(fid, fid), caret(ch)) for fid, ch in re.findall(r'^\.+\\([A-Za-z0-9]+/[^ ]+) (\^\^..|\^\^.|.)$', box, re.M)]
            if glyphs: out[idx[j]] = glyphs
    return out

def show(pkg, texs):
    r"""Each maths list typeset alone in an \hbox and \showbox'ed: {index: what \showbox printed}, leaving out the ones
    LaTeX can't set; and each LaTeX font's TFM file (\fontname)."""
    body = ''.join('\\typeout{@@P %d}%s\n' % (i, guarded(t)) for i, t in enumerate(texs))
    with tempfile.TemporaryDirectory() as d:
        def tex(doc):
            open(os.path.join(d, 'p.tex'), 'w').write(doc)
            subprocess.run(['pdflatex', '-translate-file=empty.tcx', '-interaction=batchmode', 'p.tex'], cwd=d, capture_output=True)
            return open(os.path.join(d, 'p.log'), encoding='latin-1').read()
        log = tex(BASE % pkg + body + '\\typeout{@@END}\n\\end{document}\n')
        # the fonts by their LaTeX names, then each one's TFM file (\fontname)
        ids = sorted(set(re.findall(r'^\.+\\([A-Za-z0-9]+/[^ ]+) ', log, re.M)))
        log2 = tex(BASE % pkg + body + ''.join('\\typeout{@@F %s=\\fontname\\csname %s\\endcsname}\\typeout{@@K \\fontname\\csname %s\\endcsname\\space=\\the\\skewchar\\csname %s\\endcsname}\n' % (i, i, i, i) for i in ids) + '\\end{document}\n')
        names = dict(re.findall(r'^@@F (\S+)=(\S+)', log2, re.M))
        for name, k in re.findall(r'^@@K (\S+).*?=(-?\d+)$', log2, re.M):
            if int(k) >= 0: SKEWCHAR[name] = int(k)
    if '@@END' not in log: say('a chunk stopped early at probe', max([int(i) for i in re.findall(r'^@@P (\d+)$', log, re.M)] or [-1]))
    out = {}
    for i, chunk in re.findall(r'^@@P (\d+)\n(.*?)(?=^@@P |^@@END|\Z)', log, re.M | re.S):
        if re.search(r'^! (?!OK\.)', chunk, re.M): continue  # an error (\showbox's own is "! OK."): not a symbol here
        if '> \\box0=' in chunk: out[int(i)] = chunk[chunk.index('> \\box0=') + 9:].split('\n\n')[0]
    return out, names

BOX = re.compile(r'\\([hv])box\((-?[\d.]+)\+(-?[\d.]+)\)x(-?[\d.]+)(?:, shifted (-?[\d.]+))?')
RULE = re.compile(r'\\rule\((-?[\d.]+|\*)\+(-?[\d.]+|\*)\)x(-?[\d.]+|\*)')
GLYPH = re.compile(r'\\([A-Za-z0-9]+/[^ ]+) (\^\^..|\^\^.|.)$')
SPACE = re.compile(r'\\(?:kern ?|glue(?:\([^)]*\))? )(-?[\d.]+)')
def layout(box, names):
    r"""An \hbox as \showbox printed it, laid out as TeX does: (width, height, depth, pieces) in pt, the pieces
    ('glyph', TFM name, slot, its font's size, x, y) and ('rule', x, y, width, height), y up from the baseline."""
    items = [(len(l) - len(l.lstrip('.')), l.lstrip('.')) for l in box.split('\n') if l.strip()]
    def tree(k):
        kids, j = [], k + 1
        while j < len(items) and items[j][0] > items[k][0]:
            if items[j][0] == items[k][0] + 1: kid, j = tree(j); kids.append(kid)
            else: j += 1
        return (items[k][1], kids), j
    dims = lambda text: (lambda m: (m.group(1), float(m.group(2)), float(m.group(3)), float(m.group(4)), float(m.group(5) or 0)))(BOX.match(text))
    rule = lambda m, h, d, w: [v if g == '*' else float(g) for g, v in zip(m.groups(), (h, d, w))]
    pieces = []
    def place(node, x, y):
        kind, h, d, w, _ = dims(node[0])
        if kind == 'h':
            for text, kids in node[1]:
                if BOX.match(text):
                    _, _, _, cw, shift = dims(text); place((text, kids), x, y - shift); x += cw
                elif m := GLYPH.match(text):
                    fid, c = m.group(1), caret(m.group(2))
                    size, tfm = float(fid.rsplit('/', 1)[1]), names.get(fid, fid)
                    pieces.append(('glyph', tfm, c, size, x, y)); x += pl(tfm)['chars'].get(c, {}).get('wd', 0.0) * size
                elif m := RULE.match(text):
                    rh, rd, rw = rule(m, h, d, None); pieces.append(('rule', x, y - rd, rw, rh + rd)); x += rw
                elif m := SPACE.match(text): x += float(m.group(1))
        else:
            v = y + h
            for text, kids in node[1]:
                if BOX.match(text):
                    _, ch, cd, _, shift = dims(text); v -= ch; place((text, kids), x + shift, v); v -= cd
                elif m := RULE.match(text):
                    rh, rd, rw = rule(m, None, None, w); v -= rh; pieces.append(('rule', x, v - rd, rw, rh + rd)); v -= rd
                elif m := SPACE.match(text): v -= float(m.group(1))
    root, _ = tree(0)
    place(root, 0.0, 0.0)
    _, h, d, w, _ = dims(root[0])
    return w, h, d, pieces

# ---- TeX's font files: metrics (tftopl, vftovp) and what a virtual font's characters are made of
def kpse(name):
    return subprocess.run(['kpsewhich', name], capture_output=True, text=True).stdout.strip()

def sexp(text):
    """A property list file read as nested lists of words."""
    stack, cur = [], []
    for tok in re.findall(r'\(|\)|[^\s()]+', text):
        if tok == '(': stack.append(cur); cur = []
        elif tok == ')': done, cur = cur, stack.pop(); cur.append(done)
        else: cur.append(tok)
    return cur

def number(kind, value):
    return {'O': lambda v: int(v, 8), 'D': int, 'H': lambda v: int(v, 16), 'C': ord, 'R': float}[kind](value)

PLS = {}
# a maths font's parameters past the seventh, by number: a symbol font's (8 to 22) and an extension font's (8 to 13).
# tftopl names them only for a font whose coding scheme it knows; newpx's zplsy and newtx's ntxexx it doesn't
SY_PARAMS = {'NUM1': 8, 'NUM2': 9, 'NUM3': 10, 'DENOM1': 11, 'DENOM2': 12, 'SUP1': 13, 'SUP2': 14, 'SUP3': 15, 'SUB1': 16,
             'SUB2': 17, 'SUPDROP': 18, 'SUBDROP': 19, 'DELIM1': 20, 'DELIM2': 21, 'AXISHEIGHT': 22}
EX_PARAMS = {'DEFAULTRULETHICKNESS': 8, 'BIGOPSPACING1': 9, 'BIGOPSPACING2': 10, 'BIGOPSPACING3': 11, 'BIGOPSPACING4': 12, 'BIGOPSPACING5': 13}
def param(dimen, name, numbers):
    return dimen.get(name, dimen.get('P%d' % numbers.get(name, 0), 0.0))

def pl(name):
    """A font's metrics, and for a virtual font its characters' drawing: {'ds', 'dimen', 'fonts', 'chars', 'kern'}."""
    if name in PLS: return PLS[name]
    vf, tfm = kpse(name + '.vf'), kpse(name + '.tfm')
    if not tfm: raise SystemExit('no TFM for ' + name)
    with tempfile.TemporaryDirectory() as d:
        out = os.path.join(d, 'f.pl')
        subprocess.run(['vftovp', vf, tfm, out] if vf else ['tftopl', tfm, out], capture_output=True)
        tree = sexp(open(out, encoding='latin-1').read())
    f = {'ds': 10.0, 'dimen': {}, 'fonts': {}, 'chars': {}, 'kern': {}, 'virtual': bool(vf)}
    for item in tree:
        if not isinstance(item, list) or not item: continue
        head = item[0]
        if head == 'DESIGNSIZE': f['ds'] = float(item[2])
        elif head == 'FONTDIMEN':
            for k in item[1:]:
                # a font whose coding scheme tftopl doesn't know has its parameters by number (param())
                if k[0] == 'PARAMETER': f['dimen']['P%d' % number(k[1], k[2])] = float(k[4])
                else: f['dimen'][k[0]] = float(k[2])
        elif head == 'MAPFONT':
            props = {k[0]: k[1:] for k in item[3:]}
            f['fonts'][number(item[1], item[2])] = (props['FONTNAME'][0], float(props.get('FONTAT', ['R', '1.0'])[1]))
        elif head == 'LIGTABLE':
            labels = []
            for k in item[1:]:
                if k[0] == 'LABEL': labels.append(None if k[1] == 'BOUNDARYCHAR' else number(k[1], k[2]))
                elif k[0] == 'KRN':
                    for l in labels:
                        if l is not None: f['kern'].setdefault(l, {})[number(k[1], k[2])] = float(k[4])
                elif k[0] == 'STOP': labels = []
        elif head == 'CHARACTER':
            c = {'wd': 0.0, 'ht': 0.0, 'dp': 0.0, 'ic': 0.0}
            for k in item[3:]:
                if k[0] in ('CHARWD', 'CHARHT', 'CHARDP', 'CHARIC'): c[k[0][4:].lower()] = float(k[2])
                elif k[0] == 'NEXTLARGER': c['next'] = number(k[1], k[2])
                elif k[0] == 'VARCHAR': c['var'] = {v[0]: number(v[1], v[2]) for v in k[1:]}
                elif k[0] == 'MAP': c['map'] = k[1:]
            f['chars'][number(item[1], item[2])] = c
    PLS[name] = f
    return f

MAPLINES = None
def mapline(name):
    """pdfTeX's map entry for a Type 1 font: its .pfb, encoding vector (or None: its own), slant and extension."""
    global MAPLINES
    if MAPLINES is None:
        MAPLINES = {}
        for line in open(kpse('pdftex.map'), encoding='latin-1'):
            if line.strip() and not line.startswith('%'): MAPLINES.setdefault(line.split()[0], line)
    line = MAPLINES.get(name)
    if not line: return None
    quoted = ' '.join(re.findall(r'"([^"]*)"', line))
    rest = re.sub(r'"[^"]*"', ' ', line).split()
    files = [t.lstrip('<[') for t in rest[1:] if t.startswith('<')]
    slant = re.search(r'([-\d.]+)\s+SlantFont', quoted); extend = re.search(r'([-\d.]+)\s+ExtendFont', quoted)
    return {'pfb': next((f for f in files if f.endswith(('.pfb', '.pfa'))), None), 'enc': next((f for f in files if f.endswith('.enc')), None),
            'slant': float(slant.group(1)) if slant else 0.0, 'extend': float(extend.group(1)) if extend else 1.0}

def resolve(name, code, scale=1.0, x=0.0, y=0.0, depth=0):
    """A character as Type 1 glyphs and rules: [('glyph', type1 name, code, scale, x, y) | ('rule', x, y, w, h)], in ems
    of the font it was asked of (y up)."""
    f = pl(name)
    c = f['chars'].get(code)
    if c is None or depth > 8: return []
    if not f['virtual'] or 'map' not in c: return [('glyph', name, code, scale, x, y)]
    out, font, stack = [], 0, []
    h = v = 0.0
    for op in c['map']:
        k = op[0]
        if k == 'SELECTFONT': font = number(op[1], op[2])
        elif k == 'SETCHAR':
            base, at = f['fonts'][font]
            ch = number(op[1], op[2])
            out += resolve(base, ch, scale * at, x + h * scale, y - v * scale, depth + 1)
            h += pl(base)['chars'].get(ch, {}).get('wd', 0.0) * at
        elif k == 'MOVERIGHT': h += float(op[2])
        elif k == 'MOVELEFT': h -= float(op[2])
        elif k == 'MOVEDOWN': v += float(op[2])
        elif k == 'MOVEUP': v -= float(op[2])
        elif k == 'PUSH': stack.append((h, v))
        elif k == 'POP': h, v = stack.pop()
        elif k == 'SETRULE':
            ht, wd = float(op[2]), float(op[4])
            out.append(('rule', x + h * scale, y - v * scale, wd * scale, ht * scale)); h += wd
    return out

# ---- KaTeX's own metrics (its fontMetricsData, from katex.min.js) and the faces' code points
def katex_metrics():
    src = open(os.path.join(KATEX, 'katex.min.js'), encoding='utf8').read()
    start = src.index('{"AMS-Regular":{')
    depth, i = 0, start
    while True:
        if src[i] == '{': depth += 1
        elif src[i] == '}':
            depth -= 1
            if depth == 0: break
        i += 1
    js = src[start:i + 1]
    js = re.sub(r'([{,])(\d+):', r'\1"\2":', js)
    js = re.sub(r'(?<=[\[,])(-?)\.', r'\g<1>0.', js)
    return json.loads(js)

# ---- the join: each KaTeX face's code point, the maths font's glyph LaTeX sets for the same command
# (earlier kinds win where commands disagree: \Gamma before \mathrm{\Gamma}, which KaTeX draws alike)
KINDS = ['sym', 'chr', 'accent', 'big', 'Big', 'bigg', 'Bigg', 'display', 'ext', 'mathrm', 'mathit', 'mathbf', 'boldsymbol',
         'bold', 'boldaccent', 'mathbb', 'mathcal', 'mathfrak', 'mathscr', 'mathsf', 'mathtt', 'glyph']

# where two commands of one kind pair a KaTeX code point with different glyphs, the command KaTeX's glyph is for (KaTeX
# draws \Diamond as \lozenge, ◊, and \leadsto as \rightsquigarrow; newtx's \Diamond and \leadsto are txfonts' own)
PREFER = {r'sym \lozenge', r'sym \rightsquigarrow'}

def join(P, cm, other):
    r"""Each KaTeX face's code point, and the glyph LaTeX sets from the package for the same command: {(face, code point):
    (rank, font, slot, probe)}. And the code points KaTeX has a glyph of its own for where TeX sets several (\cong in
    Computer Modern, \longrightarrow in both): {(face, code point): probe index}, to be drawn as TeX lays them out."""
    reverse = collections.defaultdict(list)  # (Computer Modern font, slot) -> [(KaTeX face, code point)]
    for face, cps in MAPPING.items():
        for cp, (tex, slot, xs, ys) in cps.items(): reverse[(tex, slot)].append((face, int(cp)))
    found, clash = {}, collections.defaultdict(set)  # (face, cp) -> (rank, font, slot, probe)
    for i, (name, _) in enumerate(P):
        a, b = cm.get(str(i)) or cm.get(i), other.get(str(i)) or other.get(i)
        if not a or not b: continue
        rank = KINDS.index(name.split(' ')[0])
        # the pieces of a command Computer Modern builds (\models: | and =) pair only where no command of one glyph does
        if len(a) > 1: rank += len(KINDS)
        if len(a) != len(b):
            # a glyph one of them repeats (Computer Modern's \iiint is three \int): a match only where no command
            # pairs the glyph alone
            dedupe = lambda g: [x for k, x in enumerate(g) if k == 0 or x != g[k - 1]]
            a, b = dedupe(a), dedupe(b)
            if len(a) != len(b): continue
            rank += len(KINDS)
        for (tex, slot), (font, oslot) in zip(a, b):
            for key in reverse.get((tex, slot), []):
                if key in found and found[key][0] == rank and found[key][1:3] != (font, oslot): clash[key, rank] |= {found[key][3], name}
                if key not in found or found[key][0] > rank or (found[key][0] == rank and name in PREFER): found[key] = (rank, font, oslot, name)
    for key, rank in sorted(clash):
        if found[key][0] == rank: say('  %s %d: %s set different glyphs (%s)' % (*key, ', '.join(sorted(clash[key, rank])), found[key][3]))
    # KaTeX's code points no Computer Modern glyph pairs (KaTeX's own composites: \cong, \longrightarrow, \iint; the
    # maths comma, cmmi's in TeX): the glyph the package sets for the command, or where it sets several, the layout
    faces, own = collections.defaultdict(list), set()
    for kname, face, cp, group, canonical in katex_table():
        if cp and group != 'mathord': faces[kname].append((face, cp))
        if canonical: own.add(kname)
    composites = {}
    # (a code point's own command first: KaTeX's ⋈ is \bowtie's, which it also draws \Join with)
    for i, (name, _) in sorted(enumerate(P), key=lambda p: p[1][0].partition(' ')[2] not in own):
        kind, _, kname = name.partition(' ')
        b = other.get(str(i)) or other.get(i)
        if kind not in ('sym', 'chr', 'display') or not b: continue
        for face, cp in faces.get(kname, []):
            if kind == 'display':
                if face != 'Size1-Regular': continue
                face = 'Size2-Regular'
            if (face, cp) in found or (face, cp) in composites: continue
            if len(b) == 1: found[(face, cp)] = (3 * len(KINDS), b[0][0], b[0][1], name)
            else: composites[(face, cp)] = i
    return found, composites

# ---- the faces: copies of KaTeX's with each joined code point drawn from the maths font's Type 1 glyphs
SKEWCHAR = {}  # TFM name -> its \skewchar (run_chunk reads them from TeX: newtx's ntxmi 127, ntxsy 120)
OUT_FONTS = os.path.join(KATEX, 'fonts')
T1, T1INFO = {}, {}
def ps_string(v):
    """A PostScript string's escapes read (\\050 is '(', \\012 a line break)."""
    esc = {'n': '\n', 'r': '\r', 't': '\t', 'b': '\b', 'f': '\f', '\\': '\\', '(': '(', ')': ')', '\n': ''}
    return re.sub(r'\\([0-7]{1,3}|.)', lambda m: chr(int(m.group(1), 8)) if m.group(1)[0] in '01234567' else esc.get(m.group(1), m.group(1)), v, flags=re.S)
def type1(name):
    """A Type 1 font by its TFM name: (glyph set, encoding vector, font matrix, slant, extension)."""
    if name not in T1:
        from fontTools.t1Lib import T1Font
        m = mapline(name)
        if not m or not m['pfb']: raise SystemExit('no Type 1 font for ' + name)
        path = kpse(m['pfb'])
        font = T1Font(path); font.parse()
        if m['enc']:
            words = re.sub(r'%[^\n]*', '', open(kpse(m['enc']), encoding='latin-1').read())
            vector = re.findall(r'/([^\s/\[\]{}]+)', words[words.index('['):words.index(']')])
        else: vector = font.font['Encoding']
        T1[name] = (font.getGlyphSet(), vector, font.font['FontMatrix'], m['slant'], m['extend'])
        info = font.font.get('FontInfo', {})
        T1INFO[name] = {'path': path, 'name': font.font.get('FontName', name),
                        'notice': ' '.join(re.sub(r'\s+', ' ', ps_string(v)).strip() for v in (info.get('Copyright', ''), info.get('Notice', '')) if v)}
    return T1[name]

# ---- licences: each Type 1 font's, from its own notice and where TeX Live keeps it
LICENCE_GROUPS = {'lppl': '', 'ofl': 'OFL', 'gpl': 'GPL'}  # licence -> the faces' family suffix (TDNewtx, TDNewtxOFL…)
PREFIX = {'times': 'TDNewtx', 'palatino': 'TDNewpx'}
def licence(name):
    """A Type 1 font's licence ('lppl', 'ofl' or 'gpl'): GPL or GNU in its notice first (txfonts, pxfonts, newtx's and
    newpx's fonts made from them, cm-super), then the OFL fonts (STIX, the AMS fonts), then newtx's, newpx's and TeX
    Gyre's own (LPPL 1.3c; TeX Gyre's GUST Font License, LPPL with a request to rename). Anything else stops the run."""
    type1(name)
    info = T1INFO[name]; n, path = info['notice'], info['path'].replace(os.sep, '/')
    if re.search(r'\bGPL|\bGNU|General Public', n) or re.search(r'/public/(txfonts|pxfonts|cm-super)/', path): return 'gpl'
    if re.search(r'STI Pub|American Mathematical Society|Open Font License', n) or '/public/stix/' in path or '/public/amsfonts/' in path: return 'ofl'
    if re.search(r'/public/(newtx|newpx|tex-gyre)/', path): return 'lppl'
    raise SystemExit('no licence known for %s (%s): %r' % (name, path, n))

def sources(src):
    """The Type 1 fonts a face's entry (font, slot) or ('box', size, layout()) is drawn from."""
    if src[0] == 'box':
        laid = src[2][3]
        return {q[1] for p in laid if p[0] == 'glyph' for q in resolve(p[1], p[2]) if q[0] == 'glyph'}
    return {q[1] for q in resolve(*src) if q[0] == 'glyph'}

def by_licence(entries, what):
    """A face's entries split by licence ({licence: entries}); one drawn from fonts of two licences is left out (KaTeX
    draws its own glyph there), and said."""
    out = collections.defaultdict(dict)
    for cp, src in entries.items():
        groups = {licence(f) for f in sources(src)} or {'lppl'}  # (rules only: drawn here)
        if len(groups) > 1: say('  %s U+%04X: from fonts of %s licences, left to KaTeX' % (what, cp, ' and '.join(sorted(groups)))); continue
        out[groups.pop()][cp] = src
    return out

def draw_char(pen, pieces, dx, dy):
    """Draws a resolved character (resolve()) in 1000 units per em, moved by (dx, dy) ems."""
    from fontTools.pens.transformPen import TransformPen
    for p in pieces:
        if p[0] == 'rule':
            _, x, y, w, h = p
            x0, y0, x1, y1 = [round(v * 1000, 3) for v in (x + dx, y + dy, x + dx + w, y + dy + h)]
            pen.moveTo((x0, y0)); pen.lineTo((x1, y0)); pen.lineTo((x1, y1)); pen.lineTo((x0, y1)); pen.closePath()
            continue
        _, name, code, scale, x, y = p
        glyphs, vector, matrix, slant, extend = type1(name)
        gname = vector[code] if code < len(vector) else '.notdef'
        if gname == '.notdef' or gname not in glyphs: continue
        k = 1000 * matrix[0] * scale
        glyphs[gname].draw(TransformPen(pen, (k * extend, 0, k * slant, k, (x + dx) * 1000, (y + dy) * 1000)))

CENTRE, AXIS = collections.defaultdict(set), {}  # face -> code points drawn centred on the axis; design -> its axis height
def make_face(key, face, entries, metrics, outdir, design='', group='lppl'):
    """<PREFIX><group>_<Family><design>-<Style>.woff2 (TDNewtx_Main-Regular, TDNewtxGPL_AMS-Regular): the entries' glyphs
    alone, {code point: (font, slot) or ('box', the design's size, layout())}, all of one licence, with KaTeX_<face>'s
    line metrics (a line's box is as in KaTeX's own); metrics (the design's) updated in place. Returns (path, family,
    style, the Type 1 fonts drawn from, the licence)."""
    from fontTools.ttLib import TTFont
    from fontTools.fontBuilder import FontBuilder
    from fontTools.pens.t2CharStringPen import T2CharStringPen
    from fontTools.pens.boundsPen import BoundsPen
    base = TTFont(os.path.join(OUT_FONTS, 'KaTeX_%s.woff2' % face))
    name_of = lambda cp: 'uni%04X' % cp if cp <= 0xffff else 'u%05X' % cp
    cmap, order, by_name, used = {}, ['.notdef'], {}, set()
    for cp, src in sorted(entries.items()):
        cmap[cp] = name_of(cp); order.append(name_of(cp)); by_name[name_of(cp)] = (cp, src); used |= sources(src)
    # the text faces' space and no-break space, as wide as the text font's interword space (\text{ok x} beside the
    # maths: its spaces are this face's, not the next font's in the list, a system serif's where it has none)
    spaces = {}
    if face.startswith('Main-') and group == 'lppl':
        text = collections.Counter(src[0] for src in entries.values() if src[0] != 'box' and pl(src[0])['dimen'].get('SPACE'))
        if text:
            w = round(pl(text.most_common(1)[0][0])['dimen']['SPACE'] * 1000)
            for cp in (0x20, 0xa0):
                if cp not in cmap: cmap[cp] = name_of(cp); order.append(name_of(cp)); spaces[name_of(cp)] = w
    charstrings, hm = {}, {}
    for name in order:
        if name == '.notdef':
            pen = T2CharStringPen(500, None); charstrings[name] = pen.getCharString(); hm[name] = (500, 0)
        elif name in spaces:
            pen = T2CharStringPen(spaces[name], None); charstrings[name] = pen.getCharString(); hm[name] = (spaces[name], 0)
        else:
            cp, src = by_name[name]
            if src[0] == 'box':
                # a composite as TeX lays it out at the design's size (layout(): pt)
                _, S, (bw, bh, bd, laid) = src
                pieces = [q for p in laid for q in (resolve(p[1], p[2], p[3] / S, p[4] / S, p[5] / S) if p[0] == 'glyph' else [('rule',) + tuple(v / S for v in p[1:])])]
                c, xs, ys, skew = {'wd': bw / S, 'ht': bh / S, 'dp': bd / S, 'ic': 0.0}, 0, 0, 0.0
            else:
                font, slot = src
                c = pl(font)['chars'][slot]
                _, _, xs, ys = MAPPING[face].get(str(cp), [None, None, 0, 0])  # (KaTeX's own place for the glyph it has)
                if cp in CENTRE[face]: ys = round((AXIS[int(design or 10)] - (c['ht'] - c['dp']) / 2) * 1000)
                # a tall delimiter's piece (⎛, ⎜, ⎡…) is stacked in a box that counts no depth below zero, so one raised
                # wholly above its baseline (newtx's pieces stand on theirs, CM's hang below) would leave a gap in the stack
                elif face.startswith('Size') and c['dp'] - ys / 1000 < 0: ys = round(c['dp'] * 1000)
                pieces = resolve(font, slot)
                skew = pl(font)['kern'].get(slot, {}).get(SKEWCHAR.get(font, SKEWCHAR.get(re.sub(r'\d+$', '', font), -1)), 0.0)
            width = round(c['wd'] * 1000)
            pen = T2CharStringPen(width, None); draw_char(pen, pieces, xs / 1000, ys / 1000)
            bounds = BoundsPen(None); draw_char(bounds, pieces, xs / 1000, ys / 1000)
            charstrings[name] = pen.getCharString()
            hm[name] = (width, round(bounds.bounds[0]) if bounds.bounds else 0)
            if metrics is not None: metrics[str(cp)] = [round(c['dp'] - ys / 1000, 5), round(c['ht'] + ys / 1000, 5), round(c['ic'], 5), round(skew, 5), round(c['wd'], 5)]
    family, style = '%s%s_%s%s' % (PREFIX[key], LICENCE_GROUPS[group], face.split('-')[0], design), face.split('-')[1]
    fb = FontBuilder(base['head'].unitsPerEm, isTTF=False)
    fb.setupGlyphOrder(order)
    fb.setupCharacterMap(cmap)
    fb.setupCFF(family + '-' + style, {'FullName': family + ' ' + style, 'FamilyName': family}, charstrings, {})
    fb.setupHorizontalMetrics(hm)
    fb.setupHorizontalHeader(ascent=base['hhea'].ascent, descent=base['hhea'].descent, lineGap=base['hhea'].lineGap)
    fb.setupNameTable({'copyright': notices(used), 'familyName': family, 'styleName': style, 'description': CHANGED[key],
                       'licenseDescription': LICENCE_TEXT[group].replace('<font>', key), 'licenseInfoURL': LICENCE_URL[group]})
    # KaTeX's face's line metrics, as numbers (a line's box is as in KaTeX's own)
    o = base['OS/2']
    fb.setupOS2(sTypoAscender=o.sTypoAscender, sTypoDescender=o.sTypoDescender, sTypoLineGap=o.sTypoLineGap,
                usWinAscent=o.usWinAscent, usWinDescent=o.usWinDescent, sxHeight=getattr(o, 'sxHeight', 0),
                sCapHeight=getattr(o, 'sCapHeight', 0), usWeightClass=o.usWeightClass, fsSelection=o.fsSelection, achVendID='NONE')
    fb.setupPost()
    fb.font.flavor = 'woff2'
    fb.font['head'].created = fb.font['head'].modified = 3786825600  # 2024-01-01: the same bytes each run
    out = os.path.join(outdir, '%s-%s.woff2' % (family, style))
    fb.save(out)
    return out, family, style, used, group

# the notices each face carries (its name table) and the licence file sets out in full
PACKAGE_NAMES = {'times': 'newtxmath', 'palatino': 'newpxmath'}
CHANGED = {k: ('Modified by DiagramTeX (not by the original fonts\' authors, who give no support for it): glyphs %s draws, '
               'taken from its Type 1 fonts, set at their size, moved and re-encoded to the code points KaTeX uses, in '
               'OpenType (CFF), by scripts/generate-math-font-katex.py. Originals: https://ctan.org/pkg/%s' % (v, 'newtx' if k == 'times' else 'newpx'))
           for k, v in PACKAGE_NAMES.items()}
LICENCE_TEXT = {'lppl': 'LaTeX Project Public License 1.3c (https://www.latex-project.org/lppl/lppl-1-3c/); glyphs from TeX Gyre: '
                        'GUST Font License (LPPL 1.3c or later). See fonts/katex-<font>-LICENSE.txt.',
                'ofl': 'This Font Software is licensed under the SIL Open Font License, Version 1.1 (https://openfontlicense.org). '
                       'See fonts/katex-<font>-LICENSE.txt.',
                'gpl': 'GNU General Public License, version 3 (https://www.gnu.org/licenses/gpl-3.0.html), with the '
                       'original fonts\' font exception: a document that embeds this font is not thereby covered by the GPL. '
                       'See fonts/katex-<font>-LICENSE.txt.'}
LICENCE_URL = {'lppl': 'https://www.latex-project.org/lppl/lppl-1-3c/', 'ofl': 'https://openfontlicense.org',
               'gpl': 'https://www.gnu.org/licenses/gpl-3.0.html'}
def notices(names):
    """The Type 1 fonts' own copyright notices, each once (a font without one: its package's author)."""
    out = []
    for n in sorted(names):
        info = T1INFO[n]
        t = info['notice'] or ('%s (Michael Sharpe), LaTeX Project Public License 1.3c' % info['name'])
        if t not in out: out.append(t)
    return ' | '.join(out)

def sigmas(symbol_fonts, extension_font):
    """KaTeX's font parameters (its sigmasAndXis) at text, script and scriptscript sizes, from the package's fonts: its
    symbol font at 10pt maths' three sizes (newtx: ntxsy, ntxsy7, ntxsy5) and its extension font."""
    sy = [pl(n)['dimen'] for n in symbol_fonts]
    ex = pl(extension_font)['dimen']
    names = {'slant': 'SLANT', 'xHeight': 'XHEIGHT', 'quad': 'QUAD', 'num1': 'NUM1', 'num2': 'NUM2', 'num3': 'NUM3',
             'denom1': 'DENOM1', 'denom2': 'DENOM2', 'sup1': 'SUP1', 'sup2': 'SUP2', 'sup3': 'SUP3', 'sub1': 'SUB1',
             'sub2': 'SUB2', 'supDrop': 'SUPDROP', 'subDrop': 'SUBDROP', 'delim1': 'DELIM1', 'delim2': 'DELIM2', 'axisHeight': 'AXISHEIGHT'}
    out = {k: [round(param(d, v, SY_PARAMS), 5) for d in sy] for k, v in names.items()}
    for k, v in {'defaultRuleThickness': 'DEFAULTRULETHICKNESS', 'bigOpSpacing1': 'BIGOPSPACING1', 'bigOpSpacing2': 'BIGOPSPACING2',
                 'bigOpSpacing3': 'BIGOPSPACING3', 'bigOpSpacing4': 'BIGOPSPACING4', 'bigOpSpacing5': 'BIGOPSPACING5'}.items():
        out[k] = [round(param(ex, v, EX_PARAMS), 5)] * 3
    missing = [k for k, v in out.items() if not any(v) and k != 'slant']
    if missing: raise SystemExit('font parameters missing: %s' % missing)
    return out

# ---- sizes, asked of TeX: the maths sizes at each of KaTeX's eleven text sizes (\tiny … \Huge; newtx's \tiny maths is
# 5.5pt and its \scriptsize maths 7.3pt, newpx's 6pt maths 6.5pt), the design each size is drawn in (newtx: ntxmi5
# below 6.3pt, ntxmi7 below 8.6pt; newpx has one), and the Computer Modern a \text takes at each (cmr at the nearest
# size it has: 7pt for a 7.3pt script)
KATEX_SIZES = [.5, .6, .7, .8, .9, 1, 1.2, 1.44, 1.728, 2.074, 2.488]
SIZE_COMMANDS = [r'\tiny', r'\fontsize{6}{7}\selectfont', r'\scriptsize', r'\footnotesize', r'\small', r'\normalsize',
                 r'\large', r'\Large', r'\LARGE', r'\huge', r'\Huge']

def tex_log(pkg, body):
    with tempfile.TemporaryDirectory() as d:
        open(os.path.join(d, 's.tex'), 'w').write(BASE % pkg + '\\makeatletter\n' + body + '\\end{document}\n')
        # (lines unbroken: TeX wraps its log at 79 columns)
        subprocess.run(['pdflatex', '-interaction=batchmode', 's.tex'], cwd=d, capture_output=True, env={**os.environ, 'max_print_line': '100000'})
        return open(os.path.join(d, 's.log'), encoding='latin-1').read()

def at(fontname):
    """\\fontname's 'ntxmi7 at 7.3pt' (or 'cmr7', at its design size) as (TFM name, pt)."""
    m = re.fullmatch(r'(\S+?)(?: at ([\d.]+)pt)?', fontname.strip())
    return m.group(1), float(m.group(2)) if m.group(2) else pl(m.group(1))['ds']

def tex_sizes(key):
    pkg = PACKAGES[key]
    body = ''.join('{%s$\\typeout{@@S %d \\fontname\\textfont1|\\fontname\\scriptfont1|\\fontname\\scriptscriptfont1|'
                   '\\fontname\\textfont2|\\fontname\\scriptfont2|\\fontname\\scriptscriptfont2|\\fontname\\textfont3|'
                   '\\expandafter\\string\\the\\textfont1}$}\n' % (c, i) for i, c in enumerate(SIZE_COMMANDS))
    rows = {int(i): v.split('|') for i, v in re.findall(r'^@@S (\d+) (.*)$', tex_log(pkg, body), re.M)}
    if len(rows) != 11: raise SystemExit('the maths sizes: TeX gave %d of 11' % len(rows))
    maths = [tuple(at(f)[1] for f in rows[i][:3]) for i in range(11)]
    normal = rows[5]
    enc, fam = normal[7].lstrip('\\').split('/')[:2]  # \OML/ntxmi/m/it/10: the letters' font family
    letters = at(normal[0])[0]
    return {'maths': maths, 'symbols': [at(f)[0] for f in normal[3:6]], 'extension': at(normal[6])[0], 'letters': (enc, fam, letters)}

def size_tables(key):
    """KaTeX's size multipliers with the package's maths sizes added, the size each style takes at each text size
    (rows for the sizes a text size's maths is set at too), each KaTeX text size's maths size, and per size: its
    design, and the Computer Modern a \\text is set in there ([family, its size / the maths size])."""
    T = tex_sizes(key)
    sizes = list(KATEX_SIZES)
    def index(pt):
        m = round(pt / 10, 4)
        for i, v in enumerate(sizes):
            if abs(v - m) < 1e-4: return i + 1
        sizes.append(m); return len(sizes)
    rows = [[index(t), index(sc), index(ss)] for t, sc, ss in T['maths']]
    styles = [[i + 1] * 3 for i in range(len(sizes))]
    for k, (t, sc, ss) in enumerate(rows):
        styles[k] = [k + 1, sc, ss]
        styles[t - 1] = [t, sc, ss]
    text = [r[0] for r in rows]
    # each size's design (the letters' font there) and \text's Computer Modern
    enc, fam, letters = T['letters']
    pts = [('%.4f' % (m * 10)).rstrip('0').rstrip('.') for m in sizes]
    body = ''.join('{\\fontsize{%s}{%s}\\usefont{%s}{%s}{m}{it}\\typeout{@@D %d \\fontname\\font}}'
                   '{\\fontsize{%s}{%s}\\usefont{OT1}{cmr}{m}{n}\\typeout{@@C %d \\fontname\\font}}\n'
                   % (p, p, enc, fam, i, p, p, i) for i, p in enumerate(pts))
    log = tex_log(PACKAGES[key], body)
    D = {int(i): at(f) for i, f in re.findall(r'^@@D (\d+) (.*)$', log, re.M)}
    C = {int(i): at(f) for i, f in re.findall(r'^@@C (\d+) (.*)$', log, re.M)}
    def design(name):
        d = name[len(letters):] if name.startswith(letters) else ''
        return int(d) if d.isdigit() else 10
    designs = [design(D[i][0]) for i in range(len(sizes))]
    cm = []
    for i, m in enumerate(sizes):
        name, pt = C[i]
        n = int(re.sub(r'^cmr', '', name))
        cm.append(['KaTeX_Main' if n == 10 else 'TDScript_Main%d' % n, round(pt / (m * 10), 5)])
    columns = {}
    for c, f in enumerate(T['symbols']): columns.setdefault(design(f.replace(T['symbols'][0], letters, 1)), c)
    return {'sizes': sizes, 'styles': styles, 'text': text, 'designs': designs, 'cm': cm, 'base': styles[5][1:],
            'columns': [columns.get(d, 0) for d in designs], 'symbols': T['symbols'], 'extension': T['extension']}

# ---- the radical sign: KaTeX draws \sqrt's sign as Computer Modern's outline (an SVG path with the rule, 0.833em on),
# whatever the font. TeX takes it from the symbol font (newtx: ntxsy's, 0.703em), then the extension font's four larger
# ones and its extensible one, as KaTeX's sqrtMain, sqrtSize1…4 and sqrtTall: each one's outline (in KaTeX's path units,
# 1000 an em, y down from the top of its box: [x, y, the rest relative]), advance and height, from the package's fonts
OUTLINED = set()  # the Type 1 fonts outline() has drawn from (their licences go in the licence file)
def outline(font, slot):
    from fontTools.pens.recordingPen import RecordingPen
    from fontTools.pens.boundsPen import BoundsPen
    c = pl(font)['chars'][slot]
    rec, bounds = RecordingPen(), BoundsPen(None)
    pieces = resolve(font, slot)
    OUTLINED.update(q[1] for q in pieces if q[0] == 'glyph')
    draw_char(rec, pieces, 0, 0); draw_char(bounds, pieces, 0, 0)
    top = c['ht'] * 1000
    num = lambda v: ('%.1f' % v).rstrip('0').rstrip('.').replace('-0', '0') if abs(v - round(v)) >= 0.05 else str(int(round(v)))
    head, out, cur, start = None, [], (0, 0), (0, 0)
    for op, pts in rec.value:
        P = [(x, top - y) for x, y in pts]
        if op == 'moveTo':
            if head is None: head = P[0]
            else: out.append('m%s,%s' % (num(P[0][0] - cur[0]), num(P[0][1] - cur[1])))
            cur = start = P[0]
        elif op in ('lineTo', 'curveTo'):
            out.append(('l' if op == 'lineTo' else 'c') + ','.join('%s,%s' % (num(x - cur[0]), num(y - cur[1])) for x, y in P))
            cur = P[-1]
        elif op in ('closePath', 'endPath'):
            out.append('z'); cur = start
        else: raise SystemExit('outline: %s in %s %d' % (op, font, slot))
    b = bounds.bounds or (0, 0, 0, 0)
    return {'x': round(head[0], 1), 'y': round(head[1], 1), 'd': ''.join(out), 'w': c['wd'], 'h': c['ht'] + c['dp'], 't': c['ht'], 'ink': [round(b[0], 1), round(b[2], 1)]}

def radicals(symbols_font, extension_font):
    chain, slot, E = [outline(symbols_font, 0x70)], 0x70, pl(extension_font)['chars']
    while True:
        chain.append(outline(extension_font, slot))
        if 'next' not in E[slot]: break
        slot = E[slot]['next']
    var = E[slot].get('var')
    if len(chain) != 6 or not var: raise SystemExit('the radicals: %d sizes, extensible %s' % (len(chain), var))
    pieces = {k.lower(): outline(extension_font, v) for k, v in var.items()}
    return {'w': [round(c['w'], 5) for c in chain], 'h': [round(c['h'], 5) for c in chain[:5]], 't': round(chain[0]['t'] * 1000, 2),
            'paths': [[c['x'], c['y'], c['d']] for c in chain[:5]],
            'top': [pieces['top']['x'], pieces['top']['y'], pieces['top']['d'], round(pieces['top']['h'] * 1000, 2)],
            'bot': [pieces['bot']['x'], pieces['bot']['y'], pieces['bot']['d'], round(pieces['bot']['h'] * 1000, 2)],
            'rep': pieces['rep']['ink'] + [round(pieces['rep']['h'] * 1000, 2)], 'metrics': [[round(c['h'] - c['t'], 5), round(c['t'], 5), c['w']] for c in chain[:5]]}

# ---- glyph tables for src/domain/vector-label.ts (as scripts/generate-label-glyphs.js makes them from KaTeX's faces)
# KaTeX's stacked delimiters' repeated pieces (its makeInner draws them as rectangles)
INNER = [0x239c, 0x239f, 0x23a2, 0x23a5, 0x23aa, 0x23d0, 0x2223, 0x2225, 0x2016]
def bars(font, slot, xs=0):
    """A repeated piece's bars (|, the straight part of a big parenthesis): each outline's x range in 1000ths of an
    em, overlapping ones merged."""
    from fontTools.pens.recordingPen import RecordingPen
    pen = RecordingPen(); draw_char(pen, resolve(font, slot), xs / 1000, 0)
    ranges, xs_ = [], []
    for op, pts in pen.value + [('closePath', ())]:
        xs_ += [p[0] for p in pts]
        if op in ('closePath', 'endPath') and xs_: ranges.append([min(xs_), max(xs_)]); xs_ = []
    out = []
    for a, b in sorted(ranges):
        if out and a <= out[-1][1]: out[-1][1] = max(out[-1][1], b)
        else: out.append([a, b])
    return [[round(a, 1), round(b, 1)] for a, b in out]

def glyph_table(path):
    from fontTools.ttLib import TTFont
    from fontTools.pens.recordingPen import RecordingPen
    from fontTools.pens.boundsPen import BoundsPen
    font = TTFont(path)
    gs, order, cmap = font.getGlyphSet(), font.getGlyphOrder(), font.getBestCmap()
    num = lambda v: ('%.1f' % v).rstrip('0').rstrip('.').replace('-0', '0') if abs(v - round(v)) >= 0.05 else str(int(round(v)))
    chars, glyphs = {}, {}
    for cp, name in cmap.items():
        gid = order.index(name); chars[str(cp)] = gid
        if str(gid) in glyphs: continue
        rec = RecordingPen(); gs[name].draw(rec)
        out = []
        for op, pts in rec.value:
            if op == 'moveTo': out.append('M' + ' '.join(num(c) for p in pts for c in p))
            elif op == 'lineTo': out.append('L' + ' '.join(num(c) for p in pts for c in p))
            elif op == 'curveTo': out.append('C' + ' '.join(num(c) for p in pts for c in p))
            elif op == 'qCurveTo': out.append('Q' + ' '.join(num(c) for p in pts for c in p))
            elif op in ('closePath', 'endPath'): out.append('Z')
        b = BoundsPen(gs); gs[name].draw(b); bb = b.bounds or (0, 0, 0, 0)
        glyphs[str(gid)] = [gs[name].width, ''.join(out), *[round(v, 9) for v in bb]]
    return {'em': font['head'].unitsPerEm, 'chars': chars, 'glyphs': glyphs}

def css_rules(key, sizes, designs, families, cm):
    """The rules that draw a formula marked td-<key> (its .katex) in the package's faces at each size: each KaTeX face as
    the package's faces of each licence that has one, then KaTeX's own (the glyphs the package has none of)."""
    S = '.katex.td-%s' % key
    def fam(base, d=10):
        out = []
        for g in LICENCE_GROUPS.values():
            f = '%s%s_%s' % (PREFIX[key], g, base)
            if d != 10 and f + str(d) in families: out.append(f + str(d))
            elif f in families: out.append(f)
        return ','.join(out + ['KaTeX_' + base])
    rules = ['%s{font-family:%s}' % (S, fam('Main')),
             '%s,%s .katex-sizing{--td-main:%s;--td-math:%s;--td-cal:%s}' % (S, S, fam('Main'), fam('Math'), fam('Caligraphic'))]
    for i, d in enumerate(designs, 1):
        tm, r = cm[i - 1]
        n = 10 if tm == 'KaTeX_Main' else int(tm[len('TDScript_Main'):])
        tws = ('%.5f' % (pl('cmr%d' % n)['dimen']['SPACE'] - .25)).rstrip('0')  # its space (katex-scripts-td3.css)
        rules.append('%s .katex-sizing.size%d{--td-main:%s;--td-math:%s;--td-cal:%s;--td-tm:%s;--td-tsz:%s;--td-tws:%sem}' % (S, i, fam('Main', d), fam('Math', d), fam('Caligraphic', d), tm, ('%.5f' % (r - 1)).rstrip('0').rstrip('.') or '0', tws))
    # \text: the text's own font (--td-text, from the label: src/domain/shapes.ts textStyle), or Computer Modern as LaTeX
    # takes it beside these maths (--td-tm), at the size it has nearest the maths size (--td-tsz: cmr7 at 7pt in a
    # 7.3pt script; --td-cmt is 0 for a text font with every size)
    rules.append('%s .text,%s .textrm{font-family:var(--td-text,var(--td-tm,KaTeX_Main))}' % (S, S))
    rules.append('%s .text{font-size:calc(1em*(1 + var(--td-tsz,0)*var(--td-cmt,1)))}' % S)
    rules += ['%s .amsrm,%s .mathbb,%s .textbb{font-family:%s}' % (S, S, S, fam('AMS')),
              '%s .mathfrak,%s .textfrak{font-family:%s}' % (S, S, fam('Fraktur'))]
    for n in (1, 2, 3, 4): rules.append('%s .delimsizing.size%d{font-family:%s}' % (S, n, fam('Size%d' % n)))
    rules += ['%s .delimsizing.mult .delim-size1>span{font-family:%s}' % (S, fam('Size1')), '%s .delimsizing.mult .delim-size4>span{font-family:%s}' % (S, fam('Size4')),
              '%s .op-symbol.small-op{font-family:%s}' % (S, fam('Size1')), '%s .op-symbol.large-op{font-family:%s}' % (S, fam('Size2'))]
    # the sizes KaTeX hasn't: each relative to every other (its own CSS has its eleven)
    for a in range(1, len(sizes) + 1):
        for b in range(1, len(sizes) + 1):
            if a <= len(KATEX_SIZES) and b <= len(KATEX_SIZES): continue
            r = ('%.5f' % (sizes[b - 1] / sizes[a - 1])).rstrip('0').rstrip('.')
            rules.append('%s .katex-sizing.reset-size%d.size%d,%s .fontsize-ensurer.reset-size%d.size%d{font-size:%sem}' % (S, a, b, S, a, b, r))
    return '\n'.join(rules)

# ---- the licence file: public/fonts/katex-<key>-LICENSE.txt
LICENCE_NAMES = {'lppl': 'LaTeX Project Public License 1.3c (glyphs from TeX Gyre: GUST Font License, which is LPPL 1.3c or later)',
                 'ofl': 'SIL Open Font License 1.1', 'gpl': 'GNU General Public License version 3, with the font exception'}
CTAN = {'newtx': 'newtx', 'newpx': 'newpx', 'txfonts': 'txfonts', 'pxfonts': 'pxfonts', 'stix': 'stix', 'tex-gyre': 'tex-gyre',
        'amsfonts': 'amsfonts', 'cm-super': 'cm-super'}
GPL3_MD5 = 'd32239bcb673463ab874e80d47fae504'  # the FSF's text of GPL version 3
def package_of(name):
    m = re.search(r'/fonts/type1/(?:public/)?([^/]+)/', T1INFO[name]['path'].replace(os.sep, '/'))
    return m.group(1) if m else '?'

def write_licence_file(key, built, outlines):
    """Each face's licence, notices, sources and changes, and the licences' texts; the licences used (for the header)."""
    import hashlib
    T = subprocess.run(['kpsewhich', '-var-value', 'TEXMFDIST'], capture_output=True, text=True).stdout.strip()
    doc = lambda *p: open(os.path.join(T, 'doc', *p), encoding='latin-1').read().strip()
    faces = collections.OrderedDict()
    for _, fam, style, used, g in built:
        top = re.sub(r'\d+$', '', fam) if not re.search(r'_Size\d$', fam) else fam
        f = faces.setdefault((top, style), {'group': g, 'used': set(), 'designs': []})
        f['used'] |= used
        if fam != top: f['designs'].append(fam[len(top):])
    used_all = set().union(*(f['used'] for f in faces.values()))
    groups = sorted({f['group'] for f in faces.values()}, key=list(LICENCE_GROUPS).index)
    out = ['KaTeX maths fonts for %s (math-fonts/katex-%s.js)' % (PACKAGE_NAMES[key], key), '=' * 72, '',
           'DiagramTeX draws formulas in %s\'s maths with KaTeX, in fonts made from the package\'s Type 1 fonts by' % PACKAGE_NAMES[key],
           'scripts/generate-math-font-katex.py. The script math-fonts/katex-%s.js holds these fonts (as data: URLs), their' % key,
           'outlines (for pictures of labels) and a few outlines of its own (below). Each font is a separate work under the',
           'licence of the fonts its glyphs come from: no font mixes licences, and none holds KaTeX\'s own fonts\' glyphs (KaTeX',
           'draws the characters these lack in its own fonts: vendor/katex/FONTS-LICENSE.txt).', '',
           'Changes: ' + CHANGED[key], '',
           'Support: the original fonts\' authors and maintainers give no support for these fonts. Report problems to',
           'DiagramTeX (https://github.com/vtneil/diagramtex/issues).', '',
           'Source: the original Type 1 fonts from CTAN (below) and scripts/generate-math-font-katex.py in DiagramTeX\'s source',
           '(https://github.com/vtneil/diagramtex), which makes these fonts from them. This is the corresponding source for',
           'the fonts under the GPL.', '', 'Fonts', '-' * 72]
    for (top, style), f in faces.items():
        out += ['', '%s-%s%s: %s' % (top, style, (' (and its %s designs)' % ', '.join(d + 'pt' for d in sorted(set(f['designs']), key=int, reverse=True))) if f['designs'] else '', LICENCE_NAMES[f['group']]),
                '  From: ' + ', '.join(sorted({'%s.pfb (%s)' % (T1INFO[n]['path'].split(os.sep)[-1][:-4], package_of(n)) for n in f['used']})),
                '  Notices: ' + notices(f['used'])]
    out += ['', 'Outlines in the data', '-' * 72]
    for what, names in outlines:
        if not names: continue
        gs = sorted({licence(n) for n in names}, key=list(LICENCE_GROUPS).index)
        out += ['', '%s: %s' % (what, '; '.join(LICENCE_NAMES[g] for g in gs)),
                '  From: ' + ', '.join(sorted({'%s.pfb (%s)' % (T1INFO[n]['path'].split(os.sep)[-1][:-4], package_of(n)) for n in names})),
                '  Notices: ' + notices(names)]
        used_all |= names; groups = sorted(set(groups) | set(gs), key=list(LICENCE_GROUPS).index)
    out += ['', 'Originals (CTAN)', '-' * 72, '']
    out += ['%s: https://ctan.org/pkg/%s' % (p, CTAN.get(p, p)) for p in sorted({package_of(n) for n in used_all})]
    texts = []
    if 'lppl' in groups:
        texts += [('The LaTeX Project Public License 1.3c', doc('latex', 'base', 'lppl.txt'))]
        if any(package_of(n) == 'tex-gyre' or 'Gyre' in T1INFO[n]['notice'] for n in used_all):
            texts += [('The GUST Font License', doc('fonts', 'tex-gyre', 'GUST-FONT-LICENSE.txt'))]
    if 'ofl' in groups: texts += [('The SIL Open Font License 1.1 (as STIX gives it, with its notice)', doc('fonts', 'stix', 'STIX_Font_License_2010.txt'))]
    if 'gpl' in groups:
        raw = open(os.path.join(T, 'doc', 'plain', 'gfnotation', 'COPYING'), 'rb').read()
        if hashlib.md5(raw).hexdigest() != GPL3_MD5: raise SystemExit('the GPL 3 text in TeX Live is not the FSF\'s')
        gpl = raw.decode('latin-1').rstrip()
        exceptions = []
        pk = {package_of(n) for n in used_all if licence(n) == 'gpl'}
        if pk & {'txfonts', 'pxfonts', 'newtx', 'newpx'}: exceptions.append(doc('fonts', 'txfonts', 'COPYRIGHT'))
        if 'cm-super' in pk:
            r = doc('fonts', 'cm-super', 'README'); exceptions.append(r[r.index('As a special exception'):].split('\n\n')[0])
        texts += [('The font exceptions of the fonts under the GPL', '\n\n'.join(exceptions)), ('The GNU General Public License, version 3', gpl)]
    for title, text in texts: out += ['', '', title, '=' * 72, '', text]
    path = os.path.join(ROOT, 'public', 'fonts', 'katex-%s-LICENSE.txt' % key)
    open(path, 'w', encoding='utf-8').write('\n'.join(out) + '\n')
    say('%s: %s' % (os.path.relpath(path, ROOT), ', '.join(groups)))
    return [{'lppl': 'LPPL 1.3c and the GUST Font License (%s_*)', 'ofl': 'SIL OFL 1.1 (%sOFL_*)', 'gpl': 'GPL 3 with the font exception (%sGPL_*)'}[g] % PREFIX[key] for g in groups]

if __name__ == '__main__':
    import base64, shutil
    key = sys.argv[1] if len(sys.argv) > 1 else 'times'
    P = probes()
    say('%d probes' % len(P))
    cm, other = run_tex('', P), run_tex(PACKAGES[key], P)
    say('typeset: %d with Computer Modern, %d with %s' % (len(cm), len(other), key))
    found, composites = join(P, cm, other)
    # the composites as TeX lays them out (with nothing after them: no space), at each design: text, script and
    # scriptscript style at 10pt ({design: (the size its glyphs are set at, layout())})
    STYLES, LAYOUTS = [(10, ''), (7, r'\scriptstyle'), (5, r'\scriptscriptstyle')], {}
    order = sorted(composites)
    alone = lambda tex: re.sub(r'\{\}(\}?)$', r'\1', tex)
    shown, names = show(PACKAGES[key], ['{%s%s}' % (style, alone(P[composites[k]][1])) for k in order for _, style in STYLES])
    for n, k in enumerate(order):
        L = {}
        for j, (d, _) in enumerate(STYLES):
            if n * len(STYLES) + j not in shown: continue
            box = layout(shown[n * len(STYLES) + j], names)
            L[d] = (max([p[3] for p in box[3] if p[0] == 'glyph'] or [d]), box)
        if 10 in L: LAYOUTS[k] = L; found[k] = (-1, 'box', 0, P[composites[k]][0])
    say('composites: %s' % ' '.join(P[composites[k]][0].split(' ', 1)[1] for k in order if k in LAYOUTS))
    base = katex_metrics()
    faces = collections.defaultdict(dict)
    for (face, cp), (rank, font, slot, probe) in found.items():
        if font == 'box': faces[face][cp] = ('box', *LAYOUTS[(face, cp)][10]); continue
        if (font, slot) == tuple(MAPPING[face].get(str(cp), [None, None])[:2]): continue  # LaTeX sets KaTeX's own glyph
        faces[face][cp] = (font, slot)
        # \big( … \Bigg( on the font's axis, as amsmath's \vcenter sets them (KaTeX draws them where its faces have them)
        if face.startswith('Size') and probe.split(' ')[0] in ('big', 'Big', 'bigg', 'Bigg'): CENTRE[face].add(cp)
    macros = {}
    for i, (name, _) in enumerate(P):
        kind, _, command = name.partition(' ')
        glyphs = other.get(str(i)) or other.get(i)
        if kind == 'glyph' and glyphs and len(glyphs) == 1:
            faces['Main-Regular'][NEGATED[command]] = glyphs[0]
            macros[command] = r'\mathrel{\char"%X}' % NEGATED[command]
    if r'\neq' in macros: macros[r'\ne'] = macros[r'\neq']
    say('its own glyphs for %s' % ' '.join(sorted(macros)))
    Z = size_tables(key)
    sizes, styles, designs = Z['sizes'], Z['styles'], Z['designs']
    S = sigmas(Z['symbols'], Z['extension'])
    # big operators and \surd drawn on the font's axis, as TeX sets them (KaTeX's own sit on Computer Modern's, and
    # KaTeX moves an operator onto the axis only where it's drawn: its box stays)
    AXIS.update(zip((10, 7, 5), S['axisHeight']))
    for _, face, cp, group, _ in katex_table():
        if group == 'op-token' and cp: CENTRE['Size1-Regular'].add(cp); CENTRE['Size2-Regular'].add(cp)
    CENTRE['Main-Regular'].add(0x221a)
    say('maths sizes: %s; designs %s' % (' '.join('%g' % (sizes[t - 1] * 10) for t in Z['text']), sorted(set(designs))))
    work = tempfile.mkdtemp()
    built, metrics, kerns = [], {}, {}
    def kern_table(name, entries):
        # TeX's kerns between two letters of a maths font (newtx's d and x: -0.055em), the second in the same font;
        # KaTeX has none (sizes.tdKern in src/domain/katex-fonts.ts puts them in)
        t = {}
        for cp, (f, s, *_) in entries.items():
            for cp2, (f2, s2, *_) in entries.items():
                if 'box' in (f, f2): continue
                k = pl(f)['kern'].get(s, {}).get(s2) if f2 == f else None
                if k: t.setdefault(str(cp), {})[str(cp2)] = round(k, 5)
        if t: kerns[name] = t
    keep = {}
    def keep_table(name, entries):
        # the glyphs of a maths font (no interword space) with an italic correction: TeX adds it after each (\Pi\Sigma in
        # newtx's ntxmia), where KaTeX runs a word together and keeps its last letter's (TeX's way for a text font's)
        t = sorted(cp for cp, (f, s, *_) in entries.items() if f != 'box' and not pl(f)['dimen'].get('SPACE') and pl(f)['chars'][s].get('ic'))
        if t: keep[name] = t
    def build(face, entries, m, design=''):
        # the face's glyphs, one file per licence (none mixes them); a glyph drawn from fonts of two is KaTeX's own
        split = by_licence(entries, face + design)
        for cp in set(entries) - {cp for g in split.values() for cp in g}:  # KaTeX's own glyph, at its own metrics
            if str(cp) in base[face]: m[str(cp)] = base[face][str(cp)]
            else: m.pop(str(cp), None)
        for group in sorted(split, key=list(LICENCE_GROUPS).index):
            built.append(make_face(key, face, split[group], m, work, design, group))
            say('%s%s: %d glyphs (%s)' % ('  ' if design else '', os.path.basename(built[-1][0]), len(split[group]), group))
        return {cp: v for g in split.values() for cp, v in g.items()}
    for face in sorted(faces):
        m = dict(base[face]); kept = build(face, faces[face], m); metrics[face] = m
        if not face.startswith('Size'): kern_table(face, kept); keep_table(face, kept)  # (\mathrm{AV}: Main's too)
        say('%s: %d of %d glyphs from %s' % (face, len(kept), len(MAPPING[face]), key))
        # the 7pt and 5pt designs (of the faces the size picks: katex-scripts-td3.css's variables): the same glyphs from
        # the package's fonts at that design, where it has one
        for d in (sorted({d for d in designs if d != 10}, reverse=True) if face.split('-')[0] in ('Main', 'Math', 'Caligraphic') else []):
            small = {cp: (('box', *LAYOUTS[(face, cp)][d]) if d in LAYOUTS[(face, cp)] else v) if v[0] == 'box'
                     else (v[0] + str(d), v[1]) if kpse(v[0] + str(d) + '.tfm') else v for cp, v in faces[face].items()}
            if small != faces[face]:
                md = dict(m); kept_d = build(face, small, md, str(d))
                # the design's metrics (KaTeX reads them at the sizes set in it: sizes.tdFace), where they differ
                metrics['%s@%d' % (face, d)] = {cp: v for cp, v in md.items() if m.get(cp) != v}
                if not face.startswith('Size'): kern_table('%s@%d' % (face, d), kept_d); keep_table('%s@%d' % (face, d), kept_d)
    families = {b[1] for b in built}
    main = set(metrics.get('Main-Regular', {})) - set(base['Main-Regular'])  # the code points Main gained (≠, ∉)
    macros = {k: v for k, v in macros.items() if str(int(re.search(r'"([0-9A-F]+)', v).group(1), 16)) in main}
    weight = lambda style: '700' if 'Bold' in style else '400'
    italic = lambda style: 'italic' if 'Italic' in style else 'normal'
    face_css, glyphs = [], {}
    for path, fam, style, *_ in built:
        data = 'data:font/woff2;base64,' + base64.b64encode(open(path, 'rb').read()).decode()
        face_css.append('@font-face{font-family:%s;src:url(%s) format("woff2");font-weight:%s;font-style:%s}' % (fam, data, weight(style), italic(style)))
        glyphs['%s|%s|%s' % (fam, italic(style), weight(style))] = glyph_table(path)
    # a design's styles it has no file of its own for are the 10pt design's (\mathit at 7pt: Times italic has no 7pt design)
    for fam in sorted(families):
        top = re.sub(r'\d+$', '', fam)
        if top == fam: continue
        for _, f10, style, *_ in [b for b in built if b[1] == top]:
            if not any(b[1] == fam and b[2] == style for b in built):
                k10 = '%s|%s|%s' % (f10, italic(style), weight(style))
                face_css.append(next(c for c in face_css if 'font-family:%s;' % f10 in c and 'font-weight:%s;font-style:%s' % (weight(style), italic(style)) in c).replace('font-family:%s;' % f10, 'font-family:%s;' % fam, 1))
                glyphs['%s|%s|%s' % (fam, italic(style), weight(style))] = k10
    # a design's table as its 10pt one's with the glyphs that differ; a style it borrows, by name
    tables, derived, aliases = {}, {}, {}
    for k, t in glyphs.items():
        if isinstance(t, str): aliases[k] = t; continue
        top = re.sub(r'\d+\|', '|', k, count=1)
        if top != k and isinstance(glyphs.get(top), dict) and glyphs[top]['chars'] == t['chars']:
            derived[k] = [top, {g: v for g, v in t['glyphs'].items() if glyphs[top]['glyphs'].get(g) != v}]
        else: tables[k] = t
    glyphs = {'fonts': tables, 'derived': derived, 'aliases': aliases}
    shutil.rmtree(work)
    # each repeated piece as the face KaTeX reads its width from (Size4-Regular where it has one) has it
    inner = {}
    for cp in INNER:
        face = 'Size4-Regular' if str(cp) in base['Size4-Regular'] else 'Size1-Regular'
        src = faces.get(face, {}).get(cp) or faces.get('Size1-Regular', {}).get(cp)
        if not src or src[0] == 'box': continue
        xs = MAPPING[face].get(str(cp), MAPPING['Size1-Regular'].get(str(cp), [None, None, 0, 0]))[2]
        inner[str(cp)] = [round(pl(src[0])['chars'][src[1]]['wd'], 5), bars(src[0], src[1], xs)]
    say('stacked delimiters: %d repeated pieces (%s)' % (len(inner), ' '.join(chr(int(c)) for c in inner)))
    # \vec's arrow (KaTeX draws it whole, from its outline: a combining character isn't placed alike by every browser)
    vec = faces.get('Main-Regular', {}).get(0x20d7)
    if vec and vec[0] != 'box':
        OUTLINED.clear(); o = outline(*vec); vec_from = set(OUTLINED)
        vec = [round(o['w'], 5), round(o['t'], 5), 'M%s,%s%s' % (o['x'], o['y'], o['d'])]
    OUTLINED.clear(); R = radicals(Z['symbols'][0], Z['extension']); sqrt_from = set(OUTLINED)
    # \surd's metrics at its five sizes (KaTeX picks a \sqrt's sign by their height and depth together), the small one
    # on the axis as \surd is set, and its rule as thick as TeX's
    for face, (dp, ht, w) in zip(['Main-Regular', 'Size1-Regular', 'Size2-Regular', 'Size3-Regular', 'Size4-Regular'], R.pop('metrics')):
        ys = AXIS[10] - (ht - dp) / 2 if face in CENTRE and 0x221a in CENTRE[face] else 0
        metrics.setdefault(face, dict(base[face]))['8730'] = [round(dp - ys, 5), round(ht + ys, 5), 0, 0, round(w, 5)]
    S['sqrtRuleThickness'] = [round(R['t'] / 1000, 5)] * 3
    say('radicals: %s wide' % ' '.join('%g' % w for w in R['w']))
    data = {'metrics': metrics, 'kerns': kerns, 'sigmas': S, 'sizes': sizes, 'styles': styles, 'sqrt': R, 'inner': inner, **({'vec': vec} if vec else {}), **({'macros': macros} if macros else {}), 'keep': keep,
            'columns': Z['columns'], 'textSizes': Z['text'], 'baseSizes': Z['base'],
            'faces': '\n'.join(face_css), 'css': css_rules(key, sizes, designs, families, Z['cm']), 'glyphs': glyphs}
    # tracked source (CI has no TeX Live): scripts/compile.js makes public/math-fonts/katex-<key>.js of it
    out = os.path.join(ROOT, 'src', 'domain', 'katex-font-%s.ts' % key)
    licences = write_licence_file(key, built, [('the radical signs (sqrt: KaTeX draws them as SVG paths)', sqrt_from)] +
                                  ([('\\vec\'s arrow (vec: drawn as an SVG path)', vec_from)] if vec else []))
    header = ('Fonts made from %s\'s Type 1 fonts by DiagramTeX, each under its source fonts\' licence: %s. Each face, its '
              'notices and the licences in full: fonts/katex-%s-LICENSE.txt. Metrics from the packages\' TFM files and '
              'KaTeX\'s tables (MIT).' % (PACKAGE_NAMES[key], '; '.join(licences), key))
    open(out, 'w').write('/*! KaTeX in %s maths. %s */\n// Generated by scripts/generate-math-font-katex.py %s: do not edit. Loaded as math-fonts/katex-%s.js\n'
                         '// (scripts/compile.js) by src/domain/katex-font-install.ts and the maths worker; read by src/domain/katex-fonts.ts.\n'
                         'import type { KatexFontData } from \'./katex-fonts\';\nexport const KATEX_FONT: KatexFontData = %s;\n'
                         % (key, header.replace('*/', '* /'), key, key, json.dumps(data, separators=(',', ':'), sort_keys=True)))
    say('%s: %d bytes' % (os.path.relpath(out, ROOT), os.path.getsize(out)))
