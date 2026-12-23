// The order that Elvin hands to the CRM: photos, the draft .b3d and the list
// of what the technologist still has to do in BAZIS. No network here.
import { buildOrder } from "../engine/order-builder.js";
import { buildB3d, b3dNotes } from "../engine/b3d-export.js";

const list = (title, rows) => rows.length ? title + "\n" + rows.map(r => "• " + r).join("\n") : "";
const unique = rows => [...new Set(rows.map(r => String(r || "").trim()).filter(Boolean))];

function fittingText(f) {
  const place = (f.module ? "Модуль " + f.module + ", " : "") + "секція " + f.section + ": ";
  return place + (f.kind === "rod"
    ? "штанга " + f.width_mm + " мм" + (f.z_mm === null ? ", висота не вказана" : ", на висоті " + f.z_mm + " мм від підлоги")
    : "шухляди " + f.count + " шт., проріз " + f.width_mm + "×" + f.height_mm + "×" + f.depth_mm + " мм");
}

/** What is left for the technologist, in plain words. */
export function crmNote(analysis, wardrobe, { hasModel, comment = "" }) {
  const { width, height, depth } = wardrobe?.project || {};
  return [
    hasModel
      ? "Файл Базиса підготовлено автоматично за фото. Це чернетка: звірте розміри й матеріали з фото."
      : "Модель не створено: даних на фото замало. У замовленні лише фото.",
    hasModel && width ? "Габарит: " + width + "×" + height + "×" + depth + " мм, деталей: " + wardrobe.parts.length + "." : "",
    comment ? "Коментар до замовлення: " + comment : "",
    list("Немає у файлі, додати в Базисі:", hasModel ? b3dNotes(wardrobe) : []),
    list("Штанги й шухляди за фото:", unique((wardrobe?.fittings || []).map(fittingText))),
    list("Не визначено:", unique([...(wardrobe?.missing || []).map(m => m.question), ...(analysis?.questions || []).map(q => q?.question || q?.title)])),
    list("Звернути увагу:", unique([...(analysis?.warnings || []), ...(wardrobe?.warnings || [])]))
  ].filter(Boolean).join("\n\n")
    // The CRM does not name Elvin to its users; Engine questions do.
    .replace(/(^|• |[.!?] )Elvin/gm, "$1Програма").replace(/Elvin/g, "програма");
}

/** Model file and note from the stored analysis: the same Engine as on the page. */
export async function crmOrder(analysis, { comment, name } = {}) {
  const wardrobe = buildOrder(analysis);
  if (wardrobe.project && name) wardrobe.project.projectName = name;
  const model = wardrobe.parts?.length ? await buildB3d(wardrobe) : null;
  return { model, note: crmNote(analysis, wardrobe, { hasModel: Boolean(model), comment }) };
}
