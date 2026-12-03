# Elvin app

Адреса: **https://ai.elvin.in.ua** (custom domain у Netlify; CNAME `ai` → проєкт `….netlify.app`).
Головний сайт — https://elvin.in.ua, CRM — https://crm.elvin.in.ua (обидва на сервері CRM, репозиторій accord-gf).

Чиста версія Elvin для GitHub + Netlify.

Структура:
- index.html
- netlify.toml
- netlify/functions/analyze.mjs

Після підключення репозиторію до Netlify додайте Environment Variable:
OPENAI_API_KEY
