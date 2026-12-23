// Run: node --test tests/
// .b3d export: the file is read back by an independent reader and every board
// must stand exactly where the Engine put it.
import test from "node:test";
import assert from "node:assert/strict";
import zlib from "node:zlib";
import { buildB3d, b3dNotes } from "../engine/b3d-export.js";
import { buildWardrobe } from "../engine/wardrobe-engine.js";
import { buildOrder } from "../engine/order-builder.js";

function read(buf) {
  assert.equal(buf.subarray(0, 4).toString("latin1"), "BZ85");
  const section = (b, p) => {
    const u32 = () => { const v = b.readUInt32LE(p); p += 4; return v; };
    const bytes = n => { assert.ok(p + n <= b.length, "cut file"); const s = b.subarray(p, p + n); p += n; return s; };
    const names = Array.from({ length: u32() }, () => bytes(u32()).toString("utf8"));
    const node = () => {
      const key = names[u32()], count = u32(), type = b[p++];
      const v = type === 1 ? false : type === 2 ? true : type === 3 ? b[p++] : type === 4 ? b.readInt32LE((p += 4) - 4)
        : type === 5 || type === 9 ? b.readDoubleLE((p += 8) - 8) : type === 6 ? bytes(u32() * 2).toString("utf16le") : type === 7 ? bytes(u32()) : null;
      const kids = Array.from({ length: count }, node);
      return { key, v, kids, get: k => kids.find(c => c.key === k) };
    };
    return { root: node(), end: p };
  };
  assert.deepEqual([...buf.subarray(4, 9)], [1, 0, 0, 255, 0]);
  const head = section(buf, 9);
  assert.deepEqual([...buf.subarray(head.end, head.end + 5)], [1, 0, 0, 255, 1]);
  const data = zlib.inflateSync(buf.subarray(head.end + 5)), doc = section(data, 0);
  assert.equal(doc.end, data.length);
  return { head: head.root, model: doc.root.get("Model") };
}

// Turn a point by the quaternion of the board and shift it.
function placed(n, [x, y, z]) {
  const t = k => n.get("Trans").get(k).v, [a, b, c, w] = ["Rx", "Ry", "Rz", "Rw"].map(t);
  const cross = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const q = [a, b, c], c1 = cross(q, [x, y, z]).map((v, i) => v + w * [x, y, z][i]), c2 = cross(q, c1);
  return [x, y, z].map((v, i) => v + 2 * c2[i] + t("XYZ"[i]));
}
function sides(n) {
  const c = n.get("Contour").v;
  return Array.from({ length: c.readUInt32LE(0) }, (_, i) => [0, 1].map(e => [0, 1].map(k => c.readDoubleLE(4 + i * 33 + 1 + e * 16 + k * 8))));
}
const range = (pts, i) => [Math.min(...pts.map(p => p[i])), Math.max(...pts.map(p => p[i]))];

function check(wardrobe, buf) {
  const { model } = read(Buffer.from(buf));
  const blocks = model.kids.filter(o => o.get("Type").v === 1005), boards = blocks.flatMap(b => b.get("Objs").kids);
  assert.equal(boards.length, wardrobe.parts.length);
  const D = wardrobe.project.depth, ids = new Set(), left = [...boards];
  const same = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 0.01);
  for (const p of wardrobe.parts) {
    // Elvin X, Y (0 = front), Z -> BAZIS x, z (D = front), y.
    const want = [p.x_mm, p.x_mm + p.size_x_mm, p.z_mm, p.z_mm + p.size_z_mm, D - p.y_mm - p.size_y_mm, D - p.y_mm];
    const i = left.findIndex(n => {
      const th = n.get("Thick").v, pts = sides(n).flat().flatMap(([x, y]) => [placed(n, [x, y, 0]), placed(n, [x, y, th])]);
      return n.get("Name").v === p.name && same([0, 1, 2].flatMap(k => range(pts, k)), want);
    });
    assert.ok(i >= 0, p.id + " is not where the Engine put it");
    const [n] = left.splice(i, 1);
    assert.equal(n.get("Mat").v, p.material);
    // Every edge sits on the face the Engine named.
    const got = {};
    for (const b of n.get("Butts")?.kids || []) {
      const mid = placed(n, [...[0, 1].map(k => (sides(n)[b.get("Elem").v][0][k] + sides(n)[b.get("Elem").v][1][k]) / 2), n.get("Thick").v / 2]);
      const face = [["left", 0, 0], ["right", 0, 1], ["bottom", 1, 2], ["top", 1, 3], ["back", 2, 4], ["front", 2, 5]].find(([, k, w]) => Math.abs(mid[k] - want[w]) < 0.01);
      got[face[0]] = b.get("Sign").v;
      // The same fields in the same order as BAZIS itself writes an edge.
      assert.deepEqual(b.kids.map(k => k.key), ["Mat", "Thick", "Width", "Elem", "Sign", "Overhung", "Allowance", "Clip"]);
      assert.equal(b.get("Width").v, 22);
    }
    assert.deepEqual(got, Object.fromEntries(Object.entries(p.edges || {}).filter(([, v]) => v)), p.id);
  }
  for (const n of [...blocks, ...boards]) { assert.ok(!ids.has(n.get("ID").v)); ids.add(n.get("ID").v); }
  return { blocks, boards };
}

