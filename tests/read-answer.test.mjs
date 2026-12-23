// Run: node --test tests/
// Claude's answer is checked on our side: no schema is sent to be compiled,
// so a bigger schema can never again be refused with 400.
import test from "node:test";
import assert from "node:assert/strict";
import Anthropic from "@anthropic-ai/sdk";
import { RESPONSE_SCHEMA } from "../ai/analysis-schema.js";
import { fitToSchema, parseAnswer, readAnalysis } from "../ai/read-answer.js";
import { analyzeJob } from "../netlify/functions/analyze-run-background.mjs";
import { buildOrder } from "../engine/order-builder.js";

const opening = height_mm => ({ height_mm, content: "empty", rod_from_top_mm: null, drawers_count: null, subsections: [] });
const answer = () => ({
  status: "ready", summary: "Шафа",
  project: {
    name: "Ш 1", furniture_type: "шафа", width_mm: 1000, height_mm: 2000, depth_mm: 600, sections_description: null, material: "ДСП Дуб",
    back_panel: "ХДФ", facade_material: null, facade_thickness_mm: null, back_material: null, material_thickness_mm: 18,
    construction: {
      top_type: "inset", bottom_type: "inset", support_type: "plinth", plinth_height_mm: 100, plinth_setback_mm: null, plinth_type: "dsp",
      back_panel_type: "overlay", back_groove_offset_mm: null, facade_type: "none", side_panels: "full_height", depth_includes_facade: null, fillers: null,
      interior: { size_reference: "clear", shelf_front_setback_mm: null, sections: [{ width_mm: 964, openings: [opening(900), opening(946)] }] },
      facades_layout: null
    },
    modules: []
  },
  warnings: [], questions: []
});
const noAsk = async () => assert.fail("no second request expected");

test("a correct answer passes unchanged, also inside ``` or words", async () => {
  const text = JSON.stringify(answer());
  for (const t of [text, "```json\n" + text + "\n```", "Ось результат:\n" + text]) assert.deepEqual(await readAnalysis(t, noAsk), answer());
});

test("harmless differences are fixed without a second request", async () => {
  const a = answer();
  a.project.width_mm = "1000"; a.project.depth_mm = "600,5"; a.project.back_material = ""; a.project.construction.plinth_type = "unknown";
  delete a.project.facade_material; delete a.project.modules; a.extra = 1;
  const r = await readAnalysis(JSON.stringify(a), noAsk);
  assert.equal(r.project.width_mm, 1000); assert.equal(r.project.depth_mm, 600.5);
  assert.deepEqual([r.project.back_material, r.project.construction.plinth_type, r.project.facade_material], [null, null, null]);
  assert.deepEqual(r.project.modules, []); assert.ok(!("extra" in r));
});

test("a wrong value is asked once, with its path; the fixed answer is used", async () => {
  const a = answer(); a.project.construction.top_type = "зверху";
  let asked;
  const r = await readAnalysis(JSON.stringify(a), async p => { asked = p; return JSON.stringify(answer()); });
  assert.match(asked, /project\.construction\.top_type: "зверху" немає в переліку inset \| overlay/);
  assert.deepEqual(r, answer());
});

test("still wrong: null and a warning, never a guess", async () => {
  const a = answer(); a.project.height_mm = "близько 2 м";
  for (const ask of [async () => JSON.stringify(a), async () => { throw new Error("down"); }]) {
    const r = await readAnalysis(JSON.stringify(a), ask);
    assert.equal(r.project.height_mm, null);
    assert.match(r.warnings[0], /project\.height_mm/);
    assert.ok(buildOrder(r).missing.some(m => /висот/i.test(m.question)));
  }
});

test("an unusable answer is a plain message, not a crash", async () => {
  await assert.rejects(readAnalysis("не бачу креслення", async () => "теж ні"), /Запустіть аналіз ще раз/);
  const a = answer(); a.project.construction.interior.sections[0].openings[0].content = "?";
  await assert.rejects(readAnalysis(JSON.stringify(a), async () => JSON.stringify(a)), /Запустіть аналіз ще раз/);
  assert.throws(() => parseAnswer("}{"), SyntaxError);
});

test("fitToSchema reads every node of the schema", () => {
  assert.deepEqual(fitToSchema(answer(), RESPONSE_SCHEMA), { value: answer(), errors: [] });
  for (const bad of [null, [], "x", {}]) assert.ok(fitToSchema(bad).errors.length, JSON.stringify(bad));
});

// The request as the SDK really sends it, against a stub of the API stream.
test("the request carries no schema to compile; the prompt does carry it", async () => {
  const sent = [];
  const events = text => [
    { type: "message_start", message: { id: "m", type: "message", role: "assistant", model: "x", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } },
    { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
    { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } },
    { type: "content_block_stop", index: 0 },
    { type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 1 } },
    { type: "message_stop" }
  ].map(e => "event: " + e.type + "\ndata: " + JSON.stringify(e) + "\n\n").join("");
  const bad = answer(); bad.status = "готово";
  const replies = [JSON.stringify(bad), JSON.stringify(answer())];
  const client = new Anthropic({ apiKey: "test", fetch: async (url, init) => {
    sent.push(JSON.parse(init.body));
    return new Response(events(replies.shift()), { headers: { "content-type": "text/event-stream" } });
  } });
  const result = await analyzeJob({ prompt: "ПРАВИЛА", images: [{ fileName: "1.jpg", dataUrl: "data:image/jpeg;base64,AAAA" }] }, client);
  assert.deepEqual(JSON.parse(result), answer());
  assert.equal(sent.length, 2);
  for (const body of sent) { assert.equal(body.output_config.format, undefined); assert.equal(body.tools, undefined); }
  assert.ok(sent[0].messages[0].content[0].text.startsWith("ПРАВИЛА") && sent[0].messages[0].content[0].text.includes('"plinth_setback_mm"'));
  assert.deepEqual(sent.map(b => b.messages[0].content.filter(c => c.type === "image").length), [1, 0]);
});
