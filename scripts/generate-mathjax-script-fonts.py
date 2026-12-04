#!/usr/bin/env python3
# TeX's script-size designs for Temml's maths (drawn by MathJax: src/domain/mathml-svg.ts), made once at maintenance
# time like scripts/generate-script-fonts.py does for KaTeX. MathJax draws a script by shrinking the 10pt glyphs; LaTeX
# at 10pt sets scripts in the 7pt designs and second-order scripts in the 5pt ones (cmr7/cmr5, cmmi7/cmmi5, cmsy7/cmsy5),
# which are wider per em. For each character MathJax's TeX font takes from cmr10, cmmi10 or cmsy10, this writes that
# slot of the 7pt and 5pt font: its TFM metrics (width, height, depth, italic correction, the skew of an accent over
# it) and its Type 1 outline from TeX Live's AMS fonts, in MathJax's own form (thousandths of an em, y up). A character
# is written only when its 10pt TFM width is MathJax's, which checks that it is the same glyph.
#
# Every size LaTeX sets maths at has its design, as for KaTeX (scripts/generate-script-fonts.py SIZES): its own up to
# 9pt; cmr12 and cmmi12 for 12pt to 14.4pt; cmr17 (and cmmi12) from 17.28pt; cmsy10 from 10pt, which is MathJax's own.
#
#   python3 -I scripts/generate-mathjax-script-fonts.py     (fontTools installed; kpsewhich and node on PATH)
#   -> src/domain/mathjax-cm-designs.ts (built to public/math-fonts/cm-designs.js: scripts/compile.js) and
#      src/domain/mathjax-cm-italic.ts (the 10pt italic corrections, in the app)
import json, os, struct, subprocess
from fontTools.t1Lib import T1Font
from fontTools.pens.svgPathPen import SVGPathPen

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
OUT = os.path.join(ROOT, 'src', 'domain', 'mathjax-cm-designs.ts')
OUT_IC = os.path.join(ROOT, 'src', 'domain', 'mathjax-cm-italic.ts')
DESIGNS = (5, 6, 7, 8, 9, 12, 17)
BIG = {12: {'cmr10': 'cmr12', 'cmmi10': 'cmmi12', 'cmbx10': 'cmbx12'}, 17: {'cmr10': 'cmr17', 'cmmi10': 'cmmi12', 'cmbx10': 'cmbx12'}}  # (cmsy, cmmib: their 10pt)

# KaTeX's mapping (its src/metrics/mapping.pl, as scripts/generate-script-fonts.py has it): 10pt TeX font -> [slot, code
# point] or [first slot, last slot, first code point], for the faces MathJax's "normal" variant shares
KATEX_MAIN = json.loads(open(os.path.join(ROOT, 'scripts', 'generate-script-fonts.py')).read().split("MAP = json.loads('", 1)[1].split("')", 1)[0])['Main-Regular']
# cmmi10's letters as MathJax asks for them: the maths italic code points (U+1D434 …; h is U+210E)
def math_italic():
    out = []
    for i in range(26):
        out.append((65 + i, 0x1D434 + i))
        out.append((97 + i, 0x210E if i == 7 else 0x1D44E + i))
    # Γ Δ Θ Λ Ξ Π Σ Υ Φ Ψ Ω (slots 0-10), then α … ω and the variants (11-39): \epsilon is ϵ, \varepsilon ε, \phi ϕ, \varphi φ
    greek = [0x1D6E4, 0x1D6E5, 0x1D6E9, 0x1D6EC, 0x1D6EF, 0x1D6F1, 0x1D6F4, 0x1D6F6, 0x1D6F7, 0x1D6F9, 0x1D6FA,
             0x1D6FC, 0x1D6FD, 0x1D6FE, 0x1D6FF, 0x1D716, 0x1D701, 0x1D702, 0x1D703, 0x1D704, 0x1D705, 0x1D706, 0x1D707,
             0x1D708, 0x1D709, 0x1D70B, 0x1D70C, 0x1D70E, 0x1D70F, 0x1D710, 0x1D719, 0x1D712, 0x1D713, 0x1D714,
             0x1D700, 0x1D717, 0x1D71B, 0x1D71A, 0x1D70D, 0x1D711]
    out += list(enumerate(greek))
    return out

