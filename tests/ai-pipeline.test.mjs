// Run: node --test tests/
// AI response schema -> Wardrobe Engine. No real AI call: the AI answer is
// simulated and first validated against the same strict schema Claude gets.
import test from "node:test";
import assert from "node:assert/strict";
import { RESPONSE_SCHEMA, CLAUDE_SCHEMA, restoreNulls, UNKNOWN_NUMBER, UNKNOWN_STRING, UNKNOWN_CHOICE } from "../ai/analysis-schema.js";
import { buildWardrobe } from "../engine/wardrobe-engine.js";
import { interiorFromAI } from "../engine/interior-from-ai.js";
import { buildOrder } from "../engine/order-builder.js";

// Minimal JSON-schema check for the subset used by Elvin.
function validate(schema, value, path = "$") {
  if (schema.anyOf) {
    const fits = schema.anyOf.some(sub => validate(sub, value, path).length === 0);
    return fits ? [] : [path + ": " + JSON.stringify(value) + " matches no anyOf option"];
  }
  const errors = [];
  const types = [].concat(schema.type);
  const typeOf = v => (v === null ? "null" : Array.isArray(v) ? "array" : typeof v);
  if (!types.includes(typeOf(value))) return [path + ": type " + typeOf(value) + " not in " + types];
  if (schema.enum && !schema.enum.includes(value)) errors.push(path + ": " + value + " not in enum");
  if (typeOf(value) === "object") {
    for (const k of schema.required || []) if (!(k in value)) errors.push(path + "." + k + ": missing");
    for (const k of Object.keys(value)) {
      if (!schema.properties?.[k]) errors.push(path + "." + k + ": not allowed");
      else errors.push(...validate(schema.properties[k], value[k], path + "." + k));
    }
  }
  if (typeOf(value) === "array") value.forEach((v, i) => errors.push(...validate(schema.items, v, path + "[" + i + "]")));
  return errors;
}

// Simulated AI answer for the factory reference wardrobe (ТИМА ПЕТРАШ Ш 1).
function aiAnswer(interior) {
  return {
    status: "ready",
    summary: "Шафа 2600×2300×600, 4 секції, 4 рівні.",
    project: {
      name: "ТИМА ПЕТРАШ Ш 1", furniture_type: "шафа",
      width_mm: 2600, height_mm: 2300, depth_mm: 600,
      sections_description: "4 секції по 630 мм у світлі, по 3 полиці",
      material: "ДСП 16", back_panel: "ХДФ 3 мм", material_thickness_mm: 16,
      facade_material: null, facade_thickness_mm: null, back_material: null,
      construction: {
        top_type: "inset", bottom_type: "inset", support_type: "plinth",
        plinth_height_mm: 100, plinth_setback_mm: 20, plinth_type: "dsp", back_panel_type: "overlay",
        back_groove_offset_mm: null, facade_type: "none", side_panels: "full_height", depth_includes_facade: null, fillers: null,
        interior,
        facades_layout: null
      },
      modules: []
    },
    warnings: [],
    questions: []
  };
}

const empty = { content: "empty", rod_from_top_mm: null, drawers_count: null };
const level = { width_mm: 630, openings: [530, 530, 530, 530].map(h => ({ height_mm: h, ...empty, subsections: [] })) };
const petrash = { size_reference: "clear", shelf_front_setback_mm: 50, sections: [level, level, level, level] };

test("schema is strict (additionalProperties:false, all required)", () => {
  const problems = [];
  (function walk(s, path) {
    if (!s || typeof s !== "object") return;
    if ([].concat(s.type).includes("object")) {
      if (s.additionalProperties !== false) problems.push(path + ": additionalProperties");
      const keys = Object.keys(s.properties || {}).sort();
      if (JSON.stringify(keys) !== JSON.stringify([...(s.required || [])].sort())) problems.push(path + ": required != properties");
      for (const [k, v] of Object.entries(s.properties || {})) walk(v, path + "." + k);
    }
    if (s.items) walk(s.items, path + "[]");
    (s.anyOf || []).forEach((sub, i) => walk(sub, path + "|" + i));
  })(RESPONSE_SCHEMA, "$");
  assert.deepEqual(problems, []);
});

