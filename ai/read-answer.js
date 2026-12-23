// ============================================================
// Claude's answer -> checked analysis
// ============================================================
// The schema is NOT sent as a structured output: Claude compiles such a
// schema into a grammar and refuses big ones with 400 (unions, enums, size),
// before reading a single photo. The schema goes in the prompt as text, and
// the answer is checked here against the same RESPONSE_SCHEMA.
// ============================================================
import { RESPONSE_SCHEMA } from "./analysis-schema.js";

export const schemaPrompt = (schema = RESPONSE_SCHEMA) => `ФОРМАТ ВІДПОВІДІ
Поверни лише один JSON-об'єкт, без пояснень і без \`\`\`. Він має точно відповідати цій JSON Schema: усі поля присутні, інших полів немає, значення enum лише з переліку, числа без лапок. Невідоме значення = null (лише там, де схема дозволяє null).

${JSON.stringify(schema)}`;

/** The JSON object in the text, also when it is wrapped in ``` or in words. */
export function parseAnswer(text) {
  const from = text.indexOf("{"), to = text.lastIndexOf("}");
  if (from < 0 || to < from) throw new SyntaxError("JSON object not found");
  return JSON.parse(text.slice(from, to + 1));
}

const typeOf = v => v === null ? "null" : Array.isArray(v) ? "array" : typeof v;
const short = v => String(JSON.stringify(v)).slice(0, 60);
const UNKNOWN_WORDS = ["", "unknown", "null", "невідомо"];

/**
 * Brings the value to the schema. Harmless differences are fixed (a missing
 * nullable field is null, a missing list is empty, "600" is 600, extra fields
 * are dropped); everything else goes to `errors`. Nothing is guessed.
 * With `lastTry` a wrong value becomes null where the schema allows it.
 */
export function fitToSchema(value, schema = RESPONSE_SCHEMA, { lastTry = false } = {}) {
  const errors = [];
  const fit = (v, s, path) => {
    const options = s.anyOf || [s];
    const nullable = options.some(o => [].concat(o.type).includes("null"));
    const main = options.find(o => o.type !== "null");
    const type = [].concat(main.type).find(t => t !== "null");
    const wrong = message => {
      errors.push({ path, message });
      return lastTry && nullable ? null : v;
    };

    if (v === undefined) return nullable ? null : type === "array" ? [] : wrong("поля немає");
    if (v === null) return nullable ? null : wrong("null тут не дозволено");
    if (nullable && type === "string" && typeof v === "string" && UNKNOWN_WORDS.includes(v.trim().toLowerCase())) return null;
    if (type === "number" && typeof v === "string" && /^\s*-?\d+([.,]\d+)?\s*$/.test(v)) v = Number(v.replace(",", "."));
    if (typeOf(v) !== type) return wrong("очікую " + type + ", отримано " + short(v));
    if (type === "number" && !Number.isFinite(v)) return wrong("не число");
    if (main.enum && !main.enum.includes(v)) return wrong(short(v) + " немає в переліку " + main.enum.join(" | "));
    if (type === "array") return v.map((item, i) => fit(item, main.items, path + "[" + i + "]"));
    if (type === "object") return Object.fromEntries(Object.entries(main.properties).map(([k, sub]) => [k, fit(v[k], sub, path ? path + "." + k : k)]));
    return v;
  };
  return { value: fit(value, schema, ""), errors };
}

const repairPrompt = (text, errors) => `Нижче JSON з аналізом меблевого замовлення. Він не відповідає схемі. Виправ лише названі помилки, решту значень залиш без змін. Нічого не вигадуй: якщо правильне значення не випливає з самого JSON, постав null.

ПОМИЛКИ
${errors.map(e => "- " + (e.path || "JSON") + ": " + e.message).join("\n")}

JSON
${text}

${schemaPrompt()}`;

function read(text, lastTry) {
  let parsed;
  try { parsed = parseAnswer(text); }
  catch (error) { return { errors: [{ path: "", message: "не читається як JSON: " + error.message }], broken: true }; }
  return fitToSchema(parsed, RESPONSE_SCHEMA, { lastTry });
}

/**
 * Checked analysis from Claude's text. `ask(prompt)` sends one more, text-only
 * request, used once when the first answer does not fit. What is still wrong
 * after it becomes null with a warning, so the Engine asks about it.
 */
export async function readAnalysis(text, ask) {
  const first = read(text, false);
  if (!first.errors.length) return first.value;
  console.warn("ELVIN ANSWER DOES NOT FIT THE SCHEMA", first.errors.slice(0, 20));

  let second;
  try { second = read(await ask(repairPrompt(text, first.errors.slice(0, 50))), true); }
  catch (error) {
    // The photos have been read already: keep that work if it is usable.
    if (first.broken) throw error;
    console.error("ELVIN REPAIR ERROR", error);
    second = read(text, true);
  }
  if (second.broken || fitToSchema(second.value).errors.length) {
    console.error("ELVIN ANSWER STILL DOES NOT FIT", second.errors.slice(0, 20));
    throw new Error("Claude прочитав фото, але відповідь неповна. Запустіть аналіз ще раз.");
  }
  if (second.errors.length) {
    second.value.warnings.push("Не вдалося прочитати, перевірте вручну: " + second.errors.map(e => e.path).join(", "));
  }
  return second.value;
}
