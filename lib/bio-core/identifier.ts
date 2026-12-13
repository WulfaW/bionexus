/**
 * Recognises what a user pasted: database accessions, variants, raw
 * sequences / FASTA, or a plain gene symbol. Pure, synchronous, no I/O.
 */

import type { SequenceAlphabet } from "./types";

export type IdentifierKind =
  | "uniprot"
  | "pdb"
  | "refseq"
  | "ensembl"
  | "dbsnp"
  | "protein-variant"
  | "fasta"
  | "dna"
  | "rna"
  | "protein-sequence"
  | "gene-symbol"
  | "unknown";

export type MoleculeHint = "gene" | "transcript" | "protein" | "genomic" | "other";

export interface FastaRecord {
  header: string;
  sequence: string;
  alphabet: SequenceAlphabet;
}

export interface ProteinChange {
  ref: string;
  position: number;
  alt: string;
}

export interface IdentifierMatch {
  kind: IdentifierKind;
  /** Original input, trimmed. */
  raw: string;
  /** Canonical form used for look-ups (upper-cased, whitespace stripped, …). */
  normalized: string;
  /** 0..1 – how sure we are. Single-pattern accessions are ~1. */
  confidence: number;
  /** What sort of molecule the id points at, where the namespace tells us. */
  molecule?: MoleculeHint;
  /** Version suffix for RefSeq / Ensembl / UniProt isoform. */
  version?: string;
  geneSymbol?: string;
  proteinChange?: ProteinChange;
  rsId?: string;
  /** Cleaned residues for sequence kinds (first record for FASTA). */
  sequence?: string;
  alphabet?: SequenceAlphabet;
  fastaRecords?: FastaRecord[];
  /** Other plausible readings, most likely first. */
  alternatives?: IdentifierKind[];
}

// ---------------------------------------------------------------------------
// Patterns
// ---------------------------------------------------------------------------

/** Official UniProtKB accession format (6 or 10 chars), optional isoform. */
export const UNIPROT_RE =
  /^(?:[OPQ][0-9][A-Z0-9]{3}[0-9]|[A-NR-Z][0-9](?:[A-Z][A-Z0-9]{2}[0-9]){1,2})(?:-(\d+))?$/;

/** Classic 4-char PDB id (digit 1-9 + 3 alnum) or extended `pdb_0000xxxx`. */
export const PDB_RE = /^(?:[1-9][A-Z0-9]{3}|PDB_[0-9]{4}[0-9][A-Z0-9]{3})$/;

const REFSEQ_RE = /^(NM|NR|NP|NC|NG|NT|NW|XM|XR|XP|WP|YP|AP)_(\d+)(?:\.(\d+))?$/;
const ENSEMBL_RE = /^ENS([A-Z]{0,6})?(G|T|P|E|R)(\d{11})(?:\.(\d+))?$/;
const DBSNP_RE = /^RS(\d+)$/;

const AA1 = "ACDEFGHIKLMNPQRSTVWY";
const AA3: Record<string, string> = {
  ALA: "A", ARG: "R", ASN: "N", ASP: "D", CYS: "C", GLN: "Q", GLU: "E",
  GLY: "G", HIS: "H", ILE: "I", LEU: "L", LYS: "K", MET: "M", PHE: "F",
  PRO: "P", SER: "S", THR: "T", TRP: "W", TYR: "Y", VAL: "V", TER: "*",
  SEC: "U", PYL: "O",
};

/**
 * `TP53 R175H`, `HBB E6V`, `HBB:p.Glu6Val`, `BRCA1 p.C61G`, optionally
 * followed by `(rs334)`.
 */
const PROTEIN_VARIANT_RE =
  /^([A-Za-z][A-Za-z0-9-]{0,14})[\s:]+(?:p\.)?([A-Za-z]{3}|[A-Za-z])(\d{1,5})([A-Za-z]{3}|[A-Za-z]|\*)(?:\s*\(\s*(rs\d+)\s*\))?$/;

const GENE_SYMBOL_RE = /^[A-Za-z][A-Za-z0-9]*(?:-[A-Za-z0-9]+)*$/;

