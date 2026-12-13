# BioNexus Faz 1 — Codex Görev Spesifikasyonu

Repo: `WulfaW/bionexus`, branch `claude/project-thread-k70c5n`.
Bu branch'te ZATEN HAZIR olanlar (dokunma, sadece kullan):
- Next.js 16.5 App Router + TS + Tailwind v4 iskeleti (`next.config.ts` cacheComponents: true → `useSearchParams` kullanan client bileşenleri `<Suspense>` içine sar)
- Paketler: lucide-react, cmdk, zustand, @tanstack/react-query, nuqs, dexie, vitest
- `lib/bio-core/types.ts`, `identifier.ts` (`identify()`), `sequence.ts` (gcContent, reverseComplement, transcribe, translate, sequenceStats), `adapters/uniprot.ts` + testler (64/64 geçiyor, `npm test`)
- Next.js API'leri değişti: kod yazmadan önce `node_modules/next/dist/docs/` oku.

Kurallar: Backend/DB/auth YOK. Client-first, state URL'de (`nuqs`). `lib/bio-core` React import etmez. Gereksiz soyutlama yok.

## 1. Tema — `app/globals.css`
- `abyss-theme.css` (repo kökünde) içeriğini birebir `app/globals.css`'e taşı: `@import "tailwindcss"`, `@theme` (tüm renk/radius/shadow tokenları), `@theme inline` (shadcn eşlemeleri), `@layer base`.
- Fontlar: `next/font/google` ile `Geist` (`--font-geist`) ve `JetBrains_Mono` (`--font-jetbrains`); `@theme inline` içinde `--font-sans: var(--font-geist), ui-sans-serif, system-ui, sans-serif; --font-mono: var(--font-jetbrains), ui-monospace, monospace;`
- Kart stili: `bg-surface` (#122530), `border border-border` + hover'da modülün semantik rengiyle ince kenarlık (`hover:border-dna` vb.), `rounded-panel`, `shadow-panel`. Cırtlak dolgu YOK; renk sadece ikon, rozet, kenarlık vurgusunda.

## 2. App shell — `app/layout.tsx` + `components/shell/*`
- Sol dar ray (w-14, `bg-sidebar`): Home (`/`), Sequence Lab, Lab Calculators, (diğer modüller ikonla). Aktif link `bg-surface-selected text-primary`.
- Orta: ana sahne.
- Alt: açılır/kapanır ince **Provenance Log** şeridi (zustand store `lib/stores/provenance.ts`; `ProvenanceEntry` tipini `lib/bio-core/types.ts`'ten kullan). Kapalıyken 28px bar + son giriş özeti; açıkken 200px liste (zaman, action, summary, status rozeti).
- Providers: `QueryClientProvider`, `NuqsAdapter` (`nuqs/adapters/next/app`).

## 3. ⌘K Omni-Search — `components/omni-search/*`
- Global `Cmd+K`/`Ctrl+K` ile `cmdk` `Command.Dialog`; `shouldFilter={false}`.
- Her tuşta `identify(input)`; üstte algılanan tip rozeti (`IDENTIFIER_LABELS`) + güven.
- Tipe göre aksiyonlar:
  - uniprot → "UniProt kaydını aç" (dış link uniprot.org), "3D Structure Studio'da aç" (önizleme sayfası)
  - gene-symbol → "UniProt'ta ara", "Model organizma ortologları" (önizleme)
  - pdb → "RCSB'de aç" (https://www.rcsb.org/structure/ID)
  - refseq → NCBI linki; ensembl → ensembl.org linki
  - dbsnp / protein-variant → dbSNP linki (rs varsa), "Varyantı incele" (önizleme)
  - dna/rna/fasta/protein-sequence → "Sekansı analiz et" (`/sequence-lab?seq=…`), "Ters kompleman al" (`&op=revcomp`), "Proteine çevir" (`&op=translate`)
  - Her zaman: modül navigasyonu.
- Her aksiyon provenance'a `identify`/`navigate` girişi yazar.

## 4. Ana sayfa `/` — Bento Launchpad
- Üstte büyük arama çubuğu (buton görünümlü, tıklayınca ⌘K açar): placeholder `Gen adı, UniProt ID, PDB kodu veya FASTA dizisi yapıştır...` + sağda `⌘K` kbd.
- Altında chipler: `HBB E6V`, `TP53`, `Drosophila white gene`, `Örnek FASTA` → paleti ilgili metinle önceden doldurup açar. "Drosophila white gene" → `w` sembolü + organizma notu; Örnek FASTA → HBB CDS başı (`>HBB_CDS_fragment\nATGGTGCATCTGACTCCTGAGGAGAAGTCTGCCGTTACTGCCCTGTGGGGCAAGGTGAACGTGGATGAAGTTGGTGGTGAGGCCCTGGGCAGGTTGGTATCAAGGTTACAAGACAGGTTTAAGGAGACCAATAGAAACTGGGCATGTGGAGACAGAGAAGACTCTTGGGTTTCTGATAGGCACTGACTCTCTCTGCCTATTGGTCTATTTTCCCACCCTTAG`).
- 8 kart, `lib/modules.ts` içinde tek veri kaynağı (id, başlık TR, kısa açıklama, ikon, semantik renk, rozetler, durum `ready|preview`, plannedApis[]):
  | id | Başlık | Renk | Rozetler | Durum |
  |---|---|---|---|---|
  | sequence-lab | Sequence Lab | dna | Local TS, Biopython | ready |
  | structure-studio | 3D Structure Studio | protein | UniProt, PDBe, AlphaFold | preview |
  | model-organisms | Model Organizmalar (Drosophila, Fare, Maya) | pathway | Alliance, FlyBase, MGI, SGD | preview |
  | primer-cloning | Primer & Klonlama | rna | Local TS | preview |
  | lab-calculators | Lab Hesaplayıcıları | warning | Local TS | ready |
  | id-converter | Gen Listesi & ID Dönüştürücü | info | UniProt, Ensembl, HGNC | preview |
  | literature | Literatür & Methods Üretici | literature | PubMed, Europe PMC | preview |
  | sanger | Sanger (.ab1) Görüntüleyici | variant | Local TS | preview |
- Bento grid: `grid-cols-1 md:grid-cols-2 xl:grid-cols-4`; Sequence Lab ve Structure Studio `xl:col-span-2`. Kart: ikon (renkli), başlık, 1-2 satır açıklama, rozetler (`text-[11px] font-mono` küçük pill), sağ üstte `Hazır`/`Yakında` durumu.
- Route: `ready` → `/sequence-lab`, `/lab-calculators`; `preview` → `/modules/[id]`.

## 5. Sequence Lab — `/sequence-lab`
- Textarea (FASTA veya ham dizi), URL state `?seq=` ve `?op=`.
- `identify` + `parseFasta` ile çoklu kayıt: kayıt seçici.
- Çıktılar: alfabe, uzunluk, GC%, baz kompozisyonu bar'ı (`--color-base-a/c/g/t/u/n`), ters kompleman, RNA (transcribe), frame 1 translasyon, **ORF bulucu**: `lib/bio-core/orf.ts` — `findOrfs(seq, {minAaLength=30, bothStrands=true})` → 6 çerçeve, ATG→stop, `{strand, frame, start, end (1-based, nt), lengthAa, protein}`; tablo halinde, en uzun önce. `orf.test.ts` ile Vitest testi (bilinen dizi üzerinde start/end/strand doğrula, ters zincir dahil).
- Kopyala butonları her çıktıda.
- **"View as Python (Biopython)"**: modal/panel; mevcut dizi ve seçili işlemlerle üretilen çalıştırılabilir kod (`from Bio.Seq import Seq`, `from Bio.SeqUtils import gc_fraction`; `seq.reverse_complement()`, `seq.transcribe()`, `seq.translate()`, `gc_fraction(seq)*100`). Uzun dizileri satır bölerek string'e göm. "Kopyala" butonu. Üretici `lib/codegen/biopython.ts` (saf fonksiyon) + snapshot olmayan basit test.
- Her analiz provenance'a `analyze` girişi yazar.

## 6. Lab Hesaplayıcıları — `/lab-calculators`
- `lib/bio-core/calc.ts` (saf) + `calc.test.ts`:
  - `c1v1({c1,v1,c2,v2})`: tam olarak biri boş → onu hesapla; birim dönüşümleri (M/mM/µM/nM, L/mL/µL). Hatalı girişte açıklayıcı hata.
  - `pcrMasterMix({reactions, reactionVolumeUl, overagePercent=10, components})`: bileşen başına toplam hacim; varsayılan şablon: 10× buffer 1×, dNTP 10 mM→200 µM, primer F/R 10 µM→0.5 µM, polimeraz 0.25 µL/rxn, template ayrı, su = kalan. Negatif su → hata.
- UI: iki sekme (C1V1, PCR Mix); anlık hesap, sonuç kartı, PCR'da tablo + "Kopyala (TSV)".
- (ΔΔCt kartta planlı olarak belirtilsin, bu fazda yok.)

## 7. Önizleme sayfası — `/modules/[id]`
- `lib/modules.ts`'ten okur; bilinmeyen id → `notFound()`.
- Başlık, açıklama, "Yakında" rozeti, planlanan özellikler listesi, "Planlanan API'ler / Veritabanları" listesi (ör. structure-studio: UniProt REST, PDBe API, AlphaFold DB API, Mol*; model-organisms: Alliance API, FlyBase, MGI, SGD; literature: NCBI E-utilities, Europe PMC REST; id-converter: UniProt ID mapping, Ensembl REST, HGNC; primer: Primer3 mantığı lokal TS; sanger: ab1 parser lokal TS), sahte UI iskelet önizlemesi (gri skeleton bloklar), "Ana sayfaya dön".

## 8. Kabul kriterleri
- `npm test` → tümü yeşil (mevcut 64 + orf + calc + codegen).
- `npx tsc --noEmit` hatasız, `npm run lint` hatasız, `npm run build` başarılı.
- 404 yok: 8 kartın hepsi bir sayfa açar.
- Commit mesajları anlamlı; branch'e push.
