# Elvin app

AI-конструктор для меблевих технологів: фото ТЗ → деталі → 3D → код BAZIS.

Адреса: **https://ai.elvin.in.ua** (custom domain у Netlify; CNAME `ai` → проєкт `….netlify.app`).
Головний сайт — https://elvin.in.ua, CRM — https://crm.elvin.in.ua (обидва на сервері CRM, репозиторій accord-gf).


Структура:
- `index.html`, `ui/` — сайт і 3D;
- `engine/`, `rules/`, `ai/` — розрахунок, правила фабрики, схема відповіді AI;
- `netlify/functions/` — аналіз креслень:
  - `analyze-start` ставить завдання в Netlify Blobs;
  - `analyze-run-background` — Claude (`claude-opus-5-5`) читає фото (фонова функція, до 15 хв);
  - `analyze-status` віддає результат і розрахунок деталей.

У Netlify → Project configuration → Environment variables потрібна змінна:
`ANTHROPIC_API_KEY` — ключ Claude API (той самий, що на сервері accord-gf, або новий з console.anthropic.com).
`OPENAI_API_KEY` більше не використовується, його можна видалити з Netlify.

Тести: `npm test`.
