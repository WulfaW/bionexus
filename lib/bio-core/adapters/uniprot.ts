/**
 * UniProtKB REST adapter (https://rest.uniprot.org). Pure TypeScript: takes an
 * injectable fetch so it runs in the browser, in Node and in tests.
 *
 * On rate limiting (429/503), network failure or timeout it retries with
 * backoff, then falls back to a small bundled snapshot so the UI never dead-ends.
 */

import type { EvidenceReference, ProteinEntity } from "../types";

export const UNIPROT_BASE_URL = "https://rest.uniprot.org/uniprotkb";

export type AdapterStatus = "live" | "fallback" | "error";

export interface AdapterResult<T> {
  status: AdapterStatus;
  data: T | null;
  evidence: EvidenceReference | null;
  error?: string;
}

export interface UniProtOptions {
  fetch?: typeof fetch;
  signal?: AbortSignal;
  /** Per-request timeout in ms. Default 8000. */
  timeoutMs?: number;
  /** Retries on 429/5xx/network errors. Default 2. */
  retries?: number;
  /** Base backoff in ms (doubles each retry). Default 500. */
  backoffMs?: number;
  /** Organism for gene-symbol search. Default 9606 (human). */
  taxonId?: number;
  /** Clock injection for tests. */
  now?: () => Date;
}

// --- Raw API shapes (only the fields we read) ------------------------------

interface UniProtJson {
  primaryAccession: string;
  uniProtkbId?: string;
  entryType?: string;
  proteinDescription?: {
    recommendedName?: { fullName?: { value: string } };
    submissionNames?: { fullName?: { value: string } }[];
  };
  genes?: { geneName?: { value: string } }[];
  organism?: { scientificName?: string; taxonId?: number };
  sequence?: { value?: string; length?: number };
  comments?: { commentType?: string; texts?: { value: string }[] }[];
}

// --- Fallback snapshot ------------------------------------------------------

type Snapshot = Omit<ProteinEntity, "evidence" | "id" | "kind" | "namespace">;

/** Minimal offline snapshot for quick-start examples. Values from UniProtKB. */
export const UNIPROT_FALLBACK: Record<string, Snapshot> = {
  P04637: {
    accession: "P04637",
    label: "P53_HUMAN",
    name: "Cellular tumor antigen p53",
    geneSymbol: "TP53",
    organism: { scientificName: "Homo sapiens", taxonId: 9606 },
    length: 393,
    reviewed: true,
    function:
      "Multifunctional transcription factor that induces cell cycle arrest, DNA repair or apoptosis upon binding to its target DNA sequence.",
  },
  P68871: {
    accession: "P68871",
    label: "HBB_HUMAN",
    name: "Hemoglobin subunit beta",
    geneSymbol: "HBB",
    organism: { scientificName: "Homo sapiens", taxonId: 9606 },
    length: 147,
    reviewed: true,
    function: "Involved in oxygen transport from the lung to the various peripheral tissues.",
  },
  P38398: {
    accession: "P38398",
    label: "BRCA1_HUMAN",
    name: "Breast cancer type 1 susceptibility protein",
    geneSymbol: "BRCA1",
    organism: { scientificName: "Homo sapiens", taxonId: 9606 },
    length: 1863,
    reviewed: true,
    function:
      "E3 ubiquitin-protein ligase that specifically mediates the formation of 'Lys-6'-linked polyubiquitin chains and plays a central role in DNA repair.",
  },
};

const FALLBACK_BY_GENE: Record<string, string> = Object.fromEntries(
  Object.values(UNIPROT_FALLBACK).map((s) => [s.geneSymbol!, s.accession]),
);

// --- Helpers ----------------------------------------------------------------

export function uniprotEntryUrl(accession: string): string {
  return `https://www.uniprot.org/uniprotkb/${encodeURIComponent(accession)}/entry`;
}

function toEntity(json: UniProtJson, evidence: EvidenceReference): ProteinEntity {
  const name =
    json.proteinDescription?.recommendedName?.fullName?.value ??
    json.proteinDescription?.submissionNames?.[0]?.fullName?.value;
  const fn = json.comments?.find((c) => c.commentType === "FUNCTION")?.texts?.[0]?.value;
  return {
    kind: "protein",
    id: `protein:uniprot:${json.primaryAccession}`,
    namespace: "uniprot",
    accession: json.primaryAccession,
    label: json.uniProtkbId ?? json.primaryAccession,
    name,
    geneSymbol: json.genes?.[0]?.geneName?.value,
    organism: json.organism?.scientificName
      ? { scientificName: json.organism.scientificName, taxonId: json.organism.taxonId }
      : undefined,
    length: json.sequence?.length,
    sequence: json.sequence?.value,
    function: fn,
    reviewed: json.entryType ? json.entryType.includes("reviewed") && !json.entryType.includes("unreviewed") : undefined,
    evidence: [evidence],
  };
}