/** IUPAC nucleotide codes (incl. ambiguity) + gap. */
const NUCLEOTIDE_CHARS = /^[ACGTURYSWKMBDHVN.-]+$/i;
/** IUPAC protein one-letter codes incl. B, Z, X, U, O, stop and gap. */
const PROTEIN_CHARS = /^[ACDEFGHIKLMNPQRSTVWYBZXUO*.-]+$/i;

/** Raw sequences shorter than this are treated as symbols, not sequences. */
export const MIN_RAW_SEQUENCE_LENGTH = 10;

// ---------------------------------------------------------------------------
// Sequence helpers
// ---------------------------------------------------------------------------

/** Strip whitespace and position numbers (GenBank-style) from a residue block. */
export function cleanResidues(input: string): string {
  return input.replace(/[\s\d]/g, "").toUpperCase();
}

/**
 * Decide nucleotide vs protein for an already-cleaned residue string.
 * Returns null when characters fall outside both IUPAC alphabets.
 */
export function classifyResidues(residues: string): SequenceAlphabet | null {
  if (!residues) return null;
  const s = residues.toUpperCase();
  if (NUCLEOTIDE_CHARS.test(s)) {
    let core = 0; // unambiguous bases + N
    let t = 0;
    let u = 0;
    for (const ch of s) {
      if ("ACGTUN".includes(ch)) core++;
      if (ch === "T") t++;
      if (ch === "U") u++;
    }
    const letters = s.replace(/[.-]/g, "").length || 1;
    // A protein made only of nucleotide letters is vanishingly rare, but a
    // short peptide like "ACDKH…" with many B/D/H/V would slip in; require
    // mostly unambiguous bases to call it nucleic acid.
    if (core / letters >= 0.85) {
      if (u > 0 && t === 0) return "rna";
      return "dna";
    }
  }
  if (PROTEIN_CHARS.test(s)) return "protein";
  return null;
}

/** Parse one or more FASTA records. Returns [] if the text is not FASTA. */
export function parseFasta(input: string): FastaRecord[] {
  const text = input.trim();
  if (!text.startsWith(">")) return [];
  const records: FastaRecord[] = [];
  for (const block of text.split(/^>/m)) {
    if (!block.trim()) continue;
    const [headerLine, ...seqLines] = block.split(/\r?\n/);
    const sequence = cleanResidues(seqLines.join(""));
    const alphabet = classifyResidues(sequence);
    if (!sequence || !alphabet) return [];
    records.push({ header: headerLine.trim(), sequence, alphabet });
  }
  return records;
}

function aaToOne(code: string): string | null {
  if (code === "*") return "*";
  if (code.length === 1) {
    const c = code.toUpperCase();
    return AA1.includes(c) || c === "X" ? c : null;
  }
  return AA3[code.toUpperCase()] ?? null;
}

function alphabetKind(a: SequenceAlphabet): IdentifierKind {
  return a === "dna" ? "dna" : a === "rna" ? "rna" : "protein-sequence";
}

// ---------------------------------------------------------------------------
// Main entry point
// ---------------------------------------------------------------------------

