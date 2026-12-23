// ============================================================
// ELVIN -> .b3d (BAZIS-Mebelshchik model file)
// ============================================================
// Writes the same Engine part list that goes to 3D and to the BAZIS
// script into a model file the technologist opens directly.
//
// Format (not documented by the vendor; read from real v2022 files, and a
// file written this way was opened in BAZIS by the technologist on
// 23.12.2026): "BZ85", then sections "01 00 00 FF, packed 0/1, data".
//   section 1 (plain): Header; section 2 (zlib): Document -> Model.
//   data = table of names + tree of nodes:
//   name index, number of children, value type, value, then the children.
//
// A board (Type 4002) is a contour in its own XY plane, thickness along
// its own +Z, placed by a shift and a quaternion. Axes: bazis-axes.js.
//
// NOT in the file: fastening (MountScheme works only inside BAZIS), the
// groove for HDF, rods and drawer boxes. b3dNotes() names what is absent.
//
// Runs in the browser and in Node 18+ (CompressionStream).
// ============================================================

import { toBazisPlacement } from "./bazis-axes.js";

const BOARD = 4002, BLOCK = 1005, FRAME = 1001;
const T = { group: 0, no: 1, yes: 2, byte: 3, int: 4, real: 5, text: 6, blob: 7, date: 9 };
const HALF = Math.SQRT1_2;
const TEXTURE = { horizontal: 1, vertical: 2 };
// Edge materials exactly as in the factory reference script.
const EDGE_WIDTH = 22; // roll width of KR08 and BUM02, as in the script
const EDGES = { KR08: ["Кромка 0.8", 0.8], BUM02: ["Бумага 0.2", 0.2] };
// A plain white 128 x 128 PNG: BAZIS files always carry a thumbnail.
const THUMBNAIL = "iVBORw0KGgoAAAANSUhEUgAAAIAAAACACAIAAABMXPacAAABKklEQVR4nO3RMQ0AAAjAMPybBhk9WBUs2Wyo0QHfNQBrANYArAFYA7AGYA3AGoA1AGsA1gCsAVgDsAZgDcAagDUAawDWAKwBWAOwBmANwBqANQBrANYArAFYA7AGYA3AGoA1AGsA1gCsAVgDsAZgDcAagDUAawDWAKwBWAOwBmANwBqANQBrANYArAFYA7AGYA3AGoA1AGsA1gCsAVgDsAZgDcAagDUAawDWAKwBWAOwBmANwBqANQBrANYArAFYA7AGYA3AGoA1AGsA1gCsAVgDsAZgDcAagDUAawDWAKwBWAOwBmANwBqANQBrANYArAFYA7AGYA3AGoA1AGsA1gCsAVgDsAZgDcAagDUAawDWAKwBWAOwBmANwBqANQBrANYArAFYA7AGYAeU6UsysMvN4wAAAABJRU5ErkJggg==";

// ---- bytes ----------------------------------------------------------------
const concat = list => {
  const out = new Uint8Array(list.reduce((n, b) => n + b.length, 0));
  let p = 0;
  for (const b of list) { out.set(b, p); p += b.length; }
  return out;
};
const num = (size, set) => { const b = new Uint8Array(size); set(new DataView(b.buffer)); return b; };
const i32 = v => num(4, d => d.setInt32(0, v, true));
const f64 = v => num(8, d => d.setFloat64(0, v, true));
const utf8 = s => new TextEncoder().encode(s);
const utf16 = s => num(s.length * 2, d => { for (let i = 0; i < s.length; i++) d.setUint16(i * 2, s.charCodeAt(i), true); });

// ---- nodes ----------------------------------------------------------------
const node = (key, type, value = null, kids = []) => ({ key, type, value, kids });
const group = (key, ...kids) => node(key, T.group, null, kids);
const real = (key, v) => node(key, T.real, v);
const text = (key, v) => node(key, T.text, String(v ?? "").replace(/[\r\n]+/g, " "));
const flag = (key, v) => node(key, v ? T.yes : T.no);
const small = (key, v) => node(key, v >= 0 && v < 256 ? T.byte : T.int, v);
const int = (key, v) => node(key, T.int, v);

function sectionBytes(root) {
  const names = new Map(), body = [];
  const write = n => {
    if (!names.has(n.key)) names.set(n.key, names.size);
    body.push(i32(names.get(n.key)), i32(n.kids.length), Uint8Array.of(n.type));
    if (n.type === T.byte) body.push(Uint8Array.of(n.value));
    else if (n.type === T.int) body.push(i32(n.value));
    else if (n.type === T.real || n.type === T.date) body.push(f64(n.value));
    else if (n.type === T.text) body.push(i32(n.value.length), utf16(n.value));
    else if (n.type === T.blob) body.push(i32(n.value.length), n.value);
    n.kids.forEach(write);
  };
  write(root);
  return concat([i32(names.size), ...[...names.keys()].flatMap(k => [i32(utf8(k).length), utf8(k)]), ...body]);
}