def tfm(name):
    """A TFM file's characters: slot -> (width, height, depth, italic), in ems, and slot -> {next slot: kern}."""
    path = subprocess.check_output(['kpsewhich', name + '.tfm']).decode().strip()
    data = open(path, 'rb').read()
    lf, lh, bc, ec, nw, nh, nd, ni, nl, nk, ne, np_ = struct.unpack('>12H', data[:24])
    word = lambda k: struct.unpack('>I', data[4 * k:4 * k + 4])[0]
    fix = lambda k: struct.unpack('>i', data[4 * k:4 * k + 4])[0] / 2 ** 20
    ci = 6 + lh; wd = ci + ec - bc + 1; ht = wd + nw; dp = ht + nh; it = dp + nd; lk = it + ni; kn = lk + nl
    chars, kerns = {}, {}
    for c in range(bc, ec + 1):
        w = word(ci + c - bc)
        wi, hd, ii, tag, rem = w >> 24, (w >> 16) & 0xFF, (w >> 10) & 0x3F, (w >> 8) & 3, w & 0xFF
        if not wi: continue
        chars[c] = (fix(wd + wi), fix(ht + (hd >> 4)), fix(dp + (hd & 15)), fix(it + ii))
        if tag == 1:  # a lig/kern program
            i = rem
            first = word(lk + i)
            if (first >> 24) > 128: i = 256 * ((first >> 8) & 0xFF) + (first & 0xFF)
            prog = {}
            while True:
                s = word(lk + i); skip, nxt, op, r = s >> 24, (s >> 16) & 0xFF, (s >> 8) & 0xFF, s & 0xFF
                if op >= 128: prog.setdefault(nxt, fix(kn + 256 * (op - 128) + r))
                if skip >= 128: break
                i += skip + 1
            kerns[c] = prog
    return chars, kerns

types1 = {}
def outline(name, slot):
    if name not in types1:
        path = subprocess.check_output(['kpsewhich', name + '.pfb']).decode().strip()
        font = T1Font(path); font.parse()
        types1[name] = (font.font['Encoding'], font.getGlyphSet())
    enc, glyphs = types1[name]
    gname = enc[slot]
    if gname == '.notdef' or gname not in glyphs: return None
    pen = SVGPathPen(glyphs, ntos=lambda v: str(round(v)))
    glyphs[gname].draw(pen)
    d = pen.getCommands()
    # MathJax's form: the first move without its M, closings left out (it adds M … Z round the whole)
    d = d.replace('Z', '').strip()
    return d[1:] if d.startswith('M') else d

def mathjax_chars(wanted):
    """MathJax's TeX font data for (variant, code point) pairs, as its wrappers see them (font.getChar)."""
    script = """
import { MathJaxTexFont } from '%s/node_modules/@mathjax/mathjax-tex-font/mjs/svg.js';
const font = new MathJaxTexFont();
const want = JSON.parse(process.argv[1]), out = {};
for (const [v, n] of want) { const c = font.getChar(v, n); if (c) out[v + ' ' + n] = [c[0], c[1], c[2], c[3] || {}]; }
console.log(JSON.stringify(out));
""" % ROOT
    res = subprocess.run(['node', '--input-type=module', '-e', script, json.dumps(wanted)], capture_output=True, text=True, check=True)
    return json.loads(res.stdout)

# (variant, code point, 10pt font, slot)
entries = []
for font, items in KATEX_MAIN.items():
    if font not in ('cmr10', 'cmmi10', 'cmsy10'): continue
    for e in items:
        first, last, cp = (e[0], e[0], e[1]) if len(e) == 2 else e
        for k in range(last - first + 1):
            # maths' comma and full stop are cmmi's (LaTeX's \mathcode), not cmr's as KaTeX has them
            if font == 'cmr10' and cp + k in (0x2C, 0x2E): entries.append(('normal', cp + k, 'cmmi10', {0x2C: 59, 0x2E: 58}[cp + k])); continue
            entries.append(('normal', cp + k, font, first + k))
# the maths alphanumerics (MathJax keeps them in "normal", whatever variant asks): cmmi's italic letters, cmbx's bold
# ones and digits (\mathbf), cmmib's bold italic letters (\boldsymbol); and cmsy's calligraphic capitals (\mathcal)
for slot, cp in math_italic():
    entries.append(('normal', cp, 'cmmi10', slot))
    if cp >= 0x1D6E2: entries.append(('normal', cp + 0x3A, 'cmmib10', slot))  # bold italic Greek
for i in range(26):
    entries += [('normal', 0x1D400 + i, 'cmbx10', 65 + i), ('normal', 0x1D41A + i, 'cmbx10', 97 + i),
                ('normal', 0x1D468 + i, 'cmmib10', 65 + i), ('normal', 0x1D482 + i, 'cmmib10', 97 + i),
                ('-tex-calligraphic', 65 + i, 'cmsy10', 65 + i)]