export function identify(input: string): IdentifierMatch {
  const raw = (input ?? "").trim();
  if (!raw) return { kind: "unknown", raw, normalized: "", confidence: 0 };

  // 1. FASTA
  if (raw.startsWith(">")) {
    const records = parseFasta(raw);
    if (records.length) {
      const first = records[0];
      return {
        kind: "fasta",
        raw,
        normalized: first.sequence,
        confidence: 1,
        sequence: first.sequence,
        alphabet: first.alphabet,
        fastaRecords: records,
      };
    }
    return { kind: "unknown", raw, normalized: raw, confidence: 0 };
  }

  const isSingleToken = !/\s/.test(raw);
  const token = raw.toUpperCase();

  if (isSingleToken) {
    // 2. dbSNP
    const rs = DBSNP_RE.exec(token);
    if (rs) {
      const id = `rs${rs[1]}`;
      return { kind: "dbsnp", raw, normalized: id, rsId: id, confidence: 1, molecule: "other" };
    }

    // 3. RefSeq
    const ref = REFSEQ_RE.exec(token);
    if (ref) {
      const prefix = ref[1];
      const molecule: MoleculeHint =
        prefix.endsWith("P") ? "protein"
        : prefix === "NM" || prefix === "NR" || prefix === "XM" || prefix === "XR" ? "transcript"
        : "genomic";
      return {
        kind: "refseq",
        raw,
        normalized: `${prefix}_${ref[2]}${ref[3] ? `.${ref[3]}` : ""}`,
        version: ref[3],
        molecule,
        confidence: 1,
      };
    }

    // 4. Ensembl
    const ens = ENSEMBL_RE.exec(token);
    if (ens) {
      const type = ens[2];
      const molecule: MoleculeHint =
        type === "G" ? "gene" : type === "T" ? "transcript" : type === "P" ? "protein" : "other";
      return {
        kind: "ensembl",
        raw,
        normalized: token,
        version: ens[4],
        molecule,
        confidence: 1,
      };
    }

    // 5. UniProt
    const up = UNIPROT_RE.exec(token);
    if (up) {
      return {
        kind: "uniprot",
        raw,
        normalized: token,
        version: up[1],
        molecule: "protein",
        confidence: 0.95,
      };
    }

    // 6. PDB
    if (PDB_RE.test(token)) {
      return { kind: "pdb", raw, normalized: token, confidence: 0.9, alternatives: ["gene-symbol"] };
    }
  }

  // 7. Protein variant: "HBB E6V", "TP53 p.Arg175His", "HBB E6V (rs334)"
  const pv = PROTEIN_VARIANT_RE.exec(raw);
  if (pv) {
    const ref = aaToOne(pv[2]);
    const alt = aaToOne(pv[4]);
    const gene = pv[1].toUpperCase();
    // Make sure the "gene" part isn't itself a sequence (e.g. "ACGT A1C")
    if (ref && alt && ref !== "*" && GENE_SYMBOL_RE.test(gene)) {
      const position = Number(pv[3]);
      const rsId = pv[5]?.toLowerCase();
      return {
        kind: "protein-variant",
        raw,
        normalized: `${gene} ${ref}${position}${alt}`,
        geneSymbol: gene,
        proteinChange: { ref, position, alt },
        rsId,
        confidence: 0.9,
      };
    }
  }

  // 8. Raw sequence (allow whitespace / line breaks / position numbers)
  if (/^[A-Za-z\d\s*.-]+$/.test(raw)) {
    const residues = cleanResidues(raw);
    const hasLetters = /[A-Z]/.test(residues);
    if (hasLetters && residues.length >= MIN_RAW_SEQUENCE_LENGTH) {
      const alphabet = classifyResidues(residues);
      // A long-ish single token with digits is more likely a symbol / id than a sequence
      const looksLikeSymbol = isSingleToken && /\d/.test(raw) && residues.length < 20;
      if (alphabet && !looksLikeSymbol) {
        const kind = alphabetKind(alphabet);
        return {
          kind,
          raw,
          normalized: residues,
          sequence: residues,
          alphabet,
          confidence: alphabet === "protein" ? 0.75 : 0.9,
          alternatives: alphabet === "protein" ? [] : ["protein-sequence"],
        };
      }
    }
  }

  // 9. Gene symbol
  if (isSingleToken && raw.length <= 20 && GENE_SYMBOL_RE.test(raw)) {
    const symbol = token;
    const isUpper = raw === raw.toUpperCase();
    return {
      kind: "gene-symbol",
      raw,
      normalized: symbol,
      geneSymbol: symbol,
      molecule: "gene",
      confidence: isUpper ? 0.7 : 0.5,
    };
  }

  return { kind: "unknown", raw, normalized: raw, confidence: 0 };
}

export const IDENTIFIER_LABELS: Record<IdentifierKind, string> = {
  uniprot: "UniProt accession",
  pdb: "PDB structure",
  refseq: "RefSeq",
  ensembl: "Ensembl",
  dbsnp: "dbSNP variant",
  "protein-variant": "Protein variant",
  fasta: "FASTA",
  dna: "DNA sequence",
  rna: "RNA sequence",
  "protein-sequence": "Protein sequence",
  "gene-symbol": "Gene symbol",
  unknown: "Unrecognised",
};

export function isSequenceKind(kind: IdentifierKind): boolean {
  return kind === "dna" || kind === "rna" || kind === "protein-sequence" || kind === "fasta";
}