async function deflate(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// ---- boards ---------------------------------------------------------------
// For each orientation: turn, shift of the contour origin, direction of the
// contour's own Y, and the furniture face behind each contour side 0..3.
const PLACE = {
  front: { turn: [0, 0, 0, 1], shift: (m) => [m.x, m.y, m.z], up: 1, faces: ["bottom", "right", "top", "left"] },
  horizont: { turn: [-HALF, 0, 0, HALF], shift: (m) => [m.x, m.y, m.z], up: -1, faces: ["back", "right", "front", "left"] },
  vertical: { turn: [0, -HALF, 0, HALF], shift: (m, t) => [m.x + t, m.y, m.z], up: 1, faces: ["bottom", "front", "top", "back"] }
};

function board(part, depth, id) {
  const pl = toBazisPlacement(part, depth);
  if (!pl) return null;
  const spec = PLACE[pl.orientation], t = part.thickness_mm;
  const w = pl.panel[0], h = pl.panel[1] * spec.up;
  const pts = [[0, 0], [w, 0], [w, h], [0, h]];
  const contour = concat([i32(4), ...pts.map((a, i) => {
    const b = pts[(i + 1) % 4];
    return concat([Uint8Array.of(0x10), f64(a[0]), f64(a[1]), f64(b[0]), f64(b[1])]);
  })]);
  const butts = spec.faces.flatMap((face, i) => {
    const code = part.edges?.[face], edge = EDGES[code];
    return edge ? [group("Butt", text("Mat", edge[0]), real("Thick", edge[1]), real("Width", EDGE_WIDTH), small("Elem", i), text("Sign", code),
      real("Overhung", 0), real("Allowance", edge[1]), flag("Clip", true))] : [];
  });
  const [x, y, z] = spec.shift(pl.min, t);
  const texture = TEXTURE[pl.texture];
  return group("Obj",
    int("Type", BOARD), text("Name", part.name || part.id), small("ID", id),
    group("Trans", real("X", x), real("Y", y), real("Z", z), ...["Rx", "Ry", "Rz", "Rw"].map((k, i) => real(k, spec.turn[i]))),
    group("Params"), text("Mat", part.material), real("Thick", t),
    ...(texture ? [small("TexDir", texture)] : []),
    ...(texture === TEXTURE.horizontal ? [real("TexAngle", Math.fround(Math.PI / 2))] : []),
    node("Contour", T.blob, contour),
    ...(butts.length ? [group("Butts", ...butts)] : []));
}

/**
 * @param {Object} wardrobe  buildWardrobe / buildOrder result
 * @param {Date} [now]
 * @returns {Promise<Uint8Array>} contents of a .b3d file
 * Throws if a part cannot be placed: a model that silently misses a board
 * is worse than no model.
 */
export async function buildB3d(wardrobe, now = new Date()) {
  const parts = Array.isArray(wardrobe?.parts) ? wardrobe.parts : [];
  if (!parts.length) throw new Error("Немає деталей для файлу BAZIS.");
  const p = wardrobe.project || {};
  const name = String(p.projectName || "Elvin").trim() || "Elvin";
  let id = 105;
  const next = () => ++id;
  const frame = group("Obj", int("Type", FRAME), text("Name", "Габаритная рамка"), small("ID", 105), int("Color", 65280),
    real("Width", p.width), real("Height", p.height), real("Depth", p.depth), real("GridSize", 0), real("LDistance", 200));
  // One block per module; parts of the whole order (planky) get their own.
  const modules = Array.isArray(wardrobe.modules) ? wardrobe.modules : [];
  const blockName = n => n ? (modules[n - 1]?.name || "Модуль " + n) : modules.length ? "Планки" : name;
  const blocks = [...new Set(parts.map(q => q.module || 0))].sort((a, b) => (a || Infinity) - (b || Infinity)).map(n => {
    const blockId = next();
    const boards = parts.filter(q => (q.module || 0) === n).map(q => {
      const b = board(q, p.depth, next());
      if (!b) throw new Error("Деталь " + (q.name || q.id) + " не можна поставити у файл BAZIS: перевірте її розміри.");
      return b;
    });
    return group("Obj", int("Type", BLOCK), text("Name", blockName(n)), small("ID", blockId), group("Params"),
      real("JointLength", 0), group("Objs", ...boards));
  });

  const header = group("Header", small("Version", 14),
    node("Thumbnail", T.blob, Uint8Array.from(atob(THUMBNAIL), c => c.charCodeAt(0))),
    group("Article", text("Name", name), small("ID", 5), real("LDistance", 0), real("LDistance.Min", 0), real("LDistance.Max", 0),
      flag("Furniture", false), small("FileType", 1), group("ExtraInfo"), group("RotationList")));
  const doc = group("Document", small("VersionMajor", 11), small("VersionMinor", 14), group("Estimate"), group("FurnList"),
    group("Model", frame, ...blocks), group("ModelParams", text("Name", "Model")),
    text("AppVersion", "2022.12.21.36090"), node("DateTimeLastSaved", T.date, now.getTime() / 864e5 + 25569));
  const mark = packed => Uint8Array.of(1, 0, 0, 255, packed);
  return concat([utf8("BZ85"), mark(0), sectionBytes(header), mark(1), await deflate(sectionBytes(doc))]);
}

/** What the technologist still has to add after opening the file. */
export function b3dNotes(wardrobe) {
  const notes = [];
  if ((wardrobe?.machining || []).length) notes.push("кріплення (конфірмат + шкант)");
  if ((wardrobe?.parts || []).some(q => q.role === "back" && q.fits_into)) notes.push("паз під ХДФ");
  const kinds = new Set((wardrobe?.fittings || []).map(f => f.kind));
  if (kinds.has("rod")) notes.push("штанги");
  if (kinds.has("drawers") || (wardrobe?.parts || []).some(q => q.role === "facade" && q.kind === "drawer")) notes.push("ящики шухляд");
  return notes;
}
