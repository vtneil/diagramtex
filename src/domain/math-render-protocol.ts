export interface MathJob { id: number; engine: 'katex' | 'temml'; tex: string; display: boolean; macros: Record<string, string>; /** Temml's maths font (src/domain/mathml-svg.ts), Computer Modern unless given */ font?: string }
export interface MathResult { id: number; html: string; error?: string }
