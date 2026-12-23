// Run: node --test tests/
// Several materials in one order, clothes rods and drawers of an opening.
import test from "node:test";
import assert from "node:assert/strict";
import { buildWardrobe } from "../engine/wardrobe-engine.js";
import { buildOrder } from "../engine/order-builder.js";
import { RESPONSE_SCHEMA, CLAUDE_SCHEMA } from "../ai/analysis-schema.js";

const opening = (height_mm, extra = {}) => ({ height_mm, content: "empty", rod_from_top_mm: null, drawers_count: null, subsections: [], ...extra });
// 1000 x 2000 x 600, plinth 100: clear 964 x 1864.
const analysis = (project = {}, construction = {}) => ({ project: {
  name: "ТЕСТ", furniture_type: "шафа", width_mm: 1000, height_mm: 2000, depth_mm: 600, sections_description: "",
  material: "ДСП Дуб", back_panel: "ХДФ", facade_material: null, facade_thickness_mm: null, back_material: null, material_thickness_mm: 18,
  modules: [], ...project,
  construction: { top_type: "inset", bottom_type: "inset", support_type: "plinth", plinth_height_mm: 100, plinth_setback_mm: null, plinth_type: "dsp",
    back_panel_type: "overlay", facade_type: "overlay", side_panels: "full_height", depth_includes_facade: null, fillers: null,
    interior: { size_reference: "clear", shelf_front_setback_mm: null, sections: [{ width_mm: 964, openings: [opening(1000), opening(846)] }] },
    facades_layout: { columns: [0, 1].map(() => ({ width_mm: null, rows: [{ height_mm: null, kind: "door" }] })) }, ...construction }
} });
const withOpenings = openings => ({ interior: { size_reference: "clear", shelf_front_setback_mm: null, sections: [{ width_mm: 964, openings }] } });
const materials = (r, role) => [...new Set(r.parts.filter(p => p.role === role).map(p => p.material + "|" + p.thickness_mm))];

test("carcass, facades and back keep their own materials, also in BAZIS", () => {
  const r = buildWardrobe(analysis({ facade_material: "МДФ Білий мат", facade_thickness_mm: 19, back_material: "ХДФ Білий" }));
  assert.equal(r.status, "READY", JSON.stringify(r.missing));
  assert.deepEqual(materials(r, "side"), ["ДСП Дуб|18"]);
  assert.deepEqual(materials(r, "shelf"), ["ДСП Дуб|18"]);
  assert.deepEqual(materials(r, "facade"), ["МДФ Білий мат|19"]);
  assert.deepEqual(materials(r, "back"), ["ХДФ Білий|3"]);
  for (const m of ['"ДСП Дуб", 18', '"МДФ Білий мат", 19', '"ХДФ Білий", 3']) assert.ok(r.bazis.script.includes("SetupActiveMaterial(" + m + ")"), m);
});

test("no separate materials on the drawing: facades as the carcass, plain HDF", () => {
  const r = buildWardrobe(analysis());
  assert.deepEqual(materials(r, "facade"), ["ДСП Дуб|18"]);
  assert.deepEqual(materials(r, "back"), ["ХДФ|3"]);
});

test("depth with facade uses the facade thickness, not the carcass one", () => {
  const r = buildWardrobe(analysis({ facade_material: "МДФ", facade_thickness_mm: 22 }, { depth_includes_facade: true }));
  assert.equal(r.project.depth, 600 - 22 - 2);
});

test("MDF facades without a thickness are asked, never assumed", () => {
  const r = buildWardrobe(analysis({ facade_material: "МДФ Білий мат" }));
  assert.equal(r.status, "ASK");
  assert.deepEqual(r.missing.map(m => m.field), ["facadeThickness"]);
});

test("a module may have its own materials", () => {
  const mod = (name, extra) => ({ name, width_mm: 1000, height_mm: null, depth_mm: null, furniture_type: null, material: null, facade_material: null,
    top_type: null, bottom_type: null, side_panels: null, interior: analysis().project.construction.interior,
    facades_layout: analysis().project.construction.facades_layout, ...extra });
  const r = buildOrder(analysis({ width_mm: 2000, facade_material: "ДСП Сірий",
    modules: [mod("а", {}), mod("б", { material: "ДСП Чорний", facade_material: "ДСП Бетон" })] }, { interior: null, facades_layout: null }));
  assert.equal(r.status, "READY", JSON.stringify(r.missing));
  const of = (m, role) => materials({ parts: r.parts.filter(p => p.module === m) }, role);
  assert.deepEqual([of(1, "side"), of(1, "facade")], [["ДСП Дуб|18"], ["ДСП Сірий|18"]]);
  assert.deepEqual([of(2, "side"), of(2, "facade")], [["ДСП Чорний|18"], ["ДСП Бетон|18"]]);
});