test("schema has no enum on a multi-type node (Claude rejects it with 400)", () => {
  const problems = [];
  (function walk(s, path) {
    if (!s || typeof s !== "object") return;
    if (s.enum && Array.isArray(s.type)) problems.push(path);
    if (s.enum && s.enum.includes(null)) problems.push(path + ": null in enum");
    for (const [k, v] of Object.entries(s.properties || {})) walk(v, path + "." + k);
    if (s.items) walk(s.items, path + "[]");
    (s.anyOf || []).forEach((sub, i) => walk(sub, path + "|" + i));
  })(RESPONSE_SCHEMA, "$");
  assert.deepEqual(problems, []);
});

function countUnions(schema) {
  let n = 0;
  (function walk(s) {
    if (!s || typeof s !== "object") return;
    if (Array.isArray(s.type) || s.anyOf) n++;
    for (const v of Object.values(s.properties || {})) walk(v);
    if (s.items) walk(s.items);
    (s.anyOf || []).forEach(walk);
  })(schema);
  return n;
}

test("schema sent to Claude has at most 16 union-typed parameters (API limit)", () => {
  assert.ok(countUnions(CLAUDE_SCHEMA) <= 16, "unions: " + countUnions(CLAUDE_SCHEMA));
});

// What Claude sends for an answer under CLAUDE_SCHEMA: null -> stand-in value
// wherever the field became a single type there.
function asClaudeSends(value, s = RESPONSE_SCHEMA, c = CLAUDE_SCHEMA) {
  if (value === null) {
    if (c.type === "number") return UNKNOWN_NUMBER;
    if (c.type === "string" && c.enum) return UNKNOWN_CHOICE;
    if (c.type === "string") return UNKNOWN_STRING;
    return null;
  }
  if (Array.isArray(value)) return value.map(v => asClaudeSends(v, s.items, c.items));
  if (typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, asClaudeSends(v, s.properties[k], c.properties[k])]));
  return value;
}

test("Claude stand-in values are turned back into null", () => {
  const nulled = aiAnswer(null);
  Object.assign(nulled.project, { name: null, width_mm: null });
  Object.assign(nulled.project.construction, { top_type: null, plinth_height_mm: null, facade_type: null });
  for (const answer of [nulled, aiAnswer(petrash)]) {
    const fromClaude = asClaudeSends(answer);
    assert.deepEqual(validate(CLAUDE_SCHEMA, fromClaude), []);
    assert.deepEqual(restoreNulls(fromClaude), answer);
  }
  const sent = asClaudeSends(nulled);
  assert.equal(sent.project.width_mm, UNKNOWN_NUMBER);
  assert.equal(sent.project.name, UNKNOWN_STRING);
  assert.equal(sent.project.construction.top_type, UNKNOWN_CHOICE);
});

test("simulated AI answer is valid against the schema", () => {
  assert.deepEqual(validate(RESPONSE_SCHEMA, aiAnswer(petrash)), []);
  assert.deepEqual(validate(RESPONSE_SCHEMA, aiAnswer(null)), []);
});

