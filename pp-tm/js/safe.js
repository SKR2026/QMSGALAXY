// Neutralises characters that would let stored text act as HTML / script
// when pages build markup from Firestore data. Apply to every .data() read.
export function clean(v) {
  if (typeof v === "string") {
    return v
      .replace(/</g, "\u2039").replace(/>/g, "\u203A")
      .replace(/"/g, "\u201D").replace(/'/g, "\u2019").replace(/`/g, "\u2018")
      .replace(/&(?=#|\w+;)/g, "\uFF06")
      .replace(/^\s*(javascript|vbscript|data):/i, "blocked:");
  }
  if (Array.isArray(v)) return v.map(clean);
  // Only plain objects: Firestore Timestamps etc. are left untouched
  if (v && Object.getPrototypeOf(v) === Object.prototype) {
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clean(x)]));
  }
  return v;
}
