// ============================================================
// ELVIN — hand the order to the CRM
// ============================================================
// The page sends the analysis ID, the order name and the photos (they are
// not kept after the analysis). The model is built here from the stored
// analysis. The CRM puts the order into a technologist's queue.
// Netlify environment variables: CRM_KEY (from the CRM, «Команда →
// Підготовлені замовлення»), CRM_URL (optional).
// ============================================================

import { getStore } from "@netlify/blobs";
import { JOBS_STORE } from "../../ai/jobs.js";
import { crmOrder } from "../../ai/crm-order.js";

const DEFAULT_CRM = "https://crm.elvin.in.ua";
const MAX_FILES = 8;

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});

const cleanName = value => String(value ?? "").replace(/[\\/:*?"<>|\s]+/g, " ").trim();

function photoFile(image, index) {
  const m = /^data:image\/(jpeg|png);base64,([A-Za-z0-9+/=]+)$/.exec(image?.dataUrl || "");
  if (!m) return null;
  const base = cleanName(image.fileName).replace(/\.[^.]*$/, "").slice(0, 80);
  return new File([Buffer.from(m[2], "base64")], (base || "Фото " + (index + 1)) + (m[1] === "png" ? ".png" : ".jpg"), { type: "image/" + m[1] });
}

/** Sends one order. `analysis` comes from the stored job, never from the page. */
export async function sendOrder({ jobId, name, comment, images, analysis }, { key, url = DEFAULT_CRM, fetchImpl = fetch }) {
  const { model, note } = await crmOrder(analysis, { comment, name });
  const form = new FormData();
  form.append("ref", jobId);
  form.append("name", name);
  form.append("note", note);
  for (const file of images) form.append("files", file, file.name);
  if (model) form.append("files", new Blob([model]), cleanName(name).slice(0, 80) + " - ЧЕРНЕТКА.b3d");

  let response;
  try {
    response = await fetchImpl(new URL("/api/intake/order", url), {
      method: "POST", headers: { authorization: "Bearer " + key }, body: form, redirect: "error", signal: AbortSignal.timeout(20000)
    });
  } catch (error) {
    console.error("ELVIN CRM SEND ERROR", error);
    return { status: 502, error: "CRM не відповідає. Спробуйте ще раз за хвилину: замовлення не задвоїться." };
  }
  const data = await response.json().catch(() => null);
  if (response.ok && data?.ok) return { status: 200, id: data.id, exists: Boolean(data.exists), model: Boolean(model) };
  if (response.status === 401) return { status: 502, error: "CRM не прийняла ключ. Створіть новий ключ у CRM і впишіть його в Netlify як CRM_KEY." };
  // An older CRM has no such address and answers 403 or 404.
  if (response.status === 403 || response.status === 404) return { status: 502, error: "CRM ще не вміє приймати такі замовлення: її треба оновити." };
  return { status: 502, error: "CRM не прийняла замовлення: " + (data?.error || response.status) };
}

export default async (request) => {
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  if (!/^application\/json/i.test(request.headers.get("content-type") || "")) return json({ error: "Очікую JSON." }, 415);
  try {
    const key = process.env.CRM_KEY;
    if (!key) return json({ error: "Зв'язок із CRM ще не налаштовано: у Netlify немає CRM_KEY." }, 503);
    const body = await request.json().catch(() => null);
    const jobId = String(body?.jobId || ""), name = String(body?.name || "").trim().slice(0, 200);
    if (!/^[0-9a-f-]{36}$/i.test(jobId)) return json({ error: "Спершу проаналізуйте замовлення." }, 400);
    if (!cleanName(name)) return json({ error: "Впишіть назву замовлення." }, 400);
    const images = (Array.isArray(body?.images) ? body.images : []).slice(0, MAX_FILES).map(photoFile);
    if (!images.length || images.includes(null)) return json({ error: "Немає фото замовлення або фото не читається." }, 400);

    const job = await getStore({ name: JOBS_STORE, consistency: "strong" }).get(jobId, { type: "json" });
    if (job?.status !== "completed" || !job.text) return json({ error: "Аналіз не знайдено. Запустіть його ще раз." }, 404);
    let analysis;
    try { analysis = JSON.parse(job.text); } catch { return json({ error: "Результат аналізу не читається. Запустіть аналіз ще раз." }, 422); }

    const { status, ...result } = await sendOrder(
      { jobId, name, images, analysis, comment: String(body?.comment || "").trim().slice(0, 2000) },
      { key, url: process.env.CRM_URL || undefined }
    );
    return json(result, status);
  } catch (error) {
    console.error("ELVIN CRM ERROR", error);
    return json({ error: "Не вдалося передати замовлення. Спробуйте ще раз." }, 500);
  }
};