test("rod: length = clear width, height from the drawing; listed for the technologist, not a panel", () => {
  const r = buildWardrobe(analysis({}, withOpenings([opening(1000, { content: "rod", rod_from_top_mm: 60 }), opening(846)])));
  assert.equal(r.status, "READY", JSON.stringify(r.missing));
  // Opening floor 118, height 1000 -> rod at 118 + 1000 - 60.
  assert.deepEqual(r.fittings, [{ id: "rod_1", kind: "rod", section: "S1", x_mm: 18, width_mm: 964, z_mm: 1058 }]);
  assert.match(r.bazis.script, /Додати вручну[^\n]*\n\/\/ {3}- секція S1: штанга 964 мм, на висоті 1058 мм/);
});

test("rod height not on the drawing stays unknown; an impossible one is asked", () => {
  const unknown = buildWardrobe(analysis({}, withOpenings([opening(1000, { content: "rod" }), opening(846)])));
  assert.equal(unknown.fittings[0].z_mm, null);
  assert.match(unknown.bazis.script, /висота не вказана/);
  const bad = buildWardrobe(analysis({}, withOpenings([opening(1000, { content: "rod", rod_from_top_mm: 1200 }), opening(846)])));
  assert.match(bad.missing[0].question, /не вміщується/);
});

test("a rod in a wardrobe with one undivided opening is kept", () => {
  const r = buildWardrobe(analysis({}, withOpenings([opening(1864, { content: "rod", rod_from_top_mm: 100 })])));
  assert.equal(r.fittings.length, 1, JSON.stringify(r.missing));
  assert.equal(r.fittings[0].z_mm, 1882);
});

test("drawers: place and count are reported, boxes are never invented", () => {
  const r = buildWardrobe(analysis({}, withOpenings([opening(600, { content: "drawers", drawers_count: 3 }), opening(1246)])));
  assert.equal(r.status, "GEOMETRY_INCOMPLETE");
  assert.deepEqual(r.missing.map(m => m.field), ["geometry.drawer_boxes"]);
  assert.deepEqual(r.fittings, [{ id: "drawers_1", kind: "drawers", section: "S1", x_mm: 18, width_mm: 964, count: 3, z_mm: 118, height_mm: 600, depth_mm: 600 }]);
  assert.ok(!r.parts.some(p => /drawer/.test(p.id)));
  assert.match(r.bazis.script, /шухляди 3 шт\., проріз 964×600×600/);
  const unknown = buildWardrobe(analysis({}, withOpenings([opening(600, { content: "drawers" }), opening(1246)])));
  assert.match(unknown.missing[0].question, /Скільки шухляд/);
});

test("rods in a multi-module order carry the module number and X offset", () => {
  const interior = withOpenings([opening(1864, { content: "rod" })]).interior;
  const mod = name => ({ name, width_mm: 1000, height_mm: null, depth_mm: null, furniture_type: null, material: null, facade_material: null,
    top_type: null, bottom_type: null, side_panels: null, interior, facades_layout: null });
  const r = buildOrder(analysis({ width_mm: 2000, modules: [mod("а"), mod("б")] }, { interior: null, facade_type: "none" }));
  assert.deepEqual(r.fittings.map(f => [f.id, f.module, f.x_mm]), [["m1_rod", 1, 18], ["m2_rod", 2, 1018]]);
});

test("schema: the new fields add no union types for Claude", () => {
  const opening = CLAUDE_SCHEMA.properties.project.properties.construction.properties.interior.properties.sections.items.properties.openings.items;
  assert.equal(opening.properties.drawers_count.type, "number");
  assert.equal(CLAUDE_SCHEMA.properties.project.properties.facade_material.type, "string");
  assert.ok(RESPONSE_SCHEMA.properties.project.required.includes("back_material"));
});