for i in range(10): entries.append(('normal', 0x1D7CE + i, 'cmbx10', 48 + i))
# the upright Greek capitals and digits MathJax draws in maths come from cmr10 (in KATEX_MAIN); the prime is cmsy's
mj = mathjax_chars([[v, n] for v, n, _, _ in entries])

SKEW = {'cmmi10': 127, 'cmmib10': 127, 'cmsy10': 48}  # the fonts' \skewchar
# the maths fonts' letters, whose italic correction TeX adds (a text font's it adds only before a script)
CORRECTED = lambda font, v, n: font in ('cmmi10', 'cmmib10') or v == '-tex-calligraphic'
tables = {d: {} for d in DESIGNS}
# the 10pt maths italic letters' own italic corrections and skews (MathJax's are its own, made for its placement)
ic10 = {}
kept, skipped = 0, []
for v, n, font, slot in entries:
    got = mj.get(f'{v} {n}')
    if not got: continue
    base = tfm(font)[0].get(slot)
    if not base or abs(base[0] - got[2]) > 0.002 or 'p' not in got[3]:
        skipped.append(f'{v} U+{n:04X} {font}:{slot} (MathJax {got[2]}, TFM {base and round(base[0], 3)})'); continue
    if CORRECTED(font, v, n):
        sk10 = tfm(font)[1].get(slot, {}).get(SKEW[font], 0)
        ic10.setdefault(v, {})[n] = [round(base[3], 3), round(sk10, 3)]
    for d in DESIGNS:
        name = BIG[d].get(font, font) if d in BIG else font.replace('10', str(d))
        if name == font: continue  # the 10pt font: MathJax's own
        chars, kerns = tfm(name)
        if slot not in chars: continue
        w, h, dp, ic = chars[slot]
        p = outline(name, slot)
        if p is None: continue
        data = {'p': p}
        if ic and CORRECTED(font, v, n): data['ic'] = round(ic, 3)
        sk = kerns.get(slot, {}).get(SKEW.get(font, -1))
        if sk: data['sk'] = round(sk, 3)
        tables[d].setdefault(v, {})[n] = [round(h, 3), round(dp, 3), round(w, 3), data]
    kept += 1

with open(OUT, 'w') as f:
    f.write('// Generated by scripts/generate-mathjax-script-fonts.py: do not edit. TeX\'s designs at each size (cmr, cmmi, cmsy)\n')
    f.write('// of the characters MathJax\'s TeX font takes from their 10pt ones, in its own form: [height, depth, width,\n')
    f.write('// {p: outline, ic, sk}], in ems of the design; src/domain/mathml-svg.ts draws a formula\'s characters with them.\n')
    f.write('// Outlines: the AMS Type 1 Computer Modern fonts, SIL Open Font License 1.1 (LICENSING.md).\n')
    f.write('type Char = [number, number, number, { p: string; ic?: number; sk?: number }];\n')
    f.write('export const CM_DESIGNS: Record<number, Record<string, Record<number, Char>>> = {\n')
    for d in DESIGNS:
        f.write(f'  {d}: {{\n')
        for v, chars in tables[d].items():
            f.write(f'    {json.dumps(v)}: {{\n')
            for n in sorted(chars):
                h, dp, w, data = chars[n]
                f.write(f'      0x{n:X}: [{h}, {dp}, {w}, {json.dumps(data, separators=(",", ":"))}],\n')
            f.write('    },\n')
        f.write('  },\n')
    f.write('};\n')
with open(OUT_IC, 'w') as f:
    f.write('// Generated by scripts/generate-mathjax-script-fonts.py: do not edit. cmmi10\'s italic corrections and skews of the\n')
    f.write('// maths italic letters, [ic, sk] (MathJax\'s own are made for its own placement: src/domain/mathml-svg.ts).\n')
    f.write('export const ITALIC_10: Record<string, Record<number, [number, number]>> = {\n')
    for v in ic10:
        f.write(f'  {json.dumps(v)}: {{\n')
        for n in sorted(ic10[v]): f.write(f'    0x{n:X}: [{ic10[v][n][0]}, {ic10[v][n][1]}],\n')
        f.write('  },\n')
    f.write('};\n')
print(f'{kept} characters in {len(DESIGNS)} designs -> {os.path.relpath(OUT, ROOT)}; {len(skipped)} not the same glyph as MathJax\'s:')
for s in skipped: print('  ' + s)
