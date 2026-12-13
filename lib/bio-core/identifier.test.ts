import { describe, expect, it } from "vitest";
import { classifyResidues, identify, parseFasta } from "./identifier";

describe("identify: database accessions", () => {
  it.each(["P04637", "P68871", "Q9NZK5", "A0A023GPI8", "p04637"])("UniProt %s", (id) => {
    const m = identify(id);
    expect(m.kind).toBe("uniprot");
    expect(m.normalized).toBe(id.toUpperCase());
  });

  it("UniProt isoform suffix", () => {
    const m = identify("P04637-2");
    expect(m.kind).toBe("uniprot");
    expect(m.version).toBe("2");
  });

  it.each(["1TUP", "2HHB", "4hhb", "pdb_00001tup"])("PDB %s", (id) => {
    expect(identify(id).kind).toBe("pdb");
  });

  it("RefSeq transcript / protein / genomic", () => {
    expect(identify("NM_000546").molecule).toBe("transcript");
    expect(identify("NM_000546.6")).toMatchObject({ kind: "refseq", version: "6" });
    expect(identify("NP_000537.3").molecule).toBe("protein");
    expect(identify("NC_000017.11").molecule).toBe("genomic");
  });

  it("Ensembl gene / transcript / protein", () => {
    expect(identify("ENSG00000141510")).toMatchObject({ kind: "ensembl", molecule: "gene" });
    expect(identify("ENST00000269305.9")).toMatchObject({ kind: "ensembl", molecule: "transcript", version: "9" });
    expect(identify("ENSP00000269305").molecule).toBe("protein");
    expect(identify("ENSMUSG00000059552")).toMatchObject({ kind: "ensembl", molecule: "gene" });
  });
});

describe("identify: variants", () => {
  it("dbSNP rsID", () => {
    expect(identify("rs334")).toMatchObject({ kind: "dbsnp", rsId: "rs334" });
    expect(identify("RS334").normalized).toBe("rs334");
  });

  it.each([
    ["HBB E6V", "HBB", "E", 6, "V"],
    ["TP53 R175H", "TP53", "R", 175, "H"],
    ["TP53 p.R175H", "TP53", "R", 175, "H"],
    ["HBB:p.Glu6Val", "HBB", "E", 6, "V"],
    ["brca1 C61G", "BRCA1", "C", 61, "G"],
    ["TP53 R213*", "TP53", "R", 213, "*"],
  ])("protein variant %s", (input, gene, ref, position, alt) => {
    const m = identify(input);
    expect(m.kind).toBe("protein-variant");
    expect(m.geneSymbol).toBe(gene);
    expect(m.proteinChange).toEqual({ ref, position, alt });
  });

  it("protein variant with trailing rsID", () => {
    const m = identify("HBB E6V (rs334)");
    expect(m).toMatchObject({ kind: "protein-variant", geneSymbol: "HBB", rsId: "rs334" });
  });
});

describe("identify: sequences", () => {
  it("raw DNA", () => {
    const m = identify("ATGGTGCATCTGACTCCTGAGGAGAAG");
    expect(m.kind).toBe("dna");
    expect(m.sequence).toBe("ATGGTGCATCTGACTCCTGAGGAGAAG");
  });

  it("DNA with whitespace, line breaks and position numbers", () => {
    const m = identify("1 atggtgcatc tgactcctga\n21 ggagaagtct");
    expect(m.kind).toBe("dna");
    expect(m.sequence).toBe("ATGGTGCATCTGACTCCTGAGGAGAAGTCT");
  });

  it("RNA (U, no T)", () => {
    expect(identify("AUGGUGCAUCUGACUCCUGAG").kind).toBe("rna");
  });

  it("DNA with IUPAC ambiguity codes", () => {
    expect(identify("ATGNNNRYACGTACGTAC").kind).toBe("dna");
  });

  it("protein sequence", () => {
    const m = identify("MVHLTPEEKSAVTALWGKVNVDEVGGEALGRLLVVYPWTQRFFESFGDLS");
    expect(m.kind).toBe("protein-sequence");
  });

  it("FASTA (multi-record)", () => {
    const fasta = ">seq1 HBB fragment\nATGGTGCATCTG\nACTCCTGAGGAG\n>seq2\nMVHLTPEEK\n";
    const m = identify(fasta);
    expect(m.kind).toBe("fasta");
    expect(m.alphabet).toBe("dna");
    expect(m.sequence).toBe("ATGGTGCATCTGACTCCTGAGGAG");
    expect(m.fastaRecords).toHaveLength(2);
    expect(m.fastaRecords?.[1]).toMatchObject({ header: "seq2", alphabet: "protein" });
  });

  it("rejects non-IUPAC characters in FASTA", () => {
    expect(parseFasta(">x\nACGT@@")).toEqual([]);
    expect(identify(">x\nACGT@@").kind).toBe("unknown");
  });

  it("short nucleotide strings are not sequences", () => {
    expect(identify("ACGT").kind).toBe("gene-symbol");
  });

  it("classifyResidues", () => {
    expect(classifyResidues("ACGTACGT")).toBe("dna");
    expect(classifyResidues("ACGUACGU")).toBe("rna");
    expect(classifyResidues("MKVLAAGIW")).toBe("protein");
    expect(classifyResidues("ACGT#")).toBeNull();
  });
});

describe("identify: gene symbols and edge cases", () => {
  it.each(["TP53", "HBB", "BRCA1", "HLA-A", "C9orf72"])("gene symbol %s", (sym) => {
    const m = identify(sym);
    expect(m.kind).toBe("gene-symbol");
    expect(m.geneSymbol).toBe(sym.toUpperCase());
  });

  it("uppercase symbols are more confident than lowercase", () => {
    expect(identify("TP53").confidence).toBeGreaterThan(identify("tp53").confidence);
  });

  it("empty / garbage input", () => {
    expect(identify("").kind).toBe("unknown");
    expect(identify("   ").kind).toBe("unknown");
    expect(identify("what is this?!").kind).toBe("unknown");
  });

  it("trims surrounding whitespace", () => {
    expect(identify("  P04637\n").kind).toBe("uniprot");
  });
});
