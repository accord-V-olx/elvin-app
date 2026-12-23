import { getWardrobeRulesForAI } from "../../rules/wardrobe-rules.js";
import { getStore } from "@netlify/blobs";
import { buildWardrobe } from "../../engine/wardrobe-engine.js";
import { JOBS_STORE } from "../../ai/jobs.js";
const MAX_IMAGES = 8;
const MAX_TOTAL_CHARS = 5_500_000;
const RULES_STORE_NAME = "elvin-rules";
const RULES_KEY = "wardrobe-rules";
async function getActiveWardrobeRulesForAI() {
  try {
    const store = getStore({
      name: RULES_STORE_NAME,
      consistency: "strong"
    });

    const saved = await store.get(RULES_KEY, {
      type: "json"
    });

    if (saved && Array.isArray(saved.rules)) {
      const activeRules = saved.rules.filter(
        (rule) => rule && rule.active !== false
      );

      if (activeRules.length > 0) {
        return activeRules
          .map((rule) => `- ${rule.title}: ${rule.text}`)
          .join("\n");
      }
    }
  } catch (error) {
    console.error("ELVIN RULES BLOB ERROR:", error);
  }

  return getWardrobeRulesForAI();
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store"
    }
  });
  }
  function safeString(value) {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;

  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function normalizeImages(images) {
  if (!Array.isArray(images)) return [];

  return images
    .filter(
      image =>
        image &&
        typeof image.dataUrl === "string" &&
        image.dataUrl.startsWith("data:image/")
    )
    .slice(0, MAX_IMAGES);
}

function normalizeAnswers(answers) {
  if (
    !answers ||
    typeof answers !== "object" ||
    Array.isArray(answers)
  ) {
    return {};
  }

  const result = {};

  for (const [key, value] of Object.entries(answers)) {
    const k = safeString(key).trim();
    const v = safeString(value).trim();

    if (k && v) {
      result[k] = v;
    }
  }

  return result;
}

function buildAnswerText(answers) {
  const entries = Object.entries(answers);

  if (!entries.length) {
    return "Немає відповідей користувача.";
  }

  return entries
    .map(
      ([key, value], i) =>
        `${i + 1}. ${key}: ${value}`
    )
    .join("\n");
}


const CONSTRUCTION_GUIDE = `
ЗНАЧЕННЯ project.construction (лише ці, невідоме = null):
- side_panels: "full_height" — боковини від підлоги до верху; "on_bottom" — боковини стоять на суцільному дні.
- top_type: "inset" — верх між боковинами; "overlay" — верх накладний на боковини.
- bottom_type: "inset" — дно між боковинами; "full_width" — дно на всю ширину, боковини стоять на ньому.
- support_type: "plinth" — цоколь; "legs" — ніжки; "none" — без опори.
- plinth_type: "dsp" — цоколь з ДСП (деталь COKOL); "plastic" — пластиковий цоколь; null — не вказано.
- back_panel_type: "overlay" — ХДФ накладна ззаду; "groove" — ХДФ у паз; "rebate" — ХДФ у вибірку; "dsp" — задня стінка з ДСП; "none" — без задньої стінки.
- facade_type: "overlay" — накладні; "inset" — вкладні; "none" — без фасадів.
- fillers — планки (добори) для нерівних стін і стелі: left_mm / right_mm — розмір біля лівої / правої стіни (на кресленні число біля стіни, наприклад «20»); top_mm — зверху (позначка «+20» у висоті, наприклад «h-2450+20» → height_mm = 2450, top_mm = 20). Не вказано — null; немає планок взагалі — fillers = null. Ширина шафи (width_mm) — без планок.
- depth_includes_facade: true — на кресленні написано, що глибина вказана з фасадом (наприклад «глибина 650 з фасадом»); false — явно без фасаду (глибина корпусу); null — не вказано.

ВНУТРІШНЄ НАПОВНЕННЯ project.construction.interior (секції, полиці, стійки):
- sections — секції зліва направо, розділені вертикальними стійками. width_mm — ширина секції.
- openings — прорізи секції знизу вгору, розділені полицями. height_mm — висота прорізу. Секція без полиць = один проріз.
- subsections — лише якщо один проріз додатково поділений вертикальною стійкою (наприклад між двома полицями); інакше [].
- size_reference: "clear" — розміри у світлі між деталями; "axis" — по осях деталей; "outer" — зовнішні; "unknown" — неможливо визначити. Записуй розміри так, як вони проставлені на кресленні, і чесно вкажи спосіб. НЕ перераховуй розміри самостійно.
- shelf_front_setback_mm — втоплення полиць від переднього краю, лише якщо вказано на кресленні; інакше null.
- Розмір, якого не видно на кресленні, = null. Не розподіляй рівномірно і не вгадуй.
- content — що стоїть у прорізі: "rod" — штанга для одягу, "drawers" — шухляди, "empty" — лише полиці або порожньо. Для проріза з subsections став "empty".
- rod_from_top_mm — відстань від деталі над штангою до штанги, лише якщо вказана на кресленні; інакше null.
- drawers_count — кількість шухляд у прорізі; невідомо або шухляд немає = null. Кілька шухляд одна над одною без полиць між ними — це ОДИН проріз.
- Якщо наповнення на кресленні немає зовсім — interior = null.

МАТЕРІАЛИ (переписуй назву, декор і код дослівно з креслення; нічого не вигадуй):
- project.material — матеріал корпусу. facade_material — матеріал фасадів, back_material — матеріал задньої стінки; якщо на кресленні окремо не вказано — null.
- facade_thickness_mm — товщина фасадів, лише якщо вказана на кресленні; інакше null.
- modules[].material і modules[].facade_material — лише якщо модуль відрізняється від загального; інакше null.

МОДУЛІ project.modules (кілька окремих корпусів поруч):
- Якщо виріб складається з окремих корпусів, кожен зі своїми боковинами (наприклад, на кресленні ширини 32 | 104 | 35 | 52 см), перелічи їх зліва направо в project.modules.
- width_mm — зовнішня ширина модуля в мм (см переводь у мм). height_mm, depth_mm, furniture_type, top_type, bottom_type, side_panels — лише якщо відрізняються від загальних; інакше null.
- interior кожного модуля описуй окремо. Тоді project.construction.interior = null.
- Якщо виріб — один корпус, modules = [].

ФАСАДИ facades_layout (накладні фасади; у корпусі або в кожному модулі):
- columns — колонки фасадів зліва направо. width_mm лише якщо ширина фасаду написана на кресленні; інакше null (Elvin поділить порівну за зазорами фабрики).
- rows — фасади в колонці знизу вгору: height_mm — висота фасаду з креслення, kind — "door" (двері) або "drawer" (фасад шухляди). Якщо в колонці один фасад на всю висоту — rows = [{ height_mm: null, kind: "door" }].
- Без фасадів або фасади невідомі — facades_layout = null.
`.trim();


function initialPrompt(note) {
  return `
Ти — Elvin, AI-помічник меблевого технолога для виробництва шаф.

Усі фото в одному запиті — це різні аркуші ОДНОГО замовлення / ОДНІЄЇ шафи.

Перед висновком зістав інформацію між УСІМА фото.\n\nПРІОРИТЕТ: повний аналіз креслення та мінімальна кількість уточнень. Не намагайся підганяти відповіді під поточні обмеження 3D або генератора BAZIS.

Правила:

1. Не вигадуй критичні виробничі дані.

2. Якщо відповідь є на іншому фото — не питай користувача.

3. Якщо є суперечність або критичне значення неможливо визначити надійно — постав конкретне питання.

4. Якщо можеш запропонувати варіанти — дай короткі options.

5. Можеш позначити найімовірніший варіант recommended=true, але не вважай його підтвердженим.

6. Назву замовлення не вигадуй. Якщо не читається — залиш порожньою і напиши про це у warnings; не став через це питання.

7. Не плутай загальний габарит з розмірами модулів, доборів, планок чи боковин.

8. Не підсумовуй видимі числа як загальний габарит без прямого підтвердження кресленням.

9. Питай тільки те, без чого не можна надійно продовжити конструктив. Якщо креслення та активне правило однозначно визначають параметр, застосуй правило та поясни у summary, не запитуй. Не запитуй технічні коди чи назви полів.

10. Не дублюй питання. Якщо project.construction вже містить визначений параметр, не став про нього питання. Не запитуй розміри окремих деталей, якщо вони однозначно обчислюються після вибору конструкції.

11. ОДНЕ питання = ОДНЕ виробниче рішення. Не об'єднуй ширину, висоту, значення добору, тип дна, опору, цоколь чи інші незалежні параметри в одному питанні.

12. Для невідомих використовуй стабільні id: project_name, overall_width, overall_height, overall_depth, filler_meaning, top_type, bottom_type, support_type, plinth_height, plinth_setback, back_panel_type, back_groove_offset, facade_type, side_panels.

13. Заповнюй project.material_thickness_mm та project.construction лише з креслення, підтверджених відповідей або активних правил. Невідоме залишай null.

14. Заповни project.construction.interior за кресленням (див. нижче). Не став окремих питань про розміри кожної полиці: Elvin сам перевірить ланцюжок розмірів і запитає, якщо він не сходиться.

15. Якщо критичних питань немає:
status="ready"
questions=[]

16. Якщо питання є:
status="needs_clarification"

17. ПИТАНЬ НЕ БІЛЬШЕ 3 (технологи скаржаться, що їх забагато). Питай лише те, без чого деталі будуть неправильні: загальний габарит, кількість і ширини модулів, суперечності між аркушами. Решту невизначеного залиш null — Elvin сам покаже, чого бракує.

18. Стандарти фабрики з активних правил (ДСП 18, паз під ХДФ 14/4/9, зазори фасадів, кромка, глибина полиць, цоколь) НЕ є питанням: якщо на кресленні не сказано інакше, застосуй правило і коротко згадай це у summary.

${CONSTRUCTION_GUIDE}

Примітка технолога:

${note || "Немає примітки."}

Поверни тільки структурований JSON за заданою схемою.
`.trim();
}


function clarificationPrompt(
  previousAnalysis,
  answers,
  note
) {
  return `
Ти — Elvin, AI-помічник меблевого технолога.

Це ПРОДОВЖЕННЯ аналізу того самого замовлення.

НЕ починай роботу з нуля.

У тебе є:
- ті самі фотографії;
- попередній аналіз;
- підтверджені відповіді технолога.

Потрібно:

1. Врахувати попередній аналіз.

2. Врахувати КОЖНУ відповідь технолога як підтверджену інформацію.

3. НЕ ставити повторно питання, на яке технолог уже дав відповідь.

4. Оновити project відповідно до відповідей.

5. Оновити summary відповідно до відповідей.

6. Перевірити, чи залишилися критичні невідомі або суперечності. Спочатку застосувати активні правила, не запитувати те, що вже є у project або відповідях.

7. Якщо залишилися — поставити ТІЛЬКИ нові або невирішені критичні питання, не більше 3. Стандарти фабрики з активних правил не питай — застосовуй.

8. Якщо все критичне визначено:
status="ready"
questions=[]

9. Не вигадувати дані, яких немає:
- на фото;
- у попередньому аналізі;
- у відповідях технолога.

10. Якщо точна назва замовлення вже підтверджена технологом — перенести її в project.name.

11. Усі фото — аркуші ОДНОГО замовлення.

12. Не плутати загальний габарит із сумою модулів, доборів або інших елементів без явного підтвердження.

13. ОДНЕ питання = ОДНЕ виробниче рішення. Якщо старе питання містило кілька рішень, розділи невирішені частини.

14. Онови project.material_thickness_mm та project.construction з підтверджених відповідей; невідоме залишай null.

15. Recommended не є підтвердженням, доки технолог не вибрав варіант.

16. Онови project.construction.interior з креслення та відповідей технолога.

17. Відповіді з позначкою «Питання розрахунку» — це відповіді на питання Wardrobe Engine про деталі (наповнення модуля, розміри секцій, конструкція). Внеси їх у відповідні поля project: modules[N].interior для «Модуль N», інакше construction.interior або інше поле construction. Розміри бери лише з відповіді або креслення.

${CONSTRUCTION_GUIDE}

ПОПЕРЕДНІЙ АНАЛІЗ:

${safeString(previousAnalysis)}

ПІДТВЕРДЖЕНІ ВІДПОВІДІ ТЕХНОЛОГА:

${buildAnswerText(answers)}

ПРИМІТКА ТЕХНОЛОГА:

${note || "Немає примітки."}

Поверни тільки структурований JSON за заданою схемою.
`.trim();
}


export default async (request) => {

  if (request.method !== "POST") {
    return jsonResponse(
      {
        error: "Method not allowed"
      },
      405
    );
  }


  try {

    if (!process.env.ANTHROPIC_API_KEY) {
      return jsonResponse(
        {
          error:
            "ANTHROPIC_API_KEY не знайдено в налаштуваннях Netlify."
        },
        500
      );
    }


    let body;


    try {
      body =
        await request.json();
    }
    catch {
      return jsonResponse(
        {
          error:
            "Не вдалося прочитати запит."
        },
        400
      );
    }


    const images =
      normalizeImages(
        body?.images
      );


    const note =
      safeString(
        body?.note
      ).trim();


    const answers =
      normalizeAnswers(
        body?.answers
      );


    const previousAnalysis =
      body?.previousAnalysis &&
      typeof body.previousAnalysis === "object"

        ? body.previousAnalysis

        : null;


    if (!images.length) {
      return jsonResponse(
        {
          error:
            "Не передано жодного фото."
        },
        400
      );
    }


    const totalChars =
      images.reduce(
        (sum, image) =>
          sum +
          image.dataUrl.length,
        0
      );


    if (
      totalChars >
      MAX_TOTAL_CHARS
    ) {
      return jsonResponse(
        {
          error:
            "Фото завеликі для одного запиту. Спробуйте зменшити кількість або розмір фото."
        },
        413
      );
    }


    const isClarification =
  previousAnalysis &&
  Object.keys(answers).length > 0;
    const prompt =
 (await getActiveWardrobeRulesForAI()) +
  "\n\n" +
  (
    isClarification
      ? clarificationPrompt(
          previousAnalysis,
          answers,
          note
        )
      : initialPrompt(
          note
        )
  );

    // Claude reads the drawings in a background function (up to 15 min);
    // the job and its photos wait in Netlify Blobs until then.
    const jobId =
      crypto.randomUUID();

    const mode =
      isClarification
        ? "clarification"
        : "initial";

    const jobs =
      getStore({ name: JOBS_STORE, consistency: "strong" });

    await jobs.setJSON(jobId, {
      status: "queued",
      mode,
      prompt,
      images,
      createdAt: Date.now()
    });

    const run =
      await fetch(
        new URL("/.netlify/functions/analyze-run-background", request.url),
        {
          method: "POST",
          // The site is private (Netlify visitor access): without the
          // visitor's login cookie / password header this call gets 401.
          headers: {
            "content-type": "application/json",
            ...forwardedAuth(request)
          },
          body: JSON.stringify({ jobId })
        }
      );

    if (!run.ok && run.status !== 202) {
      await jobs.delete(jobId);
      return jsonResponse(
        {
          error:
            "Не вдалося запустити аналіз (" + run.status + ")."
        },
        502
      );
    }

    return jsonResponse(
      {
        job_id: jobId,
        status: "queued",
        mode
      }
    );

  }
  catch (error) {

    console.error(
      "ELVIN START ERROR",
      error
    );


    return jsonResponse(
      {
        error:
          error?.message ||
          String(error)
      },
      500
    );
  }
};

// Headers that let a server-side call pass Netlify site protection
// the same way the visitor's own request did.
export function forwardedAuth(request) {
  const headers = {};
  for (const name of ["cookie", "authorization"]) {
    const value = request.headers.get(name);
    if (value) headers[name] = value;
  }
  return headers;
}