const cells = (...s) => s.map(size_mm => ({ size_mm }));
const door = { width_mm: null, rows: [{ height_mm: null, kind: "door" }] };
const single = (extra = {}, construction = {}) => buildWardrobe({ projectName: "Шафа «Тест»", width: 1000, height: 2000, depth: 600,
  material: "ДСП Дуб", materialThickness: 18, backPanel: "ХДФ", ...extra,
  construction: { top_type: "inset", bottom_type: "inset", support_type: "plinth", side_panels: "full_height", plinth_height_mm: 100,
    back_panel_type: "overlay", facade_type: "overlay", facades_layout: { columns: [door, door] },
    interior: { size_reference: "clear", split: "vertical", cells: [{ size_mm: 473, split: "horizontal", cells: cells(900, 946) }, { size_mm: 473 }] }, ...construction } });

test("b3d: boards, edges and materials of one wardrobe", async () => {
  const w = single({ facadeMaterial: "МДФ Білий", facadeThickness: 19 });
  assert.equal(w.status, "READY", JSON.stringify(w.missing));
  const buf = await buildB3d(w), { boards, blocks } = check(w, buf);
  assert.equal(blocks.length, 1);
  assert.equal(read(Buffer.from(buf)).head.get("Article").get("Name").v, "Шафа «Тест»");
  const dir = name => boards.find(b => b.get("Name").v === name).get("TexDir")?.v;
  assert.deepEqual([dir("ST_L"), dir("POLKA"), dir("FASAD"), dir("TYL")], [2, 1, 2, undefined]);
});

test("b3d: groove back and planky", async () => {
  const w = single({}, { back_panel_type: "groove", fillers: { left_mm: 20, right_mm: 20, top_mm: 20 } });
  check(w, await buildB3d(w));
  assert.ok(b3dNotes(w).includes("паз під ХДФ"));
});

test("b3d: modules of different depth become separate blocks", async () => {
  const mod = (name, width_mm, depth_mm) => ({ name, width_mm, depth_mm, facades_layout: { columns: [door] } });
  const w = buildOrder({ project: { name: "Три", width_mm: 1500, height_mm: 2400, depth_mm: 600, material: "ДСП", material_thickness_mm: 18, back_panel: "ХДФ",
    construction: { top_type: "inset", bottom_type: "inset", support_type: "plinth", plinth_height_mm: 100, side_panels: "full_height",
      back_panel_type: "overlay", facade_type: "overlay", fillers: { left_mm: 20, right_mm: null, top_mm: null } },
    modules: [mod("ліва", 500, 600), mod(null, 500, 450), mod("права", 500, 600)] } });
  const { blocks } = check(w, await buildB3d(w));
  assert.deepEqual(blocks.map(b => b.get("Name").v), ["ліва", "Модуль 2", "права", "Планки"]);
});

test("b3d: more than 256 objects keep whole ids", async () => {
  const col = { size_mm: 41, split: "horizontal", cells: cells(...Array(20).fill(75.2)) };
  const w = single({ width: 18 * 11 + 41 * 10, height: 2000 }, { facade_type: "none", interior: { size_reference: "clear", split: "vertical",
    cells: Array.from({ length: 10 }, () => ({ ...col, cells: cells(...Array(20).fill((1864 - 19 * 18) / 20)) })) } });
  assert.ok(w.parts.length > 200, JSON.stringify(w.missing));
  check(w, await buildB3d(w));
});

test("b3d: no parts or an unplaceable part is an error, not a silent gap", async () => {
  await assert.rejects(buildB3d({ parts: [] }), /Немає деталей/);
  const w = single();
  w.parts[3] = { ...w.parts[3], thickness_mm: 7 };
  await assert.rejects(buildB3d(w), /не можна поставити/);
});
