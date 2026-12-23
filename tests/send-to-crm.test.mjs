// Run: node --test tests/
// Elvin -> CRM: what is sent, and what the operator sees when it fails.
import test from "node:test";
import assert from "node:assert/strict";
import { crmOrder } from "../ai/crm-order.js";
import handler, { sendOrder } from "../netlify/functions/send-to-crm.mjs";

const empty = { content: "empty", rod_from_top_mm: null, drawers_count: null };
const opening = (height_mm, extra = {}) => ({ height_mm, ...empty, ...extra, subsections: [] });
const analysis = { project: { name: "Шафа 1000", furniture_type: "шафа", width_mm: 1000, height_mm: 2000, depth_mm: 600, material: "ДСП Дуб", material_thickness_mm: 18, back_panel: "ХДФ",
  construction: { top_type: "inset", bottom_type: "inset", support_type: "plinth", plinth_height_mm: 100, side_panels: "full_height", back_panel_type: "overlay", facade_type: "none",
    interior: { size_reference: "clear", sections: [
      { width_mm: 473, openings: [opening(900, { content: "rod", rod_from_top_mm: 60 }), opening(946)] }, { width_mm: 473, openings: [opening(1864)] }] } }, modules: [] },
  warnings: ["Перевірте колір"], questions: [{ id: "x", title: "Ручки", question: "Які ручки?" }] };
const jobId = "00000000-0000-4000-8000-000000000001";
const photo = new File(["jpg"], "фото.jpg", { type: "image/jpeg" });
const order = { jobId, name: "Ш: 1/2", comment: "терміново", images: [photo], analysis };

test("note names what the technologist still has to do", async () => {
  const { model, note } = await crmOrder(analysis, { comment: "терміново" });
  assert.equal(Buffer.from(model.subarray(0, 4)).toString(), "BZ85");
  for (const part of ["чернетка", "1000×2000×600", "терміново", "кріплення", "штанга 473 мм", "Які ручки?", "Перевірте колір"]) assert.ok(note.includes(part), part + "\n" + note);
  assert.doesNotMatch(note, /elvin|елвін|undefined|null|NaN/i);
});

test("the note never names Elvin: the CRM does not mention it", async () => {
  const project = structuredClone(analysis.project);
  project.construction.interior.sections[0].openings[0] = opening(900, { content: "drawers", drawers_count: 3 });
  const { note } = await crmOrder({ project, questions: [{ question: "Elvin не бачить висоти. Elvin питає" }], warnings: [] });
  assert.match(note, /програма ще не будує/);
  assert.match(note, /• Програма не бачить висоти\. Програма питає/);
  assert.doesNotMatch(note, /elvin/i);
});

test("photos without sizes still make an order, without a model", async () => {
  const { model, note } = await crmOrder({ project: {}, questions: [], warnings: [] });
  assert.equal(model, null);
  assert.match(note, /Модель не створено/);
  assert.doesNotMatch(note, /Немає у файлі/);
});

test("the CRM gets the key, photos and the draft model", async () => {
  let seen;
  const result = await sendOrder(order, { key: "k", url: "https://crm.example", fetchImpl: async (url, init) => { seen = { url: String(url), init }; return Response.json({ ok: true, id: 7, exists: false }); } });
  assert.deepEqual(result, { status: 200, id: 7, exists: false, model: true });
  assert.equal(seen.url, "https://crm.example/api/intake/order");
  assert.equal(seen.init.headers.authorization, "Bearer k");
  assert.equal(seen.init.body.get("ref"), jobId);
  assert.equal(seen.init.body.get("name"), "Ш: 1/2");
  assert.deepEqual(seen.init.body.getAll("files").map(f => f.name), ["фото.jpg", "Ш 1 2 - ЧЕРНЕТКА.b3d"]);
});

test("failures are told in plain words", async () => {
  const send = fetchImpl => sendOrder(order, { key: "k", url: "https://crm.example", fetchImpl }).then(r => r.error);
  assert.match(await send(async () => { throw new Error("down"); }), /не відповідає/);
  assert.match(await send(async () => Response.json({ error: "x" }, { status: 401 })), /ключ/);
  assert.match(await send(async () => new Response("no", { status: 404 })), /оновити/);
  assert.match(await send(async () => Response.json({ error: "Такий файл" }, { status: 400 })), /Такий файл/);
});

test("nothing is sent without the key, a real analysis ID or a JSON request", async () => {
  const post = (body, type = "application/json") => handler(new Request("https://x.example/", { method: "POST", headers: { "content-type": type }, body: JSON.stringify(body) }));
  delete process.env.CRM_KEY;
  assert.equal((await post({})).status, 503);
  process.env.CRM_KEY = "k";
  assert.equal((await post({}, "text/plain")).status, 415);
  assert.equal((await post({ jobId: "../x", name: "a" })).status, 400);
  assert.equal((await post({ jobId, name: " " })).status, 400);
  assert.equal((await post({ jobId, name: "a", images: [{ dataUrl: "data:text/html;base64,AAAA" }] })).status, 400);
  delete process.env.CRM_KEY;
});
