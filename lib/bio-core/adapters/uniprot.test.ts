import { describe, expect, it, vi } from "vitest";
import { fetchUniProtEntry, searchUniProtByGene } from "./uniprot";

const NOW = () => new Date("2026-01-01T00:00:00Z");

const p53Json = {
  primaryAccession: "P04637",
  uniProtkbId: "P53_HUMAN",
  entryType: "UniProtKB reviewed (Swiss-Prot)",
  proteinDescription: { recommendedName: { fullName: { value: "Cellular tumor antigen p53" } } },
  genes: [{ geneName: { value: "TP53" } }],
  organism: { scientificName: "Homo sapiens", taxonId: 9606 },
  sequence: { value: "MEEPQSDPSV", length: 393 },
  comments: [{ commentType: "FUNCTION", texts: [{ value: "Tumor suppressor." }] }],
};

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
}

describe("UniProt adapter", () => {
  it("maps a live entry and records release provenance", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse(p53Json, 200, { "x-uniprot-release": "2026_04" }));
    const r = await fetchUniProtEntry("p04637", { fetch, now: NOW });
    expect(fetch.mock.calls[0][0]).toContain("/uniprotkb/P04637?format=json");
    expect(r.status).toBe("live");
    expect(r.data).toMatchObject({ accession: "P04637", geneSymbol: "TP53", length: 393, reviewed: true });
    expect(r.evidence).toMatchObject({ source: "UniProtKB", sourceRelease: "2026_04", evidenceType: "curated" });
  });

  it("retries on 429 then succeeds", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response("", { status: 429 }))
      .mockResolvedValueOnce(jsonResponse(p53Json));
    const r = await fetchUniProtEntry("P04637", { fetch, backoffMs: 1, now: NOW });
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(r.status).toBe("live");
  });

  it("falls back to the bundled snapshot when rate-limited", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response("", { status: 429 }));
    const r = await fetchUniProtEntry("P68871", { fetch, retries: 1, backoffMs: 1, now: NOW });
    expect(r.status).toBe("fallback");
    expect(r.data?.geneSymbol).toBe("HBB");
    expect(r.error).toMatch(/429/);
  });

  it("does not retry on 404 and reports error for unknown ids", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response("", { status: 404 }));
    const r = await fetchUniProtEntry("Q99999", { fetch, now: NOW });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(r.status).toBe("error");
  });

  it("gene search falls back on network failure", async () => {
    const fetch = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const r = await searchUniProtByGene("tp53", { fetch, retries: 0, now: NOW });
    expect(r.status).toBe("fallback");
    expect(r.data?.accession).toBe("P04637");
  });

  it("gene search builds a reviewed human query", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ results: [p53Json] }));
    const r = await searchUniProtByGene("TP53", { fetch, now: NOW });
    const url = decodeURIComponent(fetch.mock.calls[0][0]);
    expect(url).toContain("gene_exact:TP53 AND organism_id:9606 AND reviewed:true");
    expect(r.status).toBe("live");
  });
});
