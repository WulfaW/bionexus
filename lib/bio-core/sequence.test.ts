import { describe, expect, it } from "vitest";
import {
  baseComposition,
  complement,
  gcContent,
  reverseComplement,
  reverseTranscribe,
  sequenceLength,
  sequenceStats,
  STANDARD_CODE,
  transcribe,
  translate,
} from "./sequence";

// First 27 nt of human HBB coding sequence (NM_000518): M V H L T P E E K
const HBB_START = "ATGGTGCATCTGACTCCTGAGGAGAAG";

describe("length & composition", () => {
  it("ignores whitespace, digits and gaps", () => {
    expect(sequenceLength("AC GT\n1 AC-GT")).toBe(8);
  });

  it("base composition", () => {
    expect(baseComposition("AACGTN")).toEqual({ A: 2, C: 1, G: 1, T: 1, U: 0, N: 1, other: 0 });
  });
});

describe("gcContent", () => {
  it("basic", () => {
    expect(gcContent("GGCC")).toBe(100);
    expect(gcContent("ATAT")).toBe(0);
    expect(gcContent("ACGT")).toBe(50);
  });

  it("is case-insensitive and ignores N", () => {
    expect(gcContent("gcNNat")).toBe(50);
  });

  it("works on RNA", () => {
    expect(gcContent("GCAU")).toBe(50);
  });

  it("empty is 0", () => {
    expect(gcContent("")).toBe(0);
    expect(gcContent("NNNN")).toBe(0);
  });
});

describe("complement / reverse complement", () => {
  it("DNA", () => {
    expect(complement("ATGC")).toBe("TACG");
    expect(reverseComplement("ATGC")).toBe("GCAT");
    expect(reverseComplement("AAACCCGGT")).toBe("ACCGGGTTT");
  });

  it("is an involution", () => {
    expect(reverseComplement(reverseComplement(HBB_START))).toBe(HBB_START);
  });

  it("handles IUPAC ambiguity codes", () => {
    expect(reverseComplement("RYKMBVDHN")).toBe("NDHBVKMRY");
  });

  it("RNA stays RNA", () => {
    expect(reverseComplement("AUGC")).toBe("GCAU");
  });

  it("throws on non-nucleotide characters", () => {
    expect(() => reverseComplement("ATGQ")).toThrow(/Invalid nucleotide/);
  });
});

describe("transcription", () => {
  it("DNA -> RNA -> DNA", () => {
    expect(transcribe("ATGT")).toBe("AUGU");
    expect(reverseTranscribe("AUGU")).toBe("ATGT");
  });
});

describe("translate (standard code, frame 1)", () => {
  it("table has 64 codons and 3 stops", () => {
    expect(Object.keys(STANDARD_CODE)).toHaveLength(64);
    expect(Object.values(STANDARD_CODE).filter((a) => a === "*")).toHaveLength(3);
    expect(STANDARD_CODE.ATG).toBe("M");
    expect(STANDARD_CODE.TGG).toBe("W");
  });

  it("HBB start", () => {
    expect(translate(HBB_START)).toBe("MVHLTPEEK");
  });

  it("sickle-cell codon change GAG -> GTG gives E6V", () => {
    const sickle = HBB_START.replace("CCTGAGGAG", "CCTGTGGAG");
    expect(translate(sickle)).toBe("MVHLTPVEK");
  });

  it("translates RNA too", () => {
    expect(translate(transcribe(HBB_START))).toBe("MVHLTPEEK");
  });

  it("stops: kept as * by default, cut with toStop", () => {
    expect(translate("ATGTAAGGG")).toBe("M*G");
    expect(translate("ATGTAAGGG", { toStop: true })).toBe("M");
  });

  it("ignores trailing partial codon and marks ambiguous codons as X", () => {
    expect(translate("ATGNNNGG")).toBe("MX");
  });

  it("supports other frames", () => {
    expect(translate("AATGGCC", { frame: 1 })).toBe("MA");
  });
});

describe("sequenceStats", () => {
  it("DNA", () => {
    const s = sequenceStats("ACGTACGTAC");
    expect(s.alphabet).toBe("dna");
    expect(s.length).toBe(10);
    expect(s.gcPercent).toBe(50);
  });

  it("protein has no GC", () => {
    const s = sequenceStats("MVHLTPEEKSAVTALWGK");
    expect(s.alphabet).toBe("protein");
    expect(s.gcPercent).toBeNull();
  });
});
