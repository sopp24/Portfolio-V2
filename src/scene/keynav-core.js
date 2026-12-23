// Keyboard browsing of the 3D shop (phase 21, brief §19): the pure part, no three.js and no DOM, so node:test covers it.
//
//   orderHotspots(items, eye, forward) -> [{ group, items: [...] }]
//     items: [{ kind, id, x, z }] (world metres). Grouped by what they are, in a fixed order; inside a group, left to right as seen
//     from where the visitor stands (the signed angle from the view direction), so the arrow keys follow the reading order of the shop.
//   keynavStep(key, { shift }) -> "next" | "prev" | "nextGroup" | "prevGroup" | "first" | "last" | "activate" | "leave" | null
//   moveCursor(groups, cursor, step) -> { g, i }   (wraps around; a fresh cursor { g: -1 } starts at the first object)

// the shop's areas, in the order they are offered (the shopkeeper first: he can answer everything)
export const HOTSPOT_GROUPS = [
  { id: "keeper", kinds: ["shopkeeper"] },
  { id: "records", kinds: ["project"] },
  { id: "about", kinds: ["about", "music"] },
  { id: "apps", kinds: ["app"] },
  { id: "counter", kinds: ["cv", "contact", "turntable", "story", "secret"] },
  { id: "posters", kinds: ["poster"] }
];
const GROUP_OF = new Map(HOTSPOT_GROUPS.flatMap((g, i) => g.kinds.map((kind) => [kind, i])));

/** Whether a pick kind can be reached by the keyboard browser (the customers walk about: they are reached in the walking view). */
export const isBrowsable = (kind) => GROUP_OF.has(kind);

export function orderHotspots(items, eye = { x: 0, z: 0 }, forward = { x: 0, z: -1 }) {
  const fl = Math.hypot(forward.x, forward.z) || 1;
  const fx = forward.x / fl, fz = forward.z / fl;
  // signed angle around the vertical axis: negative = left of the view direction, positive = right (three.js: -z ahead, +x right)
  const angle = (item) => {
    const dx = item.x - eye.x, dz = item.z - eye.z;
    return Math.atan2(fx * dz - fz * dx + 0, fx * dx + fz * dz);   // (+ 0: right behind is +π, never -π from a -0)
  };
  const groups = HOTSPOT_GROUPS.map((g) => ({ group: g.id, items: [] }));
  for (const item of items) {
    const g = GROUP_OF.get(item.kind);
    if (g !== undefined) groups[g].items.push({ ...item, angle: angle(item) });
  }
  for (const g of groups) g.items.sort((a, b) => a.angle - b.angle || String(a.id).localeCompare(String(b.id)));
  return groups.filter((g) => g.items.length);
}

const KEYS = {
  ArrowRight: "next", ArrowLeft: "prev", ArrowDown: "nextGroup", ArrowUp: "prevGroup",
  Home: "first", End: "last", PageDown: "nextGroup", PageUp: "prevGroup",
  Enter: "activate", " ": "activate", Spacebar: "activate", Escape: "leave", Esc: "leave"
};
export function keynavStep(key) { return KEYS[key] || null; }

export function moveCursor(groups, cursor, step) {
  if (!groups.length) return { g: -1, i: -1 };
  const total = groups.length;
  let { g, i } = cursor && cursor.g >= 0 && cursor.g < total ? cursor : { g: -1, i: -1 };
  if (g < 0) return step === "last" ? { g: total - 1, i: groups[total - 1].items.length - 1 } : { g: 0, i: 0 };
  i = Math.min(Math.max(i, 0), groups[g].items.length - 1);
  switch (step) {
    case "next": if (i + 1 < groups[g].items.length) return { g, i: i + 1 }; return { g: (g + 1) % total, i: 0 };
    case "prev": if (i > 0) return { g, i: i - 1 }; { const pg = (g - 1 + total) % total; return { g: pg, i: groups[pg].items.length - 1 }; }
    case "nextGroup": return { g: (g + 1) % total, i: 0 };
    case "prevGroup": return { g: (g - 1 + total) % total, i: 0 };
    case "first": return { g: 0, i: 0 };
    case "last": return { g: total - 1, i: groups[total - 1].items.length - 1 };
    default: return { g, i };
  }
}
