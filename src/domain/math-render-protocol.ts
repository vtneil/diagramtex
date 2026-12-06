export interface MathJob { id: number; engine: 'katex' | 'temml'; tex: string; display: boolean; macros: Record<string, string>; /** the maths font (Temml's: src/domain/mathml-svg.ts; KaTeX's: src/domain/katex-fonts.ts), Computer Modern unless given */ font?: string }
export interface MathResult { id: number; html: string; error?: string }
