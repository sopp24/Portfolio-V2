// Phase 23: reads the character map of a WOFF2 font (no dependency: Node's brotli + the table directory + cmap formats 4 / 12), for
// tests/fonts.test.mjs. The cmap table is never transformed in WOFF2 (only glyf / loca / hmtx can be).
import { brotliDecompressSync } from "node:zlib";

const KNOWN_TAGS = ["cmap", "head", "hhea", "hmtx", "maxp", "name", "OS/2", "post", "cvt ", "fpgm", "glyf", "loca", "prep", "CFF ", "VORG", "EBDT",
  "EBLC", "gasp", "hdmx", "kern", "LTSH", "PCLT", "VDMX", "vhea", "vmtx", "BASE", "GDEF", "GPOS", "GSUB", "EBSC", "JSTF", "MATH", "CBDT", "CBLC",
  "COLR", "CPAL", "SVG ", "sbix", "acnt", "avar", "bdat", "bloc", "bsln", "cvar", "fdsc", "feat", "fmtx", "fvar", "gvar", "hsty", "just", "lcar",
  "mort", "morx", "opbd", "prop", "trak", "Zapf", "Silf", "Glat", "Gloc", "Feat", "Sill"];

export function woff2Cmap(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (dv.getUint32(0) !== 0x774f4632) throw new Error("not a WOFF2 file");
  const numTables = dv.getUint16(12), compressed = dv.getUint32(20);
  let o = 48;
  const base128 = () => { let v = 0; for (let i = 0; i < 5; i++) { const b = dv.getUint8(o++); v = v * 128 + (b & 0x7f); if (!(b & 0x80)) return v; } throw new Error("bad UIntBase128"); };
  const tables = [];
  for (let i = 0; i < numTables; i++) {
    const flags = dv.getUint8(o++);
    let tag = KNOWN_TAGS[flags & 0x3f];
    if ((flags & 0x3f) === 63) { tag = String.fromCharCode(dv.getUint8(o), dv.getUint8(o + 1), dv.getUint8(o + 2), dv.getUint8(o + 3)); o += 4; }
    const version = (flags >> 6) & 3;
    const orig = base128();
    const transformed = tag === "glyf" || tag === "loca" ? version === 0 : version !== 0;
    const length = transformed ? base128() : orig;
    tables.push({ tag, length });
  }
  const data = brotliDecompressSync(buf.subarray(o, o + compressed));
  let at = 0, cmap = null;
  for (const t of tables) { if (t.tag === "cmap") cmap = data.subarray(at, at + t.length); at += t.length; }
  if (!cmap) throw new Error("no cmap");
  const c = new DataView(cmap.buffer, cmap.byteOffset, cmap.byteLength);
  const out = new Set();
  const n = c.getUint16(2);
  for (let i = 0; i < n; i++) {
    const off = c.getUint32(4 + i * 8 + 4);
    const format = c.getUint16(off);
    if (format === 4) {
      const segX2 = c.getUint16(off + 6), ends = off + 14, starts = ends + segX2 + 2, deltas = starts + segX2, ranges = deltas + segX2;
      for (let s = 0; s < segX2 / 2; s++) {
        const end = c.getUint16(ends + s * 2), start = c.getUint16(starts + s * 2), delta = c.getInt16(deltas + s * 2), ro = c.getUint16(ranges + s * 2);
        for (let cp = start; cp <= end && cp !== 0xffff; cp++) {
          let g;
          if (ro === 0) g = (cp + delta) & 0xffff;
          else { g = c.getUint16(ranges + s * 2 + ro + (cp - start) * 2); if (g) g = (g + delta) & 0xffff; }
          if (g) out.add(cp);
        }
      }
    } else if (format === 12) {
      const groups = c.getUint32(off + 12);
      for (let g = 0; g < groups; g++) {
        const s = c.getUint32(off + 16 + g * 12), e = c.getUint32(off + 20 + g * 12), gid = c.getUint32(off + 24 + g * 12);
        for (let cp = s; cp <= e; cp++) if (gid + (cp - s)) out.add(cp);
      }
    }
  }
  return out;
}