function fallbackResult(accession: string | undefined, error: string, now: Date): AdapterResult<ProteinEntity> {
  const snap = accession ? UNIPROT_FALLBACK[accession] : undefined;
  if (!snap) return { status: "error", data: null, evidence: null, error };
  const evidence: EvidenceReference = {
    source: "UniProtKB (bundled snapshot)",
    recordId: snap.accession,
    retrievedAt: now.toISOString(),
    sourceRelease: "offline-snapshot",
    evidenceType: "curated",
    url: uniprotEntryUrl(snap.accession),
  };
  return {
    status: "fallback",
    error,
    evidence,
    data: {
      ...snap,
      kind: "protein",
      id: `protein:uniprot:${snap.accession}`,
      namespace: "uniprot",
      evidence: [evidence],
    },
  };
}

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(t);
      reject(signal.reason);
    });
  });

class HttpError extends Error {
  constructor(public status: number, public retryAfterMs?: number) {
    super(`UniProt HTTP ${status}`);
  }
}

async function requestJson<T>(url: string, opts: UniProtOptions): Promise<{ json: T; release?: string }> {
  const f = opts.fetch ?? globalThis.fetch;
  const retries = opts.retries ?? 2;
  const backoff = opts.backoffMs ?? 500;
  let lastErr: unknown;

  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctrl = new AbortController();
    const onAbort = () => ctrl.abort(opts.signal?.reason);
    opts.signal?.addEventListener("abort", onAbort);
    const timer = setTimeout(() => ctrl.abort(new Error("timeout")), opts.timeoutMs ?? 8000);
    try {
      const res = await f(url, { headers: { Accept: "application/json" }, signal: ctrl.signal });
      if (res.ok) {
        return { json: (await res.json()) as T, release: res.headers.get("x-uniprot-release") ?? undefined };
      }
      const retryAfter = Number(res.headers.get("retry-after"));
      lastErr = new HttpError(res.status, Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : undefined);
      // Only retry on rate limiting / transient server errors.
      if (res.status !== 429 && res.status < 500) throw lastErr;
    } catch (err) {
      if (opts.signal?.aborted) throw err;
      if (err instanceof HttpError && err.status !== 429 && err.status < 500) throw err;
      lastErr = err;
    } finally {
      clearTimeout(timer);
      opts.signal?.removeEventListener("abort", onAbort);
    }
    if (attempt < retries) {
      const wait = lastErr instanceof HttpError && lastErr.retryAfterMs ? lastErr.retryAfterMs : backoff * 2 ** attempt;
      await sleep(Math.min(wait, 10_000), opts.signal);
    }
  }
  throw lastErr;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

// --- Public API -------------------------------------------------------------

/** Fetch a UniProtKB entry by accession (isoform suffix allowed). */
export async function fetchUniProtEntry(
  accession: string,
  opts: UniProtOptions = {},
): Promise<AdapterResult<ProteinEntity>> {
  const acc = accession.trim().toUpperCase();
  const now = opts.now ?? (() => new Date());
  try {
    const { json, release } = await requestJson<UniProtJson>(
      `${UNIPROT_BASE_URL}/${encodeURIComponent(acc)}?format=json`,
      opts,
    );
    const evidence: EvidenceReference = {
      source: "UniProtKB",
      recordId: json.primaryAccession,
      retrievedAt: now().toISOString(),
      sourceRelease: release,
      evidenceType: "curated",
      url: uniprotEntryUrl(json.primaryAccession),
    };
    return { status: "live", data: toEntity(json, evidence), evidence };
  } catch (err) {
    return fallbackResult(acc.split("-")[0], errorMessage(err), now());
  }
}

/** Find the reviewed (Swiss-Prot) entry for a gene symbol in one organism. */
export async function searchUniProtByGene(
  symbol: string,
  opts: UniProtOptions = {},
): Promise<AdapterResult<ProteinEntity>> {
  const gene = symbol.trim().toUpperCase();
  const taxon = opts.taxonId ?? 9606;
  const now = opts.now ?? (() => new Date());
  const query = `gene_exact:${gene} AND organism_id:${taxon} AND reviewed:true`;
  try {
    const { json, release } = await requestJson<{ results: UniProtJson[] }>(
      `${UNIPROT_BASE_URL}/search?query=${encodeURIComponent(query)}&format=json&size=1`,
      opts,
    );
    const hit = json.results?.[0];
    if (!hit) return { status: "error", data: null, evidence: null, error: `No reviewed UniProt entry for ${gene}` };
    const evidence: EvidenceReference = {
      source: "UniProtKB",
      recordId: hit.primaryAccession,
      retrievedAt: now().toISOString(),
      sourceRelease: release,
      evidenceType: "curated",
      url: uniprotEntryUrl(hit.primaryAccession),
    };
    return { status: "live", data: toEntity(hit, evidence), evidence };
  } catch (err) {
    return fallbackResult(FALLBACK_BY_GENE[gene], errorMessage(err), now());
  }
}
