#!/usr/bin/env python3
# TeX's kerns between two symbols of one Computer Modern font, for KaTeX's own faces, made once at maintenance time (like
# scripts/generate-script-fonts.py). In maths TeX kerns a symbol by its font's table when the next is of the same font
# (tex.web's make_ord): \mathrm{AV} is cmr10's A, V less 0.111em, \mathsf{AV} cmss10's, and $df$ cmmi10's d, f less
# 0.167em. KaTeX has no kerns; src/domain/katex-fonts.ts puts these in (sizes.tdKern). Each KaTeX face's glyphs are
# matched to their TeX font and slot by KaTeX's own map (scripts/katex-mapping.json); TeX's maths , . and / are cmmi's
# (their mathcodes name the letters' family), where KaTeX draws them in its Main face, so cmmi's kerns with them are
# given under the maths italic faces by their code points. Kerns with a font's skewchar only place accents (KaTeX's
# skew) and are left out. Writes src/domain/katex-cm-kerns.ts, tracked: the build has no TeX.
#
#   python3 -I scripts/generate-katex-cm-kerns.py      (TeX Live's kpsewhich and tftopl on PATH)
import importlib.util, json, os

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location('katexfont', os.path.join(HERE, 'generate-math-font-katex.py'))
G = importlib.util.module_from_spec(spec); spec.loader.exec_module(G)  # its TFM reader (tftopl) and KaTeX's map

# the faces maths sets in a font with kerns (KaTeX's Typewriter, AMS, Fraktur, Script and calligraphic letters have
# none but the skewchar's)
FACES = ['Main-Regular', 'Main-Bold', 'Main-Italic', 'Main-BoldItalic', 'Math-Italic', 'Math-BoldItalic',
         'SansSerif-Regular', 'SansSerif-Bold', 'SansSerif-Italic']
# the maths , . and / (cmmi's slots 59, 58 and 61), drawn as KaTeX's Main glyphs, given under the italic faces
MATH_PUNCT = {'Math-Italic': 'cmmi10', 'Math-BoldItalic': 'cmmib10'}
SKEW = {'cmmi10': 127, 'cmmib10': 127, 'cmsy10': 48, 'cmbsy10': 48}

out, keep = {}, {}
for face in FACES:
    entries = {int(cp): (f, s) for cp, (f, s, *_) in G.MAPPING[face].items() if f != 'box'}
    if face in MATH_PUNCT:
        for cp, s in ((44, 59), (46, 58), (47, 61)): entries[cp] = (MATH_PUNCT[face], s)
    slots = {}
    for cp, (f, s) in entries.items(): slots.setdefault((f, s), []).append(cp)
    table = {}
    for cp, (f, s) in sorted(entries.items()):
        for s2, k in sorted(G.pl(f)['kern'].get(s, {}).items()):
            if s2 == SKEW.get(f) or not k: continue
            for cp2 in slots.get((f, s2), []): table.setdefault(cp, {})[cp2] = round(k, 5)
    out[face] = table
    # a maths font's glyphs (no interword space) with an italic correction, which TeX keeps before a kern where a text
    # font's (cmr's) is dropped (tex.web §755): cmmi's \partial in KaTeX's Main face (the maths italic faces keep all)
    keep[face] = sorted(cp for cp, (f, s) in entries.items() if not G.pl(f)['dimen'].get('SPACE') and G.pl(f)['chars'][s].get('ic'))
    print(face, sum(len(t) for t in table.values()), 'kerns,', len(keep[face]), 'kept italic corrections')

body = json.dumps({f: {str(a): {str(b): k for b, k in t.items()} for a, t in out[f].items()} for f in FACES}, separators=(',', ':'))
target = os.path.join(HERE, '..', 'src', 'domain', 'katex-cm-kerns.ts')
with open(target, 'w') as fh:
    fh.write('// TeX\'s kerns between two symbols of one Computer Modern font (cmr10, cmbx10, cmti10, cmbxti10, cmmi10, cmmib10,\n'
             '// cmss10, cmssbx10, cmssi10), by KaTeX face: code point -> next code point -> em; and the glyphs of each face from a\n'
             '// maths font with an italic correction (kept before a kern). Made by scripts/generate-katex-cm-kerns.py from\n'
             '// TeX Live\'s TFM files; src/domain/katex-fonts.ts puts them to use.\n'
             'export const CM_KERNS: Record<string, Record<string, Record<string, number>>> = ' + body + ';\n'
             'export const CM_KEEP: Record<string, number[]> = ' + json.dumps({f: keep[f] for f in FACES if keep[f] and not f.startswith('Math-')}, separators=(',', ':')) + ';\n')
print('wrote', os.path.relpath(target, os.path.join(HERE, '..')), os.path.getsize(target), 'bytes')