test("AI answer -> Engine: full reference wardrobe with draft BAZIS code", () => {
  const r = buildWardrobe(aiAnswer(petrash));
  const roles = r.parts.reduce((m, p) => ({ ...m, [p.role]: (m[p.role] || 0) + 1 }), {});
  // One sheet 2596 x 2196 does not fit 2800 x 2070 -> one HDF sheet per section (4).
  assert.deepEqual(roles, { side: 2, top: 1, bottom: 1, partition: 3, shelf: 12, plinth: 1, back: 4 });
  assert.equal(r.geometryCheck.ok, true, JSON.stringify(r.geometryCheck.errors));
  assert.equal(r.status, "READY", JSON.stringify(r.missing));
  assert.equal((r.bazis.script.match(/objects3d\.NewPanel\(/g) || []).length, 24);
  assert.match(r.bazis.script, /Project: ТИМА ПЕТРАШ Ш 1/);
});

test("AI answer without interior still gives a carcass draft", () => {
  const r = buildWardrobe(aiAnswer(null));
  assert.deepEqual(r.parts.map(p => p.role).sort(), ["back", "bottom", "plinth", "side", "side", "top"]);
  assert.equal(r.bazis.status, "DRAFT_CODE");
});

test("unknown section width from AI becomes a question, not a guess", () => {
  const r = buildWardrobe(aiAnswer({ ...petrash, sections: [level, level, level, { ...level, width_mm: null }] }));
  assert.ok(r.missing.some(m => /S4/.test(m.question)), JSON.stringify(r.missing));
  assert.equal(r.parts.filter(p => p.role === "shelf").length, 0);
});

test("axis or unknown size reference from AI is asked", () => {
  for (const ref of ["axis", "outer", "unknown"]) {
    const r = buildWardrobe(aiAnswer({ ...petrash, size_reference: ref }));
    assert.ok(r.missing.some(m => m.field === "construction.interior.size_reference"), ref);
  }
});

test("interiorFromAI: shapes", () => {
  // One section with shelves -> root is a horizontal split.
  assert.deepEqual(
    interiorFromAI({ size_reference: "clear", shelf_front_setback_mm: null,
      sections: [{ width_mm: 564, openings: [{ height_mm: 900, subsections: [] }, { height_mm: 946, subsections: [] }] }] }),
    { split: "horizontal", cells: [{ size_mm: 900 }, { size_mm: 946 }], size_reference: "clear" });
  // Opening split by a short partition between shelves.
  const tree = interiorFromAI({ size_reference: "clear", shelf_front_setback_mm: 30, sections: [
    { width_mm: 600, openings: [] },
    { width_mm: 528, openings: [
      { height_mm: 1000, subsections: [] },
      { height_mm: 300, subsections: [{ width_mm: 255 }, { width_mm: 255 }] },
      { height_mm: 928, subsections: [] }] }] });
  assert.deepEqual(tree.cells[1].cells[1], { size_mm: 300, split: "vertical", cells: [{ size_mm: 255 }, { size_mm: 255 }] });
  assert.deepEqual(tree.cells[0], { size_mm: 600 });
  assert.equal(tree.shelf_front_setback_mm, 30);
  // No sections found -> no interior.
  assert.equal(interiorFromAI({ size_reference: "unknown", shelf_front_setback_mm: null, sections: [] }), undefined);
});

test("every construction enum value is understood by the Engine", () => {
  const c = RESPONSE_SCHEMA.properties.project.properties.construction.properties;
  const base = aiAnswer(null);
  for (const side of c.side_panels.anyOf[0].enum) {
    const bottom = side === "full_height" ? "inset" : "full_width";
    const r = buildWardrobe({ ...base, project: { ...base.project, construction: { ...base.project.construction, side_panels: side, bottom_type: bottom } } });
    assert.equal(r.parts.filter(p => ["side", "top", "bottom"].includes(p.role)).length, 4, side);
    assert.equal(r.parts.filter(p => p.role === "plinth").length, 1, side);
  }
});

test("AI answer with modules: valid schema, built as side-by-side carcasses", () => {
  const shelves = (n, h) => ({ size_reference: "clear", shelf_front_setback_mm: null,
    sections: [{ width_mm: null, openings: Array.from({ length: n + 1 }, () => ({ height_mm: h, ...empty, subsections: [] })) }] });
  const mod = (name, width_mm, top_type, interior, depth_mm = null) => ({ name, width_mm, height_mm: null, depth_mm,
    furniture_type: null, material: null, facade_material: null, top_type, bottom_type: null, side_panels: null, interior, facades_layout: null });
  const answer = aiAnswer(null);
  Object.assign(answer.project, { width_mm: 1910, height_mm: 2786, depth_mm: 576, back_panel: "немає", material_thickness_mm: 18 });
  Object.assign(answer.project.construction, { top_type: "overlay", bottom_type: "full_width", side_panels: "on_bottom",
    support_type: "legs", plinth_height_mm: 0, back_panel_type: "none" });
  answer.project.modules = [
    mod("104", 1040, null, shelves(3, (2750 - 54) / 4)),
    mod("35", 350, "inset", shelves(6, (2750 - 108) / 7), 600),
    mod("52", 520, null, shelves(7, (2750 - 126) / 8))
  ];
  assert.deepEqual(validate(RESPONSE_SCHEMA, answer), []);
  const r = buildOrder(answer);
  assert.equal(r.status, "READY", JSON.stringify(r.missing));
  assert.equal(r.modules.length, 3);
  assert.equal(r.parts.filter(p => p.role === "shelf").length, 16);
  assert.equal(r.geometryCheck.ok, true);
});

test("AI answer with facades: valid schema, facades built with factory gaps", () => {
  const answer = aiAnswer(null);
  Object.assign(answer.project, { width_mm: 1040, height_mm: 2786, depth_mm: 576, material_thickness_mm: 18, back_panel: "немає" });
  Object.assign(answer.project.construction, { top_type: "overlay", bottom_type: "full_width", side_panels: "on_bottom",
    support_type: "legs", plinth_height_mm: 0, back_panel_type: "none", facade_type: "overlay",
    interior: { size_reference: "clear", shelf_front_setback_mm: null, sections: [{ width_mm: 1004, openings: [{ height_mm: 1366, ...empty, subsections: [] }, { height_mm: 1366, ...empty, subsections: [] }] }] },
    facades_layout: { columns: [0, 1].map(() => ({ width_mm: null, rows: [{ height_mm: 2255, kind: "door" }, { height_mm: 521, kind: "door" }] })) } });
  assert.deepEqual(validate(RESPONSE_SCHEMA, answer), []);
  const r = buildOrder(answer);
  assert.equal(r.status, "READY", JSON.stringify(r.missing));
  const f = r.parts.filter(p => p.role === "facade").map(p => p.size_x_mm + "x" + p.size_z_mm).sort();
  assert.deepEqual(f, ["516x2255", "516x2255", "516x521", "516x521"]);
});

// Real drawing 18.10.2026: three wardrobes 1250 | 600 (mirror) | 1250, depth "650 / 600 з фасадом",
// interior not shown. Elvin must still draft the carcasses and ask only for the interior.
test("modules without interior: carcass draft + one plain interior question per module", () => {
  const mod = (name, width_mm, depth_mm, cols) => ({ name, width_mm, height_mm: null, depth_mm, furniture_type: null, material: null, facade_material: null,
    top_type: null, bottom_type: null, side_panels: null, interior: null,
    facades_layout: { columns: Array.from({ length: cols }, () => ({ width_mm: null, rows: [{ height_mm: null, kind: "door" }] })) } });
  const answer = aiAnswer(null);
  Object.assign(answer.project, { width_mm: 3100, height_mm: 2450, depth_mm: 650, material: "ДСП 18", material_thickness_mm: 18, sections_description: "" });
  Object.assign(answer.project.construction, { top_type: "overlay", bottom_type: "full_width", side_panels: "on_bottom",
    facade_type: "overlay", depth_includes_facade: true });
  answer.project.modules = [mod("ліва", 1250, 650, 2), mod("середня", 600, 600, 1), mod("права", 1250, 650, 2)];
  assert.deepEqual(validate(RESPONSE_SCHEMA, answer), []);
  const r = buildOrder(answer);
  assert.equal(r.bazis.status, "DRAFT_CODE");
  assert.ok(r.bazis.script);
  assert.equal(r.parts.filter(p => p.role === "facade").length, 5);
  // Depth with facade: 650 - 18 - 2 = 630, 600 - 18 - 2 = 580 (factory rule).
  assert.deepEqual(r.modules.map(m => m.depth), [630, 580, 630]);
  // One question for all three modules, not three copies.
  assert.deepEqual(r.missing.map(m => m.field), ["modules[0,1,2].construction.interior"]);
  assert.match(r.missing[0].question, /^Модулі 1 «ліва», 2 «середня», 3 «права»: Внутрішнє наповнення/);
});

test("depth_includes_facade null or false keeps the drawing depth as carcass depth", () => {
  for (const flag of [null, false]) {
    const a = aiAnswer(petrash);
    a.project.construction.depth_includes_facade = flag;
    assert.equal(buildWardrobe(a).project.depth, 600);
  }
});

// Fillers (planky) for uneven walls: 2000 x 1000 wardrobe with 20 at both walls and +20 on top
// -> strips 200 wide, cut on site: 2000x200, 2000x200, 1000x200 (owner, 18 and 20.10.2026). Edged on 4 sides, not drilled.
test("fillers: side strips full height, top strip full width, KR08 all round, no MountScheme", () => {
  const a = aiAnswer(null);
  Object.assign(a.project, { width_mm: 1000, height_mm: 2000, depth_mm: 600, material: "ДСП 18", material_thickness_mm: 18 });
  a.project.construction.fillers = { left_mm: 20, right_mm: 20, top_mm: 20 };
  assert.deepEqual(validate(RESPONSE_SCHEMA, a), []);
  const r = buildWardrobe(a);
  const f = r.parts.filter(p => p.role === "filler");
  assert.deepEqual(f.map(p => [p.id, p.size_x_mm, p.size_z_mm]),
    [["filler_left", 200, 2000], ["filler_right", 200, 2000], ["filler_top", 1000, 200]]);
  assert.deepEqual(f.map(p => [p.x_mm, p.z_mm]), [[-200, 0], [1000, 0], [0, 2000]]);
  assert.ok(f.every(p => Object.values(p.edges).every(e => e === "KR08")));
  assert.ok(!r.machining.some(m => /filler/.test(m.a + m.b)));
  assert.equal(r.geometryCheck.ok, true, JSON.stringify(r.geometryCheck.errors));
});

test("fillers in a multi-module order: side strips at the outer walls, top strip per module", () => {
  const mod = (name, width_mm) => ({ name, width_mm, height_mm: null, depth_mm: null, furniture_type: null, material: null, facade_material: null,
    top_type: null, bottom_type: null, side_panels: null, interior: null, facades_layout: null });
  const a = aiAnswer(null);
  Object.assign(a.project, { width_mm: 3100, height_mm: 2450, depth_mm: 600, material: "ДСП 18", material_thickness_mm: 18 });
  a.project.construction.fillers = { left_mm: 20, right_mm: 20, top_mm: 20 };
  a.project.modules = [mod("ліва", 1250), mod("середня", 600), mod("права", 1250)];
  const r = buildOrder(a);
  const f = r.parts.filter(p => p.role === "filler");
  assert.deepEqual(f.map(p => [p.id, p.x_mm, p.size_x_mm, p.size_z_mm]), [
    ["filler_left", -200, 200, 2450], ["filler_right", 3100, 200, 2450],
    ["filler_top_1", 0, 1250, 200], ["filler_top_2", 1250, 600, 200], ["filler_top_3", 1850, 1250, 200]]);
  assert.ok(f.every(p => p.note === "Підрізати на монтажі під щілину 20 мм"));
  assert.match(r.bazis.script, /P_filler_left\.Name = "PLANKA";/);
});
