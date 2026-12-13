/**
 * BioNexus core domain types. Pure TypeScript, no runtime or React dependencies.
 */

export type EvidenceType = "curated" | "experimental" | "predicted";

/** Where a fact came from, precise enough to re-fetch or cite it. */
export interface EvidenceReference {
  /** Database or service name, e.g. "UniProtKB", "RCSB PDB", "dbSNP". */
  source: string;
  /** The record's identifier inside that source, e.g. "P04637". */
  recordId: string;
  /** ISO-8601 timestamp of when the record was fetched. */
  retrievedAt: string;
  /** Release / version label reported by the source, if any (e.g. "2026_04"). */
  sourceRelease?: string;
  evidenceType: EvidenceType;
  /** Canonical human-facing URL of the record. */
  url?: string;
}

export type BioEntityKind =
  | "gene"
  | "transcript"
  | "protein"
  | "structure"
  | "variant"
  | "sequence";

export type Organism = {
  scientificName: string;
  taxonId?: number;
};

interface BioEntityBase<K extends BioEntityKind> {
  kind: K;
  /** Stable BioNexus id: `${kind}:${namespace}:${accession}`. */
  id: string;
  label: string;
  description?: string;
  organism?: Organism;
  evidence: EvidenceReference[];
}

export interface GeneEntity extends BioEntityBase<"gene"> {
  symbol: string;
  synonyms?: string[];
  ensemblId?: string;
}

export interface TranscriptEntity extends BioEntityBase<"transcript"> {
  accession: string;
  namespace: "refseq" | "ensembl";
  geneSymbol?: string;
}

export interface ProteinEntity extends BioEntityBase<"protein"> {
  accession: string;
  namespace: "uniprot" | "refseq" | "ensembl";
  name?: string;
  geneSymbol?: string;
  length?: number;
  sequence?: string;
  function?: string;
  reviewed?: boolean;
}

export interface StructureEntity extends BioEntityBase<"structure"> {
  pdbId: string;
  method?: string;
  resolutionAngstrom?: number;
}

export interface VariantEntity extends BioEntityBase<"variant"> {
  rsId?: string;
  geneSymbol?: string;
  /** Protein-level change, HGVS-like short form, e.g. "E6V". */
  proteinChange?: {
    ref: string;
    position: number;
    alt: string;
  };
}

export type SequenceAlphabet = "dna" | "rna" | "protein";

export interface SequenceEntity extends BioEntityBase<"sequence"> {
  alphabet: SequenceAlphabet;
  residues: string;
  header?: string;
}

export type BioEntity =
  | GeneEntity
  | TranscriptEntity
  | ProteinEntity
  | StructureEntity
  | VariantEntity
  | SequenceEntity;

export type ProvenanceAction =
  | "identify"
  | "fetch"
  | "analyze"
  | "transform"
  | "navigate";

export type ProvenanceStatus = "ok" | "fallback" | "error";

/** One step in the user's analysis trail. */
export interface ProvenanceEntry {
  id: string;
  timestamp: string;
  action: ProvenanceAction;
  /** Short human description, e.g. "Reverse complement of 42 nt". */
  summary: string;
  input?: string;
  status: ProvenanceStatus;
  evidence?: EvidenceReference[];
  /** Tool / function that produced the step, e.g. "bio-core/sequence.reverseComplement". */
  tool?: string;
}

export interface ProvenanceLog {
  sessionId: string;
  startedAt: string;
  entries: ProvenanceEntry[];
}
