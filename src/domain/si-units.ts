// siunitx's short names for units (siunitx-abbreviations.cfg, loaded with the package): \kohm is \kilo\ohm, \uA \micro\ampere.
// Each unit's short name, the prefixes it is declared with ('-': none), and its full name.
const SHORT: [string, string, string][] = [
  ['A', '-pnumk', 'ampere'], ['Hz', '-mkMGT', 'hertz'], ['mol', '-fpnumk', 'mole'], ['V', '-pnumk', 'volt'], ['l', '-hmu', 'litre'], ['L', '-hmu', 'litre'],
  ['g', '-fpnumk', 'gram'], ['W', '-umkMG', 'watt'], ['J', '-umk', 'joule'], ['eV', '-mkMGT', 'electronvolt'], ['m', '-pnumcdk', 'metre'], ['K', '-', 'kelvin'],
  ['F', '-fp', 'farad'], ['N', '-mkM', 'newton'], ['Pa', '-kMG', 'pascal'], ['ohm', 'mkM', 'ohm'], ['s', '-afpnum', 'second'],
];
const PREFIX: Record<string, string> = { '-': '', a: '\\atto', f: '\\femto', p: '\\pico', n: '\\nano', u: '\\micro', m: '\\milli', c: '\\centi', d: '\\deci', h: '\\hecto', k: '\\kilo', M: '\\mega', G: '\\giga', T: '\\tera' };
const FULL = new Map<string, string>([['amu', '\\atomicmassunit'], ['dB', '\\deci\\bel'], ['kWh', '\\kilo\\watt\\hour']]);
for (const [s, ps, unit] of SHORT) for (const p of ps) FULL.set((p === '-' ? '' : p) + s, `${PREFIX[p]}\\${unit}`);

/** A unit with siunitx's short names written out: \kohm\per\s → \kilo\ohm\per\second. */
export const longUnits = (u: string) => u.replace(/\\([A-Za-z]+)/g, (m, n) => FULL.get(n) ?? m);
