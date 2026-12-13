/**
 * Browser-safe sequence utilities. Pure functions, no dependencies.
 */

import { classifyResidues, cleanResidues } from "./identifier";
import type { SequenceAlphabet } from "./types";

export { cleanResidues as cleanSequence, classifyResidues as detectAlphabet };

const COMPLEMENT: Record<string, string> = {
  A: "T", T: "A", U: "A", G: "C", C: "G",
  R: "Y", Y: "R", S: "S", W: "W", K: "M", M: "K",
  B: "V", V: "B", D: "H", H: "D", N: "N",
  "-": "-", ".": ".",
};

/** Number of residues, ignoring whitespace, digits and gap characters. */
export function sequenceLength(seq: string): number {
  return cleanResidues(seq).replace(/[.-]/g, "").length;
}

export interface BaseComposition {
  A: number;
  C: number;
  G: number;
  T: number;
  U: number;
  N: number;
  other: number;
}

export function baseComposition(seq: string): BaseComposition {
  const out: BaseComposition = { A: 0, C: 0, G: 0, T: 0, U: 0, N: 0, other: 0 };
  for (const ch of cleanResidues(seq)) {
    if (ch === "-" || ch === ".") continue;
    if (ch in out && ch !== "other") out[ch as keyof Omit<BaseComposition, "other">]++;
    else out.other++;
  }
  return out;
}

/**
 * GC content as a percentage (0-100). Counts G, C and S (strong) against all
 * bases with a defined strength (A, C, G, T, U, S, W). N and other ambiguity
 * codes are excluded from the denominator. Returns 0 for empty input.
 */
export function gcContent(seq: string): number {
  let gc = 0;
  let total = 0;
  for (const ch of cleanResidues(seq)) {
    if (ch === "G" || ch === "C" || ch === "S") {
      gc++;
      total++;
    } else if (ch === "A" || ch === "T" || ch === "U" || ch === "W") {
      total++;
    }
  }
  return total === 0 ? 0 : (gc / total) * 100;
}

/** Complement (no reversal). RNA input (has U, no T) gets U instead of T. */
export function complement(seq: string): string {
  const clean = cleanResidues(seq);
  const isRna = clean.includes("U") && !clean.includes("T");
  let out = "";
  for (const ch of clean) {
    const c = COMPLEMENT[ch];
    if (c === undefined) throw new Error(`Invalid nucleotide "${ch}"`);
    out += isRna && c === "T" ? "U" : c;
  }
  return out;
}

export function reverseComplement(seq: string): string {
  return complement(seq).split("").reverse().join("");
}

/** DNA -> RNA (T -> U). */
export function transcribe(dna: string): string {
  return cleanResidues(dna).replace(/T/g, "U");
}

/** RNA -> DNA (U -> T). */
export function reverseTranscribe(rna: string): string {
  return cleanResidues(rna).replace(/U/g, "T");
}

const BASES = "TCAG";
const AMINO = "FFLLSSSSYY**CC*WLLLLPPPPHHQQRRRRIIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG";

/** NCBI translation table 1 (Standard). Keys are DNA codons. */
export const STANDARD_CODE: Readonly<Record<string, string>> = (() => {
  const table: Record<string, string> = {};
  let i = 0;
  for (const a of BASES) for (const b of BASES) for (const c of BASES) table[a + b + c] = AMINO[i++];
  return table;
})();

export interface TranslateOptions {
  /** Stop at the first stop codon (stop itself is not included). Default false. */
  toStop?: boolean;
  /** Reading frame offset 0, 1 or 2. Default 0 (frame 1). */
  frame?: 0 | 1 | 2;
}

/**
 * Translate a DNA or RNA sequence with the standard genetic code.
 * Stops are written as "*", codons with ambiguous bases as "X".
 * A trailing partial codon is ignored.
 */
export function translate(seq: string, opts: TranslateOptions = {}): string {
  const dna = reverseTranscribe(seq).replace(/[.-]/g, "");
  const frame = opts.frame ?? 0;
  let protein = "";
  for (let i = frame; i + 3 <= dna.length; i += 3) {
    const aa = STANDARD_CODE[dna.slice(i, i + 3)] ?? "X";
    if (aa === "*" && opts.toStop) break;
    protein += aa;
  }
  return protein;
}

export interface SequenceStats {
  alphabet: SequenceAlphabet | null;
  length: number;
  gcPercent: number | null;
  composition: BaseComposition | null;
}

export function sequenceStats(seq: string): SequenceStats {
  const clean = cleanResidues(seq);
  const alphabet = classifyResidues(clean);
  const nucleic = alphabet === "dna" || alphabet === "rna";
  return {
    alphabet,
    length: sequenceLength(clean),
    gcPercent: nucleic ? gcContent(clean) : null,
    composition: nucleic ? baseComposition(clean) : null,
  };
}
