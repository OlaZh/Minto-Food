# MintoFood — повний QA test plan перед наступним кроком roadmap

> **Версія:** 2.4
>
> **Оновлено:** 27.09.2026 — звірка статусів із кодом та наявними звітами; нових runtime/live-прогонів у цю дату не виконували.
>
> **Середовище:** поточні Supabase і Vercel використовуються як **pre-production**, оскільки реальних користувачів ще немає. Новий чистий production створюється перед soft launch; поточне середовище після цього стає staging.
>
> **Мета:** перевірити все, що вже позначено зробленим у Roadmap v2, і окремо зафіксувати блокери, які неможливо чесно закрити без зовнішніх акаунтів, рішень або виправлення коду.
>
> **Не входить у цей раунд:** опитування 10–15 осіб, покупка домену та реалізація ще не зроблених фаз.

> **Межі доказів:** дати й commits у журналі є частиною результату. PASS старого прогону не засвідчує останню версію чи нові міграції. Для «Збережених рецептів» від 24–25.09 є окремий [порядок запуску та перевірки](saved-recipes-release.md); підтвердження live rollout у документах немає. Позначення `production` в історичних записах може означати Vercel target поточного pre-production.

---

## 1. Правила виконання

Для кожного тесту використовувати один зі статусів:

- `PASS` — очікуваний результат підтверджено, є доказ;
- `PARTIAL` — підтверджено лише частину сценарію; межі покриття й неперевірені кроки записані, чекбокс залишається відкритим;
- `FAIL` — фактичний результат не відповідає очікуваному, створено issue;
- `BLOCKED` — тест неможливо виконати через відсутній сервіс, ключ, конфігурацію або відоме виправлення;
- `NOT RUN` — тест ще не запускався;
- `N/A` — пункт свідомо не застосовується, причина записана.
- `FIXED — LOCAL` / `FIXED — AWAITING RETEST` — виправлення є в коді; чекбокс тесту відкритий до потрібного повторного прогону. Історичне `FIXED` закриває пункт лише там, де в журналі є підтвердження повного результату.

Чекбокс закривається лише після підтвердження повного очікуваного результату й запису в журналі або погодженого `N/A`. `FAIL`, `BLOCKED` і `PARTIAL` залишаються відкритими, навіть якщо тест уже запускали; успіх спрощеного сценарію не закриває весь пункт. Для кожного запуску фіксувати:

- ID тесту;
- дату й тестувальника;
- URL середовища;
- Git commit/deployment ID;
- браузер, ОС і viewport;
- тестовий акаунт;
- expected vs actual;
- screenshot, console/network log, SQL або response body;
- issue ID для `FAIL`;
- виконаний cleanup.

### Журнал результатів

| Test ID | Status | Environment / commit | Actual result | Evidence / issue | Cleanup |
|---|---|---|---|---|---|
| _приклад: AUTH-01_ | _NOT RUN_ |  |  |  |  |
| QA22-AUTO (AUTO-01…08, SEC-01) | PASS | 08.09.2026, Codex; local Windows; `0218bb5` + local fixes | 68/68 наявних тестів, API/admin lint, root/admin build; CSP/theme 10/10. Sass та root lockfile вже встановлені. Admin build має warning про inferred workspace root | [Повний звіт](qa/phase22-2026-09-08/report.md) | Нові залежності не встановлювались |
| UI-01/02/06/08 (guest subset) | PASS — scoped | 08.09.2026, Codex; local HTTP; Chrome 152; `0218bb5` + local fixes | 17 сторінок × 2 теми × 6 ширин: 204/204 автоматичних початкових станів. Геометрія/тема/console/resources чисті; це не підтвердження всіх авторизованих станів чи повної accessibility | [JSON-докази](qa/phase22-2026-09-08/evidence.json), runs.matrix/breakpoints | Локальні сервери/Chrome завершено |
| QA22-FIX-01 (profile hidden) | FIXED — LOCAL | 08.09.2026, Codex; `0218bb5` + local CSS | До: 5 видимих секцій, 4 з hidden. Після CSS-фіксу видима 1, 4 приховані на всіх 12 комбінаціях теми/ширини | evidence.json: profileBefore → matrix/breakpoints | Deployment не виконувався |
| QA22-FIX-02 (UI-04 active header) | FIXED — LOCAL | 08.09.2026, Codex; `0218bb5` + local JS | href `/index.html` більше не порівнюється з `index.html` без нормалізації; активні пункти всіх 6 відповідних сторінок підтверджено браузером | [Історичний звіт](qa/phase22-2026-09-08/report.md), final matrix/breakpoints | Deployment не виконувався |
| UI-04/05/14 (interactions subset) | PASS — scoped | 08.09.2026, Codex; guest; Chrome 152; 1440/390; light/dark | Theme toggle, header login/close, burger/More Escape, footer accordion, terms back-to-top, offline/online banners працюють | evidence.json: runs.interactions; перелік перевірених дій у звіті | Серверних записів немає |
| UI-09 / QA22-01 | FAIL | 08.09.2026, Codex; index/terms × light/dark × 1440/390 | Модалка входу лишає фокус за собою, Esc її не закриває; відтворено 8/8 | [QA22-01 у звіті](qa/phase22-2026-09-08/report.md#qa22-01--клавіатура-в-модалці-входу-ui-09), evidence.json | Очікує рішення щодо keyboard behavior |
| QA22-01 (focus/Esc subset) | FIXED — LOCAL; PASS scoped | Локальні артефакти 22.09.2026, перевірені 27.09; commit у JSON не записаний | 8/8: `authFocusInside=true`, `authEscape=true`; виправлення є в поточному `js/auth.js`. Історичний FAIL вище закритий для цього підсценарію; повний UI-09 лишається відкритим | [Локальні джерела й межі доказу](#qa22-local-20260922) | Нового браузерного запуску немає |
| QA22-03 (recipe-not-found surface) | FIXED — LOCAL; visual review | Скриншоти й route report 22.09.2026, переглянуті 27.09; commit у JSON не записаний | 4/4 route cases без failures; в обох темах на desktop/mobile є окрема поверхня під текстом. `.rp-404` використовує `%glass-surface`; WCAG contrast не виміряний | [Перегляд локальних артефактів](#qa22-local-20260922) | Нового браузерного запуску немає |
| QA22-UI (guest matrix repeat) | PASS — scoped | Локальний JSON 22.09.2026, перевірений 27.09; commit у JSON не записаний | 68 початкових гостьових станів, 0 failed cases, 0 blocked cases; не прирівнювати до повного functional QA чи поточного deployment | [Локальний matrix report](#qa22-local-20260922) | Нового браузерного запуску немає |
| PROD-01/03/04 / QA22-02 | PARTIAL / FAIL resources | 08.09.2026, Codex; guest; Chrome 152; 1440/390; light/dark | Після завантаження products пошук `яблу` дав 5 карток; modal open/close працює. Три фото Storage повертають HTTP 400 + `Object not found` | [Звіт](qa/phase22-2026-09-08/report.md), runs.products, QA22-02 | Файли/дані Storage не змінювались |
| UI-15 (recipe rewrite subset) | PASS | 08.09.2026, Codex; local HTTP; `0218bb5`; Chrome 152 | `/recipe/nonexistent-slug`: 4/4 стани, 0 failed resources/CSP errors, правильна not-found сторінка | evidence.json: runs.recipeRoute | N/A |
| DEP-02 (repeat) | PASS | 08.09.2026, Codex; `https://minto-food-xv5f.vercel.app`; guest | `/dashboard` і `/moderation` без сесії → `307`, `Location: /login`; non-admin workflow цим не перевірявся | Read-only GET з redirect:manual | N/A |
| AUTH-01 | FAIL | 06.08.2026, Ola; local; `f2dfb3d` | Client-side JS блокує submit без consent, але серверної перевірки немає — прямий `POST /auth/v1/signup` до Supabase створить акаунт без consent | `js/auth.js:325-331` (signUp не передає consent), `js/auth.js:838-844` (лише client JS-перевірка); issue TBD | N/A |
| UI-04 (нотатка) | FAIL | 06.08.2026, Ola; local; `f2dfb3d` | Залогінений юзер, клік "умови" у футері → на `terms.html` header/nav виглядає як для гостя (сесія фактично жива, це UI-баг, не logout) | опис користувача; потрібен screenshot | N/A |
| AUTH-02 | PASS | 06.08.2026, Ola; local; `f2dfb3d` | Посилання на умови/приватність з форми реєстрації ведуть на `terms.html`/`privacy.html`, відкриваються коректно | візуальна перевірка | N/A |
| AUTH-03 | PASS | 06.08.2026, Ola; local; `f2dfb3d` | Повторна реєстрація з тим самим email показує плашку "email вже зареєстровано", другий акаунт не створюється | візуальна перевірка | N/A |
| AUTH-04 | FAIL | 06.08.2026, Ola; local; `f2dfb3d` | Пароль "111111111" (9 цифр, без букв/символів) прийнято без жодної помилки чи індикації сили пароля; реальна Supabase policy практично відсутня/мінімальна | реєстрація пройшла успішно з цим паролем | видалити тестовий акаунт зі слабким паролем |
| AUTH-05 | BLOCKED | 06.08.2026, Ola; local; `f2dfb3d` | Зареєстровано новий тестовий акаунт, лист підтвердження на пошту не прийшов | email confirmation provider не налаштований/не працює | N/A |
| UI (нотатка) | FAIL | 06.08.2026, Ola; local; `f2dfb3d` | Модалка "Відновлення пароля": текст підтвердження ("Лист надіслано...") зелений на зеленому фоні, нечитабельний | screenshot користувача | N/A |
| AUTH-06 | PARTIAL FAIL | 06.08.2026, Ola; local; `f2dfb3d` | Reset-флоу (лист → лінк → зміна пароля → старий пароль інвалідовано, новий працює) функціонально ОК; але password policy слабка: `123456` відхилено, `12345@` прийнято — лише "мін. 6 символів" | ручна перевірка обох значень + повторний логін старим/новим паролем | видалити тестовий пароль/акаунт |
| AUTH-07 | FAIL | 06.08.2026, Ola; local; `f2dfb3d` | Google OAuth вхід сам по собі працює; але Google-акаунт і email/password-акаунт з однаковим email НЕ зв'язані — вхід іншим методом для того ж email дає помилку "невірний email/пароль" | ручна перевірка обома напрямками (signup Google → email login; signup email → Google login) | N/A |
| AUTH-08 | PASS | 06.08.2026, Ola; local; `f2dfb3d` | Невірний пароль одразу показує локалізовану помилку "пароль або логін невірний"; повторні спроби не зависають, кнопка не блокується | кілька спроб поспіль перевірено вручну | N/A |
| AUTH-09 | FIXED (was CRITICAL) | 06.08.2026, Ola; local; `f2dfb3d`+fix | Було: після logout "Створити рецепт"/"Увійти" не реагували через 404 на транзитивній залежності esm.sh (`postgrest-js@2.112.2`) при плаваючому `@2` імпорті. Виправлено пінінгом версії `@supabase/supabase-js@2.105.4` у `js/supabaseClient.js:1` (та сама версія, що вже в `admin-app/package.json`). Повторна ручна перевірка: login→logout→login без помилок консолі, "Створити рецепт" відкриває модалку | до: `GET .../postgrest-js@2.112.2/... 404`; після: 0 помилок консолі, функціонал відновлено | N/A |
| AUTH-flow (нотатка) | PASS | 06.08.2026, Ola; `https://minto-food.vercel.app/`; `f2dfb3d`+fix | Гість заповнює форму рецепта → клік "Зберегти" відкриває login modal → у модалці обрано саме "Увійти через Google" (повний OAuth redirect на Google і назад) → рецепт автоматично зберігається ("Ваш рецепт збережено", потім "Збережено в «Для себе»") без втрати введених даних, попри повний redirect сторінки. Підтверджує, що draft переживає сесійне сховище (sessionStorage) через OAuth-redirect, не лише email/password. (На локальному Python static-сервері був `501` на `/api/save-recipe` — обмеження local test server, не Vercel.) | screenshots користувача з prod | N/A |
| AUTH-10 | FIXED | 06.08.2026, Ola; `https://minto-food.vercel.app/`; `f2dfb3d`+fix | Було: welcome screen показувався ДВІЧІ поспіль (до і після goal wizard) через race condition двох паралельних `SIGNED_IN` подій. Виправлено разом з AUTH-11/AUTH-12 через `_inFlight` lock у `js/onboarding.js:19-33` — `checkOnboarding()` тепер виконується не більше одного разу одночасно | 5 послідовних screenshots (симптом); фікс не переперевірений live | треба live-регрес на новому тестовому акаунті |
| CONSENT-01 (нотатка) | N/A | 06.08.2026, Ola; `https://minto-food.vercel.app/`; `f2dfb3d`+fix | Cookie banner не з'явився для нового логіну — очікувано: `minto_consent` в localStorage скоуплений на браузер, не на акаунт; та сама вкладка вже мала збережений consent з попереднього тесту. Не баг, а сподівана поведінка; окремо перевірити CONSENT-02…06 з чистим localStorage | user підтвердив: той самий браузер, localStorage не очищався | N/A |
| AUTH-12 | FIXED (was CRITICAL) | 07.08.2026, Ola; `https://minto-food.vercel.app/`; deployed fix | Goal wizard спершу не зберігав дані (порожній профіль); перший live-регрес одразу після деплою також показав порожній профіль (ймовірно застав старий/кешований код). Повторний live-регрес з чистим новим акаунтом (вік 48, зріст 160, вага 200, чоловік) підтвердив: дані коректно збереглись у `user_profiles`, Денна норма порахувалась (3816 ккал, Б286/Ж127/В382, вода 2.5л), стать "Чоловік" відображається правильно. Причина була та сама race condition, що AUTH-10/11 — `_inFlight` lock вирішив і цю проблему | screenshots wizard-форми і Профілю з ідентичними даними | N/A |
| PROFILE-02 (нотатка) | FIXED | 07.08.2026, Ola; `https://minto-food.vercel.app/`; deployed fix | Кнопка "Змінити" нікнейму в Профіль→Налаштування→Акаунт тепер працює коректно; повторна перевірка підтвердила, що зайнятий нікнейм неможливо використати повторно (validation працює) | live-регрес користувача | N/A |
| AUTH-14 | REMOVED BY DESIGN | 07.08.2026, Ola; `https://minto-food.vercel.app/` | Sample breakfast сіявся коректно технічно, але власниця продукту вирішила прибрати фічу — новий юзер бачив чужий/незрозумілий "готовий" запис одразу при вході замість чистого старту | user підтвердив: код видалено, `git status` чистий | N/A |
| AUTH-13 | PASS | 07.08.2026, Ola; `https://minto-food.vercel.app/` | На кроці "Яка твоя ціль?" натиснуто "Пропустити"; wizard закрився, профіль лишився порожнім (очікувано); перезавантаження сторінки НЕ запустило wizard знову | screenshot профілю з порожніми полями після skip + reload | N/A |
| AUTH-15 | PASS | 07.08.2026, Ola; `https://minto-food.vercel.app/` | "ПЕРШІ КРОКИ" checklist у сайдбарі профілю (4 пункти: Налаштувати ціль/Додати перший прийом їжі/Створити рецепт/Записувати воду 5 днів) показує реальний прогрес 1/4 — "Налаштувати ціль" закреслена коректно для акаунта, що щойно пройшов goal wizard. Початкове враження "неправильно закреслено" пояснювалось саме тим, що ціль дійсно вже була встановлена | screenshot checklist з профілю | N/A |
| AUTH-16 | BLOCKED | 07.08.2026, Ola; `https://minto-food.vercel.app/` | Жоден тестовий акаунт ще не назбирав кількаденний streak — activation milestone toast (поріг днів поспіль) фізично не міг спрацювати за один день тестування | немає придатного акаунта для тесту | N/A |
| BOOK-02 | PASS (fixed) | 08.08.2026, Ola; `https://minto-food.vercel.app/`; deployed fix | Для акаунта без книг перший створений рецепт автоматично створив головну книгу «Мої рецепти» і зберігся в неї; другий рецепт зберігся в ту саму книгу. Після створення другої книги й призначення її головною наступний рецепт зберігся саме в нову головну книгу. Тост у кожному випадку назвав фактичну книгу | live-перевірка і screenshots користувача | N/A |
| BOOK-06 | PARTIAL — synthetic CSS fixture | Звіт 08.09.2026, Claude; `https://minto-food.vercel.app/`; заявлений commit `0218bb5`. Перегляд покриття 14.09.2026, Codex | У попередньому звіті заявлено **18/18**: власний скрол спрощеної сітки, доступність і click 30-ї вставленої кнопки, wheel; світла тема, viewport 1440×900, 390×844, 1280×600. Реальні renderer/модалка та вибір обкладинки не викликаються. `window.scrollY` вимірюється лише при програмній зміні `grid.scrollTop`, тому body lock не доведено. Повторний браузерний результат під час перегляду не отримано: `ERR_MODULE_NOT_FOUND` для playwright-core | `scripts/book-06-cover-scroll-check.mjs`; [межі покриття й залишок](qa/book-06-07-review-2026-09-14.md). Заявлені скриншоти не знайдені в репо; попередні 18/18 незалежно не відтворено | За попереднім звітом: лише QA-вузли в пам'яті сторінки |
| BOOK-07 | PARTIAL — synthetic DOM/static smoke | Звіт 08.09.2026, Claude; `https://minto-food.vercel.app/`; заявлений commit `0218bb5`. Перегляд покриття 14.09.2026, Codex | У попередньому звіті заявлено **13/13**: 6 перевірок текстових шаблонів і 7 перевірок виклику/DOM. Штучні книги, optional recent і неактивний edit-вузол вставляються гостю; після виклику signOut перевіряється очищення. Отримання `SIGNED_OUT` окремо не перевіряється; regex не доводять обробку пізніх відповідей. Реальна сесія, відкриті модалки та зміна A → B не перевірені. Повторний браузерний результат не отримано через відсутній playwright-core | `scripts/book-07-logout-cleanup-check.mjs`; [межі покриття й залишок](qa/book-06-07-review-2026-09-14.md). Заявлений скриншот не знайдений у репо; попередні 13/13 незалежно не відтворено | За попереднім звітом: сесії не створювались, лише QA-вузли в пам'яті сторінки |
| RLS-01 | PASS | 08.08.2026, Codex; live Supabase/Vercel | User A створив private/draft і public/pending рецепти через `/api/save-recipe`; прямий SELECT під JWT User B повернув 0 рядків | `scripts/rls-round-c-check.mjs`; два однакові live-прогони | QA-рецепти видалені |
| RLS-02 | PASS | 08.08.2026, Codex; live Supabase | Прямі PATCH і DELETE рецепта User A під JWT User B повернули 0 змінених/видалених рядків; повторний SELECT User A підтвердив, що назва й сам рецепт не змінилися | live REST: foreign PATCH `200 []`, DELETE `200 []`, owner row intact | QA-рецепти видалені |
| RLS-03 | PASS | 08.08.2026, Codex; live Supabase | Спершу підтверджено, що User A бачить власні seed-записи; User B отримав 0 чужих рядків у всіх 10 перевірених таблицях: `meals`, `water`, `week_meals`, `weight_records`, `user_activities`, `user_streaks`, `shopping_lists`, `shopping_items`, `cookbooks`, `gdpr_requests` | посилений повторний прогін `scripts/rls-round-c-check.mjs` | створені прикладні QA-рядки видалені |
| RLS-04 | PASS | 08.08.2026, Codex; live Supabase | User B бачить один власний raw rating; User A й anon не бачать його; спроба User B вставити rating з `user_id` User A відхилена `403` | прямі REST-запити `recipe_ratings` | QA-rating видалений |
| RLS-05 | PASS | 08.08.2026, Codex; live Supabase | `get_recipe_rating_summaries` повернув агрегований rating/count для published recipe як anon і як authenticated, не розкривши raw voters | прямі anon/User A RPC-запити | QA-rating видалений після перевірки |
| RLS-06 | PASS (direct anon REST regression) | 10.08.2026, Claude; live Supabase; `2794b7a` | Прямий anon REST-регрес підтвердив фікс: `recipes` SELECT → `200`, `content-range=*/0`, 0 рядків, 0 невалідних; `status=eq.pending` → 0 рядків; `is_public=eq.false` → 0 рядків. Live sitemap віддає лише 3 статичні URL, жодного рецепта — узгоджено з порожнім каталогом | read-only anon probe (без мутацій); `curl /api/sitemap` → 3 `<loc>` | N/A |
| RLS-10 | PASS (direct anon REST regression) | 10.08.2026, Claude; live Supabase; `2794b7a` | anon не має write-доступу: INSERT/PATCH/DELETE на `recipes` → усі `401 42501 permission denied for table recipes`. Admin/GDPR RPC із коректними сигнатурами (`soft_delete_user`, `admin_search_users`, `override_image_flag`) → `401 permission denied for function`. Публічний шлях цілий: `get_recipe_rating_summaries` → `200`; прямий `recipe_ratings` → `401` (raw voters закриті). Примітка: `recipes` дає `200 []` (grant є, політика фільтрує), `recipe_ratings` дає `401` (grant відкликаний) — різні механізми, обидва прийнятні | read-only anon probe; UPDATE/DELETE скоуплені на `id=eq.-1`, реальні рядки не зачіпались | N/A |
| ADM-08 (pagination) | MERGED — LIVE REGRESSION BLOCKED (admin session) | 08.09.2026, Claude; admin Vercel; `0218bb5` | Код у `main` і на деплої: `PAGE_SIZE=100`, серверний `.range(from,to)` з `count:'exact'`, `totalPages`. Некоректний `?page=` захищений двічі — `Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1` (page.tsx:55-56) і redirect при `page > totalPages` (page.tsx:77-78). Live-перевірка UI неможлива без адмін-сесії: `/moderation` і `/moderation?page=abc` без сесії → `307 → /login` (очікувано) | `admin-app/src/app/(admin)/moderation/page.tsx:46,55-57,64-78,158`; live `curl /moderation` → `307` | потрібна адмін-сесія: 8 сторінок, перехід після схвалення останнього запису на сторінці, `?page=abc` і `?page=999` |
| MOD-01 (private guard) | MERGED — LIVE REGRESSION BLOCKED (admin session) | 08.09.2026, Claude; admin Vercel; `0218bb5` | Код у `main` і на деплої: guard `const canApprove = hasStaged \|\| recipe.is_public === true` (ModerationClient.tsx:97), кнопка approve рендериться лише під `{canApprove && ...}` (:174). Live-перевірка UI неможлива без адмін-сесії (`307 → /login`) | `admin-app/src/app/(admin)/moderation/ModerationClient.tsx:97,172-183`; `RecipeForm.tsx` | потрібна адмін-сесія: один із 15 blocker IDs — private pending → edit/add steps/public → save pending → approve |
| RLS-07 | PASS | 08.08.2026, Codex; live Supabase | Authenticated non-admin не зміг підробити moderation fields власного рецепта: trigger не зберіг атакуючі значення. Auth/anon insert у `image_moderation_log` відхилено `403/401`, anon PATCH чужого recipe не змінив рядок | прямі REST-запити recipes/image_moderation_log | QA-рецепти видалені |
| RLS-08 | PASS | 08.08.2026, Codex; live Supabase + local admin tests | Non-admin отримав 0 рядків `admin_actions`; `admin_search_users` відхилено `403`; `override_image_flag` відхилено як `not authorized`. Додатково повторно пройдено admin security suite `22/22` | `scripts/rls-round-c-check.mjs`; `admin-app: npm.cmd run test:security` | N/A |
| RLS-09 | PASS | 08.08.2026, Codex; live Supabase | anon виклик `soft_delete_user()` відхилено `401`; User B не зміг передати UUID User A (`Access denied`); власні UUID User A/User B прийняті `204` | прямі RPC-запити | обидва одноразові QA-акаунти поставлені на GDPR hard-delete через 30 днів; cleanup failures `0` |
| AUTH-11 | FIXED (was CRITICAL) | 06.08.2026, Ola; `https://minto-food.vercel.app/`; `f2dfb3d`+fix | Було: на повторному welcome-екрані (дублюючий показ через race condition, див. AUTH-10) кнопки "Пізніше"/"Залишити" не реагували, "Змінити зараз" зависав. Root cause: `checkOnboarding()` в `js/onboarding.js` не мала guard-у проти паралельних викликів — Supabase інколи емітить `SIGNED_IN` двічі поспіль, і два паралельні виклики перезаписували module-scoped `_suggested`/`_resolveFn`, тому кнопки резолвили не той Promise, на який чекав активний UI. Виправлено: доданий `_inFlight` lock (`js/onboarding.js:19-33`) — другий паралельний виклик тепер очікує на перший замість власного запуску | 3 послідовних screenshots (симптом); фікс не переперевірений live | треба live-регрес на новому тестовому акаунті |
| AUTO-01 | PASS | 05.08.2026, Codex; local Windows; `e102bf9` | API lint чистий | `npm.cmd run lint:api`: `no no-undef errors` | N/A |
| AUTO-02 | PASS | 05.08.2026, Codex; local Windows; `e102bf9` | 30/30 mock-тестів пройшли | `npm.cmd run test:save-recipe` | N/A |
| AUTO-03 | PASS | 05.08.2026, Codex; local Windows; `e102bf9` | 12/12 тестів пройшли | `npm.cmd run test:consent-gate` | N/A |
| AUTO-04 | PASS | 05.08.2026, Codex; local Windows; `e102bf9` | 22/22 security-тестів пройшли | `admin-app: npm.cmd run test:security` | N/A |
| AUTO-05 | PASS | 05.08.2026, Codex; local Windows; `e102bf9` | ESLint завершився без помилок | `admin-app: npm.cmd run lint` | N/A |
| AUTO-06 | PASS | 05.08.2026, Codex; local Windows; `e102bf9` | Next.js production build успішний; 24/24 static pages | `admin-app: npm.cmd run build` | Build artifacts у ignored `.next` |
| AUTO-07 | BLOCKED | 05.08.2026, Codex; local Windows; `e102bf9` | Root build не запускався: локальний Sass і root `package-lock.json` відсутні | `node_modules/sass/package.json=False`; `package-lock.json=False`; потрібне погоджене встановлення | N/A |
| AUTO-08 | BLOCKED | 05.08.2026, Codex; local Windows; `e102bf9` | CSP/theme check не завершився за 90 с | `node scripts/csp-theme-check.mjs`: timeout, exit `124` | Процес завершено таймаутом |
| AUTO-09 | PASS | 05.08.2026, Codex; local Windows; `e102bf9` | 17/17 page-файлів мають один канонічний `main.main`; зайвих shell-wrapper немає | `div.app-bg=0`, `div.app-shell=0`, main anomalies `0` | N/A |
| AUTO-11 | PASS | 05.08.2026, Codex; local Windows; `e102bf9` | Persona/interview script і всі release/migration/staging/PR artifacts на місці; застарілих шляхів у перевірених файлах не знайдено | `docs/customer-research.md`; `docs/migrations.md`; `docs/release-checklist.md`; `supabase/staging-sync.ps1`; PR template | N/A |
| AUTO-13 | PASS | 05.08.2026, Codex; local Windows; `e102bf9` | Env-файли не tracked; current tree, source maps, admin build і Git history не містять secret-shaped service/API credentials | Filename-only/redacted sweep; historical matches — publishable key або test placeholders | N/A |
| SEC-01 | PASS | 05.08.2026, Codex; local Windows; `e102bf9` | 4/4 fail-closed regression-тестів пройшли | `npm.cmd run test:gdpr-cron` | N/A |
| DEP-01 | PASS | 05.08.2026, Codex; `https://minto-food.vercel.app/`; `e102bf9` | Home повернув `200`, redirect відсутній | `curl` response headers, `QA_STATUS=200` | N/A |
| DEP-02 | PASS | 05.08.2026, Codex; admin Vercel; `e102bf9` | `/dashboard` без сесії повернув `307` на `/login` | `Location: /login` | N/A |
| DEP-03 | PASS | 05.08.2026, Codex; public Vercel; `e102bf9` | Усі заявлені public security headers присутні | HSTS; CSP; `nosniff`; `DENY`; `strict-origin-when-cross-origin` | N/A |
| DEP-04 | PASS | 05.08.2026, Codex; admin Vercel; `e102bf9` | Усі заявлені admin security headers присутні на redirect response | HSTS; `nosniff`; `DENY`; Referrer-Policy; `noindex, nofollow` | N/A |
| DEP-05 | PASS | 05.08.2026, Codex; public Vercel; `e102bf9` | `script-src` без `'unsafe-inline'`; Supabase Realtime, PostHog і Sentry origins дозволені | Live `Content-Security-Policy` header | N/A |
| DEP-06 | PASS | 05.08.2026, Codex; public Vercel; `e102bf9` | GDPR export без Bearer повернув `401` | `{"error":"Unauthorized"}` | N/A |
| DEP-07 | PASS | 05.08.2026, Codex; public Vercel; `e102bf9` | POST без Bearer → `401`; з invalid JWT → `401`; GET → `405` | Response bodies: `Unauthorized`, `Invalid token`, `Method not allowed` | N/A |
| DEP-08 | PASS | 08.08.2026, Ola; `https://minto-food.vercel.app/`; `0b0da5f` | Service-role key відсутній у клієнті. Завантажено 67 live-файлів (усі tracked `js/*.js` + `*.html`) з prod і просканованo: 0 JWT-shaped токенів (`eyJ…eyJ…`), 0 входжень `service_role`/`SERVICE_ROLE`/`sb_secret_`/`CRON_SECRET`. У клієнті лише publishable key `sb_publishable_…` (`js/supabaseClient.js:4`) — за призначенням. `sourceMappingURL` у live JS відсутній; `css/main.css.map` віддається `200`, але це SCSS-мапа без секретів. `.env`/`.env.*` не tracked (`git ls-files` порожній) | live sweep 67 файлів; `js/supabaseClient.js:4`; `git ls-files \| grep .env` = порожньо | N/A |
| DEP-09 | PASS | 09.08.2026, Codex; live production | Токени передаються hidden inputs у тілі POST-форми, не через URL/query/hash. Пов'язаний CSP-дефект DEP-09a виправлено окремо | code review; live CSP header | N/A |
| DEP-09a | FIXED (live CSP) | 09.08.2026, Codex; `https://minto-food.vercel.app/`; deployment `dpl_CY67rPbPUFdzr9FHzGEgooUG7UiL` | До `form-action` додано точний admin-origin `https://minto-food-xv5f.vercel.app`. Production deployment успішний, live CSP містить дозволений origin. Ручний вхід адмін-акаунтом ще не повторювався | `vercel.json:36`; live `HEAD /` → `200`; live CSP match → `true` | N/A |
| DEP-10 | PASS | 09.08.2026, Codex; `https://minto-food.vercel.app/`; deployment `dpl_CY67rPbPUFdzr9FHzGEgooUG7UiL` | `CRON_SECRET` додано у Vercel Production як Sensitive env var. Запит без Bearer тепер повертає очікуваний `401` замість `500` | live `GET /api/cron/gdpr-hard-delete` без Authorization → `401` | N/A |
| DEP-11 | PASS | 09.08.2026, Codex; `https://minto-food.vercel.app/`; deployment `dpl_CY67rPbPUFdzr9FHzGEgooUG7UiL` | Запит із неправильним Bearer повертає очікуваний `401`; handler не переходить до Supabase-операцій | live GET з `Bearer wrong-secret-qa-test` → `401` | N/A |
| DEP-12 | READY — NOT RUN | 09.08.2026, Codex; production | Блокер відсутнього `CRON_SECRET` усунуто. Авторизований запуск навмисно не виконано без preflight кількості акаунтів із простроченим `deletion_scheduled_for`, оскільки endpoint виконує незворотне hard-delete | потрібен read-only Supabase preflight перед запуском | N/A |

---

### QA22-LOCAL-20260922

27.09.2026 переглянуто наявні локальні артефакти в `node_modules/.cache/phase22-ui/`; нового браузерного прогону не виконували. 28.09.2026 за вказівкою власниці скриншоти перевірок і тимчасові профілі Chrome видалено; початкові JSON-звіти збережено.

- `2026-09-22T10-53-38-274Z/report.json`: 8/8 focus/Esc cases, `authFocusInside=true`, `authEscape=true`. Це не перевірка всіх Tab/Shift+Tab, повернення фокусу чи вкладених модалок.
- `2026-09-22T10-55-19-743Z/report.json`: 4/4 recipe-route cases без failures; під час перегляду 27.09 на чотирьох скриншотах текст мав окрему поверхню у двох темах на desktop/mobile. Контраст чисельно не виміряний.
- `2026-09-22T10-55-42-954Z/report.json`: 68 початкових гостьових станів, 0 failed/blocked cases.

Виправлення є в `js/auth.js` та `.rp-404` у `scss/pages/_recipe.scss`. Початкові звіти не містять Git commit/deployment, тому це історичні локальні підтвердження, а не PASS поточного live-сайту. QA22-02 та повний UI-09 лишаються відкритими. Кеш може бути очищений; повторний прогін тоді потребуватиме нових доказів.

---

## 2. Тестові акаунти й дані

Потрібно чотири окремі акаунти:

| Акаунт | Роль |
|---|---|
| **User A** | автор рецептів; меню, вода, вага, активність, книги та список покупок |
| **User B** | перевірка RLS, рейтингів та ізоляції даних User A |
| **Admin** | окремий admin; не використовувати для RLS-тестів звичайного користувача |
| **Delete User** | лише GDPR soft/hard delete в самому кінці |

Використовувати префікс `QA-YYYYMMDD-` у назвах рецептів, книг та інших тестових записів. Паролі, access/refresh tokens, service-role key, API keys і `CRON_SECRET` не додавати в документ, Git, screenshots або issue.

### Обов'язкові передумови

- [ ] **PRE-01:** записати public URL, admin URL, Git commit і deployment ID.
- [ ] **PRE-02:** підтвердити, що в середовищі немає реальних користувачів/production-даних.
- [ ] **PRE-03:** підтвердити застосування останніх міграцій, включно з `20260724_1000`, `20260726_1000`, `20260729_1000`, `20260729_1100`.
- [ ] **PRE-04:** на живій БД підтвердити тип `recipe_pending_updates.recipe_id = integer`.
- [ ] **PRE-05:** перевірити EXECUTE grants для `check_rate_limit`, `stage_recipe_update`, `reserve_moderation_slot`, `finalize_moderation_slot`, `apply_pending_update`, `discard_pending_update`.
- [ ] **PRE-06:** записати стан інтеграцій без значень секретів: PostHog, Sentry, Sightengine, Google OAuth, email confirmation/reset, `CRON_SECRET`.
- [ ] **PRE-07:** перед destructive round зробити доступний backup/snapshot або письмово зафіксувати, що всі дані середовища disposable.

---

## 3. Автоматичні й статичні gates

### Автоматичні gates з наявними результатами (останній спільний прогін — 08.09.2026)

- [x] **AUTO-01:** `npm run lint:api` — API ESLint gate чистий (`no-undef`; warnings `no-unused-vars` не є повним lint усього репозиторію).
- [x] **AUTO-02:** `npm run test:save-recipe` — 30/30 mock-тестів.
- [x] **AUTO-03:** `npm run test:consent-gate` — 12/12 тестів.
- [x] **AUTO-04:** `admin-app: npm run test:security` — 22/22 тестів.
- [x] **AUTO-05:** `admin-app: npm run lint` — чисто.
- [x] **AUTO-06:** `admin-app: npm run build` — production build успішний.

### Додаткові gates: підтверджені результати та відкриті перевірки

- [x] **AUTO-07:** PASS 08.09.2026 — root `npm run build` успішний, HTML `0 updated`; зміна expanded CSS на compressed відповідає команді build, інших неочікуваних змін немає.

  Старий блокер усунутий: Sass і root `package-lock.json` уже наявні. Є non-blocking deprecation warnings; у локальному diff лишено expanded CSS після `npm run build:css`.

- [x] **AUTO-08:** PASS 08.09.2026 — `node scripts/csp-theme-check.mjs` завершується, 10/10 сторінок, 0 CSP violations.

  У поточній пісочниці Chrome не відкрив CDP port; поза нею той самий скрипт пройшов. Причину історичного зависання 01.08.2026 цим не доведено.
- [x] **AUTO-09:** статично 0 `div.app-bg`, 0 `div.app-shell`, немає вкладених `<main>`, усі page-файли мають канонічний `main.main`.
- [ ] **AUTO-10:** кожна активна migration має коректний rollback або документовану причину його відсутності; naming convention відповідає `YYYYMMDD_HHMM_description.sql`.
- [x] **AUTO-11:** `docs/customer-research.md` містить target persona й актуальний interview script; `docs/migrations.md`, `docs/release-checklist.md`, staging sync script і PR template існують та не містять застарілих шляхів.
- [ ] **AUTO-12:** live schema підтверджує розділення `profiles` (auth/admin) і `user_profiles` (health); видалені legacy tables (`old_products`, `recipetest`, `cookbook_notes`, `cookbook_notebooks`, `shopping_list`, `meals_backup_before_streaks`, `product_similar`) справді відсутні.
- [x] **AUTO-13:** `.env`, `.env.*` (крім `.env.example`) не tracked; secret sweep client bundle/source maps і доступної Git history не знаходить реальних service-role/API secrets.

---

## 4. Round A — deployment, headers і базова безпека

Відомі read-only smoke results від 01.08.2026: public home `200`; admin `/` і `/dashboard` без сесії `307 → /login`; sitemap `200`; anon GDPR export `401`; `GET /api/save-recipe` `405`; public/admin security headers присутні.

- [x] **DEP-01:** public home повертає `200`, немає redirect loop.
- [x] **DEP-02:** admin protected route без сесії редіректить на `/login`.
- [x] **DEP-03:** public headers: HSTS, CSP, `nosniff`, `DENY`, Referrer-Policy.
- [x] **DEP-04:** admin headers: HSTS, `nosniff`, `DENY`, Referrer-Policy, `X-Robots-Tag: noindex, nofollow`.
- [x] **DEP-05:** public CSP не містить `script-src 'unsafe-inline'`; дозволені Supabase Realtime, PostHog і Sentry origins відповідають коду.
- [x] **DEP-06:** `GET /api/gdpr-export` без Bearer → `401`.
- [x] **DEP-07:** `POST /api/save-recipe` без Bearer/з невалідним JWT → `401`; неправильний HTTP method → `405`.
- [x] **DEP-08:** PASS — service-role key відсутній у client JS, HTML і source maps. Live sweep 67 файлів з prod: 0 JWT-shaped токенів, 0 `service_role`/`CRON_SECRET`. У клієнті тільки publishable key, `.env*` не tracked.
- [x] **DEP-09:** PASS — токени передаються POST-формою (hidden inputs), не через URL/hash; сервер читає їх з body. 0 збігів `access_token=`/`#access_token` у клієнтському коді.
- [x] **DEP-09a:** FIXED — admin-origin додано до `form-action`; production deployment успішний, live CSP містить дозвіл. Ручний auth-flow ще потрібно повторити адмін-акаунтом.

### Cron fail-closed

- [x] **SEC-01:** handler повертає `500` без `CRON_SECRET` і `401` без правильного Bearer до будь-якого Supabase-запиту; regression-тест `npm run test:gdpr-cron` додано 01.08.2026.
- [x] **DEP-10:** PASS — `CRON_SECRET` додано як Sensitive Production env; live cron без Bearer повертає `401`.
- [x] **DEP-11:** PASS — live cron із неправильним Bearer повертає `401`.
- [x] **DEP-12:** PASS для чотирьох погоджених тестових акаунтів, 06.10.2026. Після read-only preflight користувачка запустила cron у Vercel; фінальний запуск о 15:19 Europe/Warsaw — HTTP 200 і чотири `deleted user` без помилок у наданих логах.

---

## 5. Round B — Auth, onboarding і сесія

- [ ] **AUTH-01:** FAIL — signup submit disabled без age/terms checkbox (client-side OK), але примусовий submit (напряму до Supabase Auth API) НЕ відхиляється сервером; signup consent не зберігається. Це окремо від cookie consent у `profiles.consent_*`.
- [x] **AUTH-02:** consent text веде на `terms.html` і `privacy.html`.
- [x] **AUTH-03:** signup із валідними даними; зайнятий email не створює другий акаунт і не розкриває зайвих даних.
- [ ] **AUTH-04:** FAIL за прогоном 06.08 — пароль "111111111" (9 цифр) пройшов без попередження. Поточну policy в Supabase та повторний результат ще не підтверджено.
- [ ] **AUTH-05:** BLOCKED — у прогоні 06.08 лист підтвердження не прийшов; поточну конфігурацію й доставку потрібно перевірити, причина не доведена лише відсутністю листа.
- [ ] **AUTH-06:** PARTIAL FAIL — reset-флоу працює (лист/лінк/новий пароль/старий інвалідовано), але password policy не пройшла тодішній сценарій (AUTH-04); потрібен повторний результат.
- [ ] **AUTH-07:** FAIL за прогоном 06.08 — Google OAuth працював, але вхід іншим методом для того самого email давав помилку. Перевірити поточну поведінку identities; причину та потрібне виправлення не вважати встановленими лише за UI-помилкою.
- [x] **AUTH-08:** невірний пароль показує локалізовану помилку без завислого loading state.
- [x] **AUTH-09:** FIXED — logout очищає session UI, захищена дія знову відкриває login modal. Був CRITICAL bug (esm.sh 404 на плаваючій версії `@2`), виправлено пінінгом `@supabase/supabase-js@2.105.4`.
- [ ] **AUTH-10:** FIXED — AWAITING RETEST — welcome screen показувався ДВІЧІ через race condition двох паралельних SIGNED_IN подій; виправлено `_inFlight` lock у `checkOnboarding()`. Потребує live-регресу.
- [ ] **AUTH-11:** FIXED — AWAITING RETEST (was CRITICAL) — завислі кнопки були симптомом того самого race condition, що AUTH-10; виправлено тим самим `_inFlight` lock-ом. Потребує live-регресу.
- [x] **AUTH-12:** FIXED (was CRITICAL) — goal wizard коректно зберігає дані й перераховує норму в `user_profiles`; підтверджено live-регресом з новим акаунтом.
- [x] **AUTH-13:** skip wizard записує `goal_wizard_skipped`; повторний reload не запускає wizard безумовно.
- [x] **AUTH-14:** REMOVED BY DESIGN — sample breakfast функціонально сіявся коректно (лише для порожнього meals), але власниця продукту визнала UX недоречним (новий юзер бачить чужі "готові" дані одразу при вході) і прибрала фічу з коду. Більше не застосовується.
- [x] **AUTH-15:** onboarding checklist показує фактичні milestones (перевірено 1/4 прогрес коректно відображає реальний стан акаунта).
- [ ] **AUTH-16:** BLOCKED у прогоні 07.08 — тестові акаунти не мали кількаденного streak. Нового результату з потрібними передумовами немає.

---

## 6. Round C — RLS та ізоляція User A/User B/anon

Перевіряти не лише відсутність UI-кнопки, а й прямий Supabase REST/RPC/mutation під відповідним JWT.

> **Історія:** 08.08.2026 виконано 9/9 тодішніх тестів — 8 PASS, 1 CRITICAL FAIL (`RLS-06`). **Регрес 10.08.2026 закрив RLS-06 та доданий RLS-10** у межах прямих anon REST/RPC-перевірок; RLS-01…10 мають PASS у журналі. Це не покриває наступні міграції, зокрема приватні джерела saved-рецептів.

- [x] **RLS-01 — PASS:** User B не бачить private/draft/pending recipe User A.
- [x] **RLS-02 — PASS:** User B не може update/delete recipe User A навіть прямим запитом.
- [x] **RLS-03 — PASS:** User B не бачить meals, water, week meals, weight, activities, streaks, shopping data, cookbooks і GDPR requests User A.
- [x] **RLS-04 — PASS:** User B бачить лише власні raw `recipe_ratings`; ідентичність інших voters не витікає.
- [x] **RLS-05 — PASS:** агрегований rating/count published recipe доступний User B та anon через `get_recipe_rating_summaries`.
- [x] **RLS-06 — PASS:** прямий anon REST-регрес 10.08.2026 підтвердив порожній public каталог (0 рядків, 0 pending, 0 private) і sitemap без рецептів.
- [x] **RLS-07 — PASS:** anon/authenticated не можуть напряму писати moderation columns або `image_moderation_log`.
- [x] **RLS-08 — PASS:** non-admin не читає admin-only tables/RPC і не виконує admin server actions.
- [x] **RLS-09 — PASS:** `soft_delete_user()` відхиляє anon і чужий UUID; власний UUID допускається лише для authenticated user.
- [x] **RLS-10 — PASS:** прямий anon REST-регрес 10.08.2026 — усі anon write-спроби `401 42501`; admin/GDPR RPC `401`; публічний rating RPC `200`.

---

## 7. Round D — меню на день і тиждень

- [ ] **DAY-01:** day pills вибирають правильну дату; дані не змішуються між днями.
- [ ] **DAY-02:** accordion meals відкривається/закривається без втрати стану.
- [ ] **DAY-03:** додати, відредагувати й видалити meal; totals оновлюються без reload.
- [ ] **DAY-04:** water add/remove; capsule/progress і persisted value синхронні.
- [ ] **DAY-05:** calorie ring, protein/fat/carbs bars і totals відповідають даним БД.
- [ ] **DAY-06:** copy/paste/clear day; confirm і empty state коректні.
- [ ] **DAY-07:** streak оновлюється після meal, profile показує current і longest streak.
- [ ] **DAY-08:** day layout — 4-column desktop і 1-column mobile без overflow.
- [ ] **WEEK-01:** matrix days × meals і колонка totals відповідають даним.
- [ ] **WEEK-02:** copy/paste/clear week; операція не зачіпає інший тиждень.
- [ ] **WEEK-03:** mobile accordion і “Весь тиждень” grid показують правильні meal indicators.

---

## 8. Round E — recipes, visibility, ratings і public flow

### Private/public CRUD і каталог

- [ ] **REC-01:** private recipe default; мінімальний/чернетковий контент дозволено.
- [ ] **REC-02:** public submit вимагає назву + ingredients або steps і стає `pending`.
- [ ] **REC-03:** server-side validation також відхиляє невалідний public payload, незалежно від client validation.
- [ ] **REC-04:** власні cards мають правильні lock/globe/status badges.
- [ ] **REC-05:** own filters Усі/Приватні/Публічні/На модерації дають правильні набори.
- [ ] **REC-06:** “Зробити публічним” для private recipe валідовує дані й переводить у `pending`.
- [ ] **REC-07:** “Твої рецепти” та “Загальна база” не змішують private content.
- [ ] **REC-08:** search показує окремі counts “Мої/Загальні”, “Показати всі” працює.
- [ ] **REC-09:** filter chips, sort і empty/error/skeleton states коректні.
- [ ] **REC-10:** “Нові рецепти” drawer показує заявлений період/сортування і не ламається без фото.
- [ ] **REC-11:** delete own recipe видаляє його з UI/DB та не зачіпає чужі recipes.

### Photo й API validation

- [ ] **IMG-01:** валідне нове фото проходить через `/api/save-recipe`, а сервер сам визначає, що фото нове.
- [ ] **IMG-02:** unchanged photo при edit не викликає provider повторно.
- [ ] **IMG-03:** invalid data URI, короткий base64, junk string, неправильний тип і oversized image відхиляються; recipe не записується частково.
- [ ] **IMG-04:** private recipe з flagged photo не може бути опублікований admin дією.
- [ ] **IMG-05:** audit row створюється/фіналізується без витоку raw secrets.
- **BLOCKED-IMG-01:** без Sightengine keys stub повертає `score:0`; реальну NSFW-класифікацію не можна вважати перевіреною. Mock branches уже покриті AUTO-02.
- [ ] **IMG-06:** окремо перевірити provider-quota path: після moderation limit фото не йде provider, recipe потрапляє в manual queue як `rate_limited`. Не називати це NSFW detection.
- [ ] **IMG-07:** boundary: score `0.79` не flagged, `0.80` flagged (`>= IMAGE_NSFW_THRESHOLD`); виконати через provider test mode або контрольований mock.
- [ ] **IMG-08:** admin override/clear flag та reject image змінюють правильне live/staged photo, пишуть audit і не залишають recipe назавжди в черзі.

### Публікація, рейтинг і staged update — виконувати саме в цьому порядку

- [ ] **FLOW-01:** User A створює public recipe → `pending`; він відсутній у anon/public listing.
- [ ] **FLOW-02:** Admin approve → `published`; recipe з'являється у public listing і `/recipe/{slug}`.
- [ ] **FLOW-03:** User B ставить rating 1–5; AVG/count оновлюються.
- [ ] **FLOW-04:** User B змінює rating; upsert не додає другий vote, count лишається 1.
- [ ] **FLOW-05:** User A не може оцінити власний recipe.
- [ ] **FLOW-06:** User A редагує published recipe (text-only) → live version не змінюється до review, `has_pending_update=true`.
- [ ] **FLOW-07:** Admin apply → усі staged text fields атомарно переходять у live, pending очищено.
- [ ] **FLOW-08:** User A робить другий staged edit із photo; admin бачить саме staged image.
- [ ] **FLOW-09:** Admin discard → live recipe/photo лишається попереднім, staged і score/time очищені.
- [ ] **FLOW-10:** published → private стає `draft` і зникає з public listing; apply staged не може зробити private recipe public.
- [ ] **FLOW-11:** паралельний staged edit під час apply/discard не губиться; перевірено lock/snapshot semantics на живій БД.

---

## 9. Round F — product guide, shopping, cookbook і profile

### Product guide

> **Частково підтверджено 08.09.2026:** дані `products` завантажились, пошук `яблу` дав 5 карток, модалка відкривалась/закривалась у двох темах на desktop/mobile. Три фото відсутні у Storage (QA22-02). Це замінює липневу примітку про нуль завантажених продуктів, але не закриває всі сценарії нижче. [Докази](qa/phase22-2026-09-08/report.md).

- [ ] **PROD-01:** cards, basic search і filters повертають правильні результати.
- [ ] **PROD-02:** advanced filters комбінуються і коректно очищаються.
- [ ] **PROD-03:** product details modal показує правильні nutrition/details; image fallback не дає 404.
- [ ] **PROD-04:** mobile 2-column layout, modal close/focus і long names без overflow.

### Shopping і shared list

- [ ] **SHOP-01:** quick add і manual add створюють item у правильній категорії.
- [ ] **SHOP-02:** checkbox/progress/grouping синхронізуються після reload.
- [ ] **SHOP-03:** clear має confirmation; print layout придатний до друку.
- [ ] **SHOP-04:** share створює/відкриває shared list без розкриття інших user data.
- [ ] **SHOP-05:** realtime update між двома сесіями працює; reconnect не дублює items.

### Cookbook

- [ ] **BOOK-01:** PARTIAL PASS — створення, редагування і призначення головної книги підтверджені; видалення книги та повний empty-state сценарій ще не перевірені.
- [x] **BOOK-02:** PASS — перший рецепт автоматично створює «Мої рецепти»; наступні йдуть у поточну головну книгу; тост показує її назву; неправильних дублів книг не виявлено.
- [ ] **BOOK-03:** cards, recent list і book modal відповідають БД.
- [ ] **BOOK-04:** notes/stickers save, reload і error feedback.
- [ ] **BOOK-05:** mobile layout не має overflow.
- [ ] **BOOK-06:** PARTIAL — заявлені 18/18 від 08.09 стосуються спрощеної CSS-модалки. Залишилось: відкрити реальну edit-модалку, доскролити до останньої обкладинки, перевірити вибір/збереження та body lock під час wheel/touch, зокрема на межі скролу; перевірити обидві теми. [Перегляд 14.09.2026](qa/book-06-07-review-2026-09-14.md).
- [ ] **BOOK-07:** PARTIAL — заявлені 13/13 від 08.09 стосуються regex і штучного DOM гостя. Залишилось: logout справжньої сесії з відкритою книгою/edit-модалкою, пізні відповіді books/recent/book recipes після logout і швидка зміна A → B без повернення даних A. [Перегляд 14.09.2026](qa/book-06-07-review-2026-09-14.md).

### Profile і health data

- [ ] **PROFILE-01:** sidebar/tabs: Мої дані, Контроль ваги, Активність, Статистика, Налаштування.
- [ ] **PROFILE-02:** nickname/body/goal data save і reload; invalid values відхиляються.
- [ ] **PROFILE-03:** BMI/unsafe weight goal warning з'являється на заявлених порогах.
- [ ] **PROFILE-04:** weight record CRUD і charts/statistics відповідають записам.
- [ ] **PROFILE-05:** activity CRUD; steps/distance/energy totals коректні.
- [ ] **PROFILE-06:** current/longest streak у profile відповідає day menu.
- [ ] **PROFILE-07:** усі async actions мають spinner/progress/toast/error feedback.
- [ ] **PROFILE-08:** FIXED — LOCAL (08.09.2026, QA22-FIX-01): приховування tab sections до auth підтверджено на 12 комбінаціях теми/ширини. Deployment і live-регрес не підтверджені; чекбокс відкритий до перевірки deployed версії.

### Scanner/corrections

- [ ] **SCAN-01:** barcode/OpenFoodFacts success, not-found і network-error paths.
- [ ] **SCAN-02:** product name correction та nutrition correction зберігаються і потрапляють у відповідну admin queue.
- [ ] **SCAN-03:** scanner/correction loading та error feedback не зависають.

---

## 10. Round G — admin-app і moderation

### Access, transfer і layout

- [ ] **ADM-01:** anon protected route → `/login`; non-admin → `/unauthorized`; admin має доступ до dashboard/reports/users.
- [ ] **ADM-02:** “Відкрити адмінку” з main site завершується на `/dashboard`; access/refresh tokens відсутні в URL, history і copied link.
- [ ] **ADM-03:** unexpected-origin transfer message і payload без tokens відхиляються.
- [ ] **ADM-04:** sidebar active state, “На сайт” і mobile navigation доступні; nav не перекриває content.
- [ ] **ADM-05:** safe forced server-action failure показує error toast, а не silent refresh.

### Dashboard, search і CRUD sections

- [ ] **ADM-06:** top stats pills відповідають даним; “Активних (7д)” рахує unique users, не meal rows.
- [ ] **ADM-07:** reports: grouping, drawer, filters, bulk actions і resolution reasons.
- [ ] **ADM-08:** moderation queue: new/public/pending/flagged/staged items, inline edit, auto-flag badges тексту/посилань/фото і author mini-history. Денний поріг кількості рецептів не є чинною логікою; кількість в історії автора не створює auto-flag. Пагінація по 100, загальний count і guard некоректного `?page=` підтверджені в задеплоєному коді 08.09.2026; live regression на черзі понад 100 потребує адмін-сесії.
- [ ] **ADM-09:** recipes search знаходить `name_ua`, `name_en`, `name_pl`; status/search state не губиться між tabs.
- [ ] **ADM-10:** products: approve, duplicate detection/merge, pagination після filtering, clear search.
- [ ] **ADM-11:** users: local/global search, pagination, admin toggle, ban/unban, shadow ban.
- [ ] **ADM-12:** authors/tags/catalog/archive/corrections/scanned-products/unmatched sections відкриваються й виконують основні CRUD/review actions.
- [ ] **ADM-13:** feature flags toggle без deploy; cache/rollout змінюється лише після заявленого TTL або refresh path.
- [ ] **ADM-14:** усі admin sections — light/dark × desktop/mobile; таблиці, drawers, sidebar і action menus не мають overflow або недоступних controls.
- [ ] **ADM-15:** прямі anon/non-admin запити до кожної admin table/RPC повертають `401/403` або 0 rows згідно з контрактом; UI redirect не вважається доказом RLS.

### Moderation semantics і regressions

- [ ] **MOD-01:** approve/reject public recipe; private recipe approve заблокований. Guard `canApprove = hasStaged || is_public === true` підтверджений у задеплоєному коді 08.09.2026; live regression потребує адмін-сесії.
- [ ] **MOD-02:** delete recipe from report також закриває pending report.
- [ ] **MOD-03:** ban ставить `is_banned=true`, published recipes → draft, pending reports resolved. За поточним кодом login користувача не блокується — іншу семантику треба окремо погодити.
- [ ] **MOD-04:** unban знімає flag, але не републікує recipes автоматично.
- [ ] **MOD-05:** shadow ban: новий public submission автора залишається draft; existing content не змінюється без окремої дії.
- [ ] **MOD-06:** strike 2 → freeze window; strike 3 → ban і hide published recipes.
- [ ] **MOD-07:** Undo доступний 5 секунд і відновлює саме останню підтриману дію.
- [ ] **MOD-08:** self-demotion admin заблокована; demotion останнього admin заблокована.
- [ ] **MOD-09:** “Переглянути як користувач” відкриває правильний public content без підміни auth context.
- [ ] **MOD-10:** кожна admin mutation пише очікуваний `admin_actions` audit row без секретів.
- [ ] **MOD-11:** inappropriate-text і suspicious-link flags з'являються для public moderation/reports; private recipe не auto-flagged лише через приватний імпорт або зовнішнє посилання.

---

## 11. Round H — GDPR, consent і legal

### GDPR export — поточний контракт

- [ ] **GDPR-01:** download має ім'я `mintofood-export-XXXXXXXX.json`, `Content-Type: application/json`, `Cache-Control: no-store`.
- [ ] **GDPR-02:** export містить `exported_at`, `user_id`, `email`, `profile`, `health_profile`, `recipes`, `cookbooks`, `meals`, `water`, `week_meals`, `weight_records`, `activities`, `streaks`, `shopping_lists`, `shopping_items`, `gdpr_requests`, `scanned_product_corrections`, `scanned_product_name_corrections`, `recipe_pending_updates`, `recipe_reports`, `recipe_ratings`, `api_rate_limits`, `cookbook_recipes`, `recipe_ingredients_raw`, `image_moderation_log`, `admin_actions`, `recipe_sources`.
- [ ] **GDPR-03:** у `gdpr_requests` створено `type='export'`, `status='completed'`; failed export не повертає частковий JSON як success.

### GDPR export — блокери до повного PASS

- **BLOCKED-GDPR-01 — FIXED LOCAL, 06.10.2026:** після погодження користувачкою `gdpr-export.js` додає секції `recipe_ratings` і `api_rate_limits`, обидві з фільтром `user_id` власника перевіреного токена. `node --no-warnings --test scripts/gdpr-export-check.mjs` — 5/5 PASS: власник, відхилення відсутнього/невалідного токена та відмова від часткового експорту при помилці кожної нової таблиці. Запити Supabase імітовані; deployment і GDPR-04 на реальних рядках ще не підтверджені.
- **DECISION-GDPR-01 — EXPORT APPROVED / FIXED LOCAL, 06.10.2026:** користувачка погодила включення власних архівних рецептів, зв'язків власних книг (`cookbook_recipes`: `cookbook_id`, `recipe_id`), рядків `recipe_ingredients_raw` власних рецептів і метаданих власних `recipe_sources` (`id`, `recipe_id`, `source_url`, `files`, `cover_path`, `created_at`, `retired_at`). Секція `recipes` більше не відсіює `deleted_at != null`. Файли Storage не завантажуються й signed URL не створюються.
  - `image_moderation_log`: фільтр власного `user_id`; тільки `id`, `recipe_id`, `provider`, `nsfw_score`, `decision`, `overridden_at`, `created_at`, без `raw` та `overridden_by`.
  - `admin_actions`: тільки дії з `target_table=profiles` і `target_id` власника або `target_table=recipes` і ID власних рецептів. Поля: `id`, `target_table`, `target_id`, `action_type`, `created_at`; без `admin_id` та `payload`. Дії щодо остаточно видалених рецептів, власність яких уже не можна встановити з `recipes`, цей контракт не охоплює.
  - `node --no-warnings --test scripts/gdpr-export-check.mjs` — 12/12 PASS з імітацією Supabase: власність зв'язків, архів, виключення службових полів, порожні колекції, auth і відмова від часткового експорту при помилці нових таблиць.
  - **Відкрито:** чинна схема `recipe_ingredients_raw`/`cookbook_recipes` не звірена live (підключення для schema-запиту недоступне); deployment, GDPR-04, експорт самих файлів і retention/delete-policy не підтверджені. Чинний helper запитує одну сторінку REST: повнота при перевищенні серверного ліміту рядків не підтверджена. Не писати “експорт містить усі персональні дані”.
- [ ] **GDPR-04:** після погодженого виправлення повторити export і підтвердити нові секції реальними seeded rows.

GDPR export опубліковано: deployment `dpl_J85qJRonyALbQtZG4rmp2FLHz7qG`, READY, alias `https://minto-food.vercel.app`, [deployment](https://vercel.com/olazhs-projects/minto-food/J85qJRonyALbQtZG4rmp2FLHz7qG). Snapshot HEAD `fcbf068` з актуальними `api/gdpr-export.js` і перевіреним cron. Включено погоджені додаткові секції та фільтр `recipe_reports.reporter_id`; це оновлює попередні історичні записи «export ще не опубліковано». Локальні export-тести 12/12 PASS, API lint CLEAN. Live smoke: no-token 401 Unauthorized, invalid-token 401 Invalid token, POST 405 Method not allowed; homepage 200. Авторизоване завантаження, реальні рядки нових секцій, приватність між двома акаунтами й повнота великих колекцій залишаються відкритими.

### Cookie consent

- [ ] **CONSENT-01:** guest Accept/Reject/Custom; Reject має однакову видимість з Accept.
- [ ] **CONSENT-02:** `minto_consent`: `necessary=true`, правильні analytics/marketing, version і timestamp; persistence після reload та між pages; після заявлених 6 місяців потрібен новий consent.
- [ ] **CONSENT-03:** cookies page reopens settings; custom choice оновлюється; повторного banner немає до version bump/expiry.
- [ ] **CONSENT-04:** authenticated choice синхронізується в `profiles.consent_*`; logout/login не відновлює застарілий local choice поверх DB.
- [ ] **CONSENT-05:** bump `CONSENT_VERSION` викликає re-prompt.
- [ ] **CONSENT-06:** banner/settings доступні й працюють на кожній public/legal/error page, де їх підключає build; немає сторінки зі старою або подвійною копією consent script.
- **BLOCKED-CONSENT-01:** без реального PostHog key відсутність SDK при Reject не доводить gate, бо SDK не завантажиться і при Accept. Live suppression proof виконувати після підключення EU PostHog; до цього покриття — AUTO-03.

### Legal UI

- [ ] **LEGAL-01:** Privacy/Terms/Cookies мають UA/EN/PL blocks; links і headings не змішують мови.
- [ ] **LEGAL-02:** DMCA/Imprint доступні й залінковані з footer; imprint template clearly blocked до реальних operator data.
- [ ] **LEGAL-03:** medical disclaimers присутні на profile/weight/activity/statistics.
- [ ] **LEGAL-04:** privacy rights ведуть до Profile → Settings → GDPR.
- [ ] **LEGAL-05:** processors list відповідає реально активним інтеграціям; неактивні сервіси позначені коректно.

---

## 12. Round I — API rate limits і live DB concurrency

Перед тестом дочекатися чистого 60-секундного window або використати окремий fresh QA user. Ліміт рахує **спроби створення**, не лише успішні inserts.

- [ ] **RATE-01:** перші 10 creation attempts допускаються; 11-та → HTTP `429` і `error='rate_limited'`.
- [ ] **RATE-02:** invalid creation attempt також займає slot, якщо дійшов до server validation.
- [ ] **RATE-03:** edit existing recipe після create limit не блокується.
- [ ] **RATE-04:** localized toast відповідає активній UA/EN/PL мові.
- [ ] **RATE-05:** direct anon/authenticated execution `check_rate_limit` заборонене; service-role execution дозволене.
- [ ] **RATE-06:** parallel burst допускає рівно limit requests; advisory lock не дозволяє race bypass.
- [ ] **RATE-07:** rows з'являються в `api_rate_limits`; cleanup видаляє старі rows і не чіпає активне window.
- [ ] **RATE-08:** після тесту видалити QA recipes; rate rows очищаються окремо або через погоджений cleanup.
- [ ] **RATE-09:** контрольований mock RPC failure підтверджує задокументований fail-open path і server log; не вимикати live DB заради цього тесту.

---

## 13. Round J — global UI, layout, responsive, themes і accessibility

### Page matrix

Перевірити 17 page-файлів: `index`, `week-menu`, `recipes`, `recipe`, `product-guide`, `shopping-list`, `shared-list`, `cookbook`, `profile`, `privacy`, `terms`, `cookies`, `imprint`, `dmca`, `404`, `500`, `maintenance`.

> **Наявні результати:** 08.09.2026 локальний гостьовий subset пройдено на 6 ширинах у двох темах (204 стани, [звіт](qa/phase22-2026-09-08/report.md)); 22.09 повторено 68 початкових станів, локально закрито focus/Esc-дефект QA22-01 та поверхню QA22-03 ([перевірені артефакти](#qa22-local-20260922)). Повні UI-чекбокси нижче лишаються відкритими через непокриті auth/device/interaction сценарії та QA22-02.

- [ ] **UI-01:** кожна сторінка — light/dark × 1440×900/390×844; 0 horizontal overflow, content не перекритий.
- [ ] **UI-02:** breakpoints 1200/1024/768/480; окремо tablet portrait/landscape.
- [ ] **UI-03:** реальні: iOS Safari, Android Chrome, iPad Safari, macOS Safari.
- [ ] **UI-04:** desktop header/subheader/breadcrumbs, mobile header/tab-bar/“Ще” мають правильні active states і destinations.
- [ ] **UI-05:** footer на заявлених public/legal pages: desktop 4 columns, tablet 2×2, mobile accordion, UA/EN/PL switch.
- [ ] **UI-06:** footer притиснутий до viewport bottom на короткому content; spacing header↔content↔footer узгоджений.
- [ ] **UI-07:** skeleton/empty/error states кожного реалізованого module; empty states мають релевантний CTA.
- [ ] **UI-08:** fade-in, reduced-motion, theme anti-FOUC і зняття `no-transition`.
- [ ] **UI-09:** keyboard traversal, visible focus, modal focus/close/Escape, labels, contrast і semantic landmarks.
- [ ] **UI-10:** lazy images, image fallback, favicon/apple icons/manifest/maskable icons/theme-color.
- [ ] **UI-11:** loading spinner на auth/profile/recipe/scanner/onboarding/notes; buttons не допускають double submit.
- [ ] **UI-12:** progress bar у GDPR export завершується/скидається при success/error.
- [ ] **UI-13:** toast system не дублює повідомлення й має зрозумілий error feedback.
- [ ] **UI-14:** back-to-top, smooth scroll, offline indicator і recovery banner.
- [ ] **UI-15:** 404 global route і окремий `/recipe/nonexistent-slug` recipe-not-found state.
- [ ] **UI-16:** `500.html` перевіряти статично; safe forced error — лише у контрольованому handler, не валити live application.
- [ ] **UI-17:** maintenance page відображається коректно; rewrite instruction не ввімкнений випадково.

---

## 14. Round K — SEO, public URLs, metadata і sharing

- [ ] **SEO-01:** published `/recipe/{slug}` доступний incognito; private/pending/deleted slug не витікає.
- [ ] **SEO-02:** CTA “Зберегти в книгу” для anon відкриває login modal.
- [ ] **SEO-03:** JSON-LD Recipe має name/image/author/nutrition/ingredients/instructions/timings/yield і truthful aggregate rating.
- [ ] **SEO-04:** Google Rich Results Test пройти на поточному Vercel URL; повторити після власного домену.
- [ ] **SEO-05:** canonical і `?lang=` узгоджені; hreflang `uk/en/pl/x-default` взаємні.
- [ ] **SEO-06:** title/description/OG/Twitter metadata локалізовані; default OG image доступне абсолютним URL. Окремо перевірити початкову HTTP-відповідь й отримані сервісом preview дані рецепта: зараз OG-поля `recipe.html` порожні до виконання `js/recipe-page.js`; наявність клієнтських tags не доводить коректний preview.
- [ ] **SEO-07:** sitemap — valid XML, static + published recipe URLs + hreflang; немає private/profile/admin/product-modal URLs.
- [ ] **SEO-08:** robots дозволяє public та забороняє admin/profile/api згідно з планом.
- [ ] **SEO-09:** Web Share API і copy-link; Telegram/Messenger/iOS Messages preview/link після доступності відповідного середовища.
- [ ] **SEO-10:** невідомий route віддає 404 page; невідомий recipe slug — коректний recipe not-found UX.

---

## 15. Round L — analytics, Sentry, console, network і performance

### PostHog — code-ready, live blocked

- [ ] **AN-01:** без key PostHog CDN не завантажується ні при Accept, ні при Reject.
- [ ] **AN-02:** після підключення EU key: Reject/withdrawal блокує SDK/product events; Accept ініціалізує один раз без duplicate `$pageview`.
- [ ] **AN-03:** identify/reset після login/logout; revoke під час pending session не робить stale identify.
- [ ] **AN-04:** події signup, recipe create/submitted, meal/water/weight, cookbook/save-to-book приходять без PII.
- **BLOCKED-AN-01:** `recipe_published` зараз не може спрацьовувати у client flow; перехід робить admin-app, де event ще не перенесено.
- **BLOCKED-AN-02:** funnels/cohorts/session recording — до PostHog account і окремого privacy-рішення.

### Sentry — code-ready, live blocked

- [ ] **ERR-01:** без DSN public/admin integrations no-op і не роблять network requests.
- [ ] **ERR-02:** після DSN штучна safe error доходить у правильний project із `user.id`, без email/PII/breadcrumbs поведінки.
- [ ] **ERR-03:** expected network/Abort/ResizeObserver errors фільтруються.
- [ ] **ERR-04:** admin source maps реально завантажені; stack trace читається.
- [ ] **ERR-05:** alert rules спрацьовують. `BLOCKED` до Sentry account/env.

### Console/network/performance

- [ ] **PERF-01:** 0 uncaught errors, CSP violations і неочікуваних failed requests на page matrix; warnings переглянуті й класифіковані, а не механічно прирівняні до FAIL.
- [ ] **PERF-02:** 0 неочікуваних 404 на scripts/styles/images/fonts/icons; очікувані 401/404 записані окремо.
- [ ] **PERF-03:** Lighthouse на index/recipes/recipe/profile у desktop/mobile; scores і Web Vitals записані.
- **DECISION-PERF-01:** pass/fail thresholds Lighthouse потребують окремого погодження; до цього тест лише вимірює baseline.
- [ ] **PERF-04:** довгі назви, emoji, кирилиця/латиниця/польські символи, very long ingredient/step не ламають layout і не створюють unsafe HTML.
- [ ] **PERF-05:** fresh empty account показує коректні empty states без console errors.

---

## 16. Round M — GDPR soft/hard delete, тільки останнім

> Використовувати виключно **Delete User**. Перед hard-delete потрібне окреме явне підтвердження користувача. Поточне середовище є pre-production і не містить реальних користувачів; слово “staging” тут означає саме disposable test environment.

### Soft delete

- [ ] **DEL-01:** confirm modal; cancel нічого не змінює.
- [ ] **DEL-02:** confirm створює `deletion_requested_at` і `deletion_scheduled_for ≈ +30 days`.
- [ ] **DEL-03:** button disabled, scheduled date visible, state зберігається після reload.
- [ ] **DEL-04:** `gdpr_requests.type='delete'` створено; інший user не може змінити цей request.

### Hard delete — після живих DEP-10…DEP-12 і явного підтвердження

Локальні регресії: `node --no-warnings --test scripts/gdpr-cron-check.mjs scripts/gdpr-auth-retry-check.mjs` — 11/11 PASS після прибирання дублюючих перевірок. Збережено захист cron, блокування видалення при Storage/app-помилках, Auth 404, помилку фіналізації, SQL+cron retry, grace period, RPC access і rollback. Це не live DEL PASS.

- **BLOCKED-DEL-02 — FIXED LOCAL, 06.10.2026:** погоджено збереження due-профілю до успішного Auth DELETE. Наданий користувачкою live SQL підтвердив v3-функцію та `profiles_id_fkey` без CASCADE; окремо погоджено зміну FK на `ON DELETE CASCADE`. Міграція `20261006_1000_gdpr_auth_retry.sql` зберігає профіль у RPC і додає CASCADE; Auth DELETE автоматично видаляє профіль, cron завершує залишкове очищення. Rollback відновлює функцію v3 та вихідний FK без CASCADE. Застосування SQL, deployment і live DEL-09/11 відкриті.

Користувачка підтвердила виконання міграції результатом `Success. No rows returned` і read-only postflight: `cascade_enabled=true`, `profile_preserved_for_retry=true`. Read-only preflight повернув чотири due-акаунти; користувачка підтвердила, що це тестові акаунти.

Deployment cron 06.10.2026: `dpl_2Fz66HEmHEgitq6tSumSNPwD8QPi`, READY, [Vercel deployment](https://vercel.com/olazhs-projects/minto-food/2Fz66HEmHEgitq6tSumSNPwD8QPi), alias `https://minto-food.vercel.app`. Опубліковано snapshot HEAD `fcbf068` з оновленим `api/cron/gdpr-hard-delete.js`; локальні додаткові секції GDPR export у цей реліз не включено. Live smoke: homepage 200; missing-secret і wrong-secret cron — 401 Unauthorized. Авторизований запуск не виконано: автоматична перевірка відхилила завантаження всього production env у локальний файл через широкий доступ до секретів; доступного браузера для Dashboard немає. Live DEL-09/11 залишаються відкритими.

Порядок застосування: перед запуском звірити весь набір прострочених заявок; backup і staging перед цільовим середовищем. Призупинити cron на час застосування міграції й deploy сумісного handler, перевірити ізольований тестовий акаунт і відновити розклад. Для відкату призупинити cron, застосувати `20261006_1000_gdpr_auth_retry_rollback.sql` і повернути попередній handler. Відкат повертає старий ризик retry; видалених даних не відновлює. CASCADE застосовується до всіх Auth DELETE, не лише cron; інші FK можуть блокувати Auth DELETE, і така помилка залишає due-профіль для повтору. Чинний `gdpr_requests.status=completed` у RPC лишається статусом прикладного очищення, а не доказом Auth DELETE; старі акаунти без профілю автоматично не відновлюються.

- [ ] **DEL-05:** зробити due тільки Delete User; повторно перевірити його UUID перед cron.
- Live запуск користувачкою 06.10.2026 о 15:04 Europe/Warsaw: cron отримав 500; request `tbr65-1791291847832-1a63da69cbaf`, runtime messages у CLI порожні. Production env не мав `SUPABASE_URL`; handler повертає 500 `Missing env vars` перед будь-яким Supabase-запитом у такій конфігурації. Додано URL чинного клієнта `https://xpaibteyntflrixmigfx.supabase.co`, повторний deployment `dpl_95iNzRut4kZhDQHXixpZvthDbDtb` READY, alias `minto-food.vercel.app`. Потрібен повтор авторизованого live cron; успішне видалення ще не підтверджене.
- [ ] **DEL-06:** unauth/wrong-secret cron → `401`; correct secret запускає job.
- [ ] **DEL-07:** app data очищені: meals/water/week/weight/activity/streak/shopping/cookbooks/pending/raw ingredients/ratings/rate rows/reports/corrections/GDPR requests/profile.
- [ ] **DEL-08:** private recipes видалені; public recipes збережені лише за погодженою anonymization policy та більше не мають user identity.
- [x] **DEL-09:** фінальний handler завершив app cleanup → Auth DELETE (або підтверджений 404) → завершення профілю для чотирьох тестових акаунтів. Evidence: надані користувачкою логи `deleted user` 06.10.2026 13:19:36…38 UTC (15:19 Europe/Warsaw), deployment `dpl_95iNzRut4kZhDQHXixpZvthDbDtb`. Окремий SQL postflight відсутності рядків не отримано.

Фінальний live результат 06.10.2026: користувачка підтвердила застосування обох точкових SQL-fix (`author`, `reporter_id`). Чотири UUID з погодженого preflight мають `deleted user`, HTTP 200; сумарно очищено 2 streak rows і 4 rate-limit rows, решта лічильників — 0. Попередні записи про NOT RUN/відкритий запуск вище є історією до цього результату. DEL-07/08 із заповненими колекціями, DEL-10 retention та DEL-11 повтор після завершення залишаються відкритими; локальний export fix ще не опубліковано.
- Надана live схема після повтору cron о 15:13 Europe/Warsaw підтвердила наступну невідповідність: `recipe_reports` має `reporter_id`, а не `user_id`. Підготовлено `20261006_1200_gdpr_reporter_fix.sql` і rollback; локальний GDPR export також фільтрує `reporter_id`. SQL+cron та export — 15/15 PASS зі схемою без `recipes.author` і з `recipe_reports.reporter_id`; власні скарги видаляються, чужі залишаються. Колонки прямих запитів очищення звірено з наданою схемою. Застосування reporter-fix і повтор live cron відкриті; export fix ще не опубліковано. Живі triggers/FK окремо цим schema-звітом не перевірені.
- Повтор live cron 06.10.2026: усі чотири тестові акаунти отримали RPC 400/42703 — `column "author" of relation "recipes" does not exist`. Підготовлено коротку міграцію `20261006_1100_gdpr_recipe_author_fix.sql`, яка прибирає лише `author = NULL` з установленої функції, та rollback. SQL+cron 3/3 PASS на схемі без `recipes.author`; rollback відтворює помилку та підтверджує атомарний відкат RPC. Застосування fix у БД і повтор live cron відкриті. Попередній Storage cleanup виконується окремо й не відкочується разом із SQL RPC.
- [ ] **DEL-10:** moderation/audit rows більше не містять deletable user identity згідно з погодженою retention policy.
- [ ] **DEL-11 — PARTIAL LIVE, 06.10.2026:** повтор після видалення чотирьох акаунтів о 15:24:08 Europe/Warsaw завершився HTTP 200 за 1.14s, request `k5sz8-1791293048483-5eedcef94309`, deployment `dpl_95iNzRut4kZhDQHXixpZvthDbDtb`. У наданому журналі немає нових error/deleted-user повідомлень; видно лише GET і POST зовнішніх API, що відповідає no-due-users гілці (висновок із коду/трасування, response JSON не надано). Повторний запуск без помилки підтверджений; незмінність User A/B/Admin окремим postflight не перевірена.
- **BLOCKED-DEL-01:** hard-delete admin account окремо не вважати покритим, доки не погоджено retention/anonymization `admin_actions.admin_id` та інших admin audit references.

---

## 17. Cleanup після QA

- [ ] Видалити/архівувати QA recipes, books, shopping lists, reports, corrections і uploaded images.
- [ ] Зняти ban/shadow/freeze, якщо акаунти залишаються для regression.
- [ ] Повернути feature flags і moderation thresholds до початкових значень.
- [ ] Очистити browser storage/cookies тестових profiles.
- [ ] Не видаляти User A/B/Admin до завершення повторних regression tests.
- [ ] Зафіксувати залишкові QA rows, які свідомо зберігаються.

---

## 18. Поза межами цього QA-раунду / blockers

- Customer interviews, висновки, value proposition і pricing decisions.
- Домен, DNS, mailboxes, Resend templates/preferences/webhooks.
- DPA, реальні operator data в imprint і фінальне legal review.
- PostHog/Sentry/UptimeRobot accounts та dashboard configuration — code hooks перевіряються, live delivery позначається `BLOCKED`.
- Реальний image moderation provider і rescan старих фото.
- Monetization: payment provider, subscription schema, checkout, webhooks, paywall, pricing, VAT/refunds.
- Footer newsletter/social/pricing links, якщо відповідні сервіси/акаунти ще не існують.
- TIER 2 і TIER 3: social layer, retention, referral, PWA/TWA, content strategy, A/B, scale infrastructure тощо.

---

## 19. Матриця покриття Roadmap v2

| Roadmap phase | Що покриває цей документ |
|---|---|
| 0 Design foundation | Токени/placeholders статично звірено 27.09 з `scss/utils/_design-system.scss`; AUTO-09, UI-01…UI-13; наскрізний аудит і governance — Фаза 29 |
| 1 Layout | UI-01…UI-06, UI-09 |
| 2 Day menu | DAY-01…DAY-08 |
| 3 Week menu | WEEK-01…WEEK-03 |
| 4 Recipes | REC-01…REC-11, FLOW-01…FLOW-11, SEO-01…SEO-03 |
| 5 Product guide | PROD-01…PROD-04 |
| 6 Shopping list | SHOP-01…SHOP-05 |
| 7 Cookbook | BOOK-01…BOOK-07 |
| 4/7/10.7 Saved recipes (24–25.09) | Окремі [release-перевірки](saved-recipes-release.md): SQL/API-скрипти є, rollout та live UI/Storage/privacy/cleanup не підтверджені; попередні BOOK/RLS PASS цей обсяг не покривають |
| 8 Profile | PROFILE-01…PROFILE-08, GDPR/DEL rounds |
| 9 Navigation/Auth | AUTH round, ADM-01…ADM-04, UI-04 |
| 10 Polish | UI/PERF page matrix, states, focus, lazy load |
| 10.5 Admin center | ADM-01…ADM-15, MOD-01…MOD-11 |
| 10.6 Advanced moderation | MOD round, IMG round, archive/undo/reasons/history/text-link auto-flags |
| 10.7 Private/Public | REC-01…REC-07, FLOW-01…FLOW-10, RLS-01/RLS-06 |
| 10.8 Footer | UI-05/UI-06, LEGAL-02 |
| 10.9 Structural refactor | AUTO-09, UI-01/UI-06 |
| 11 Customer validation artifacts | AUTO-11; interviews/outcomes поза QA |
| 12 DB/migrations/flags/release | AUTO-10…AUTO-13, PRE-03…PRE-05, ADM-13 |
| 13 Legal/GDPR | GDPR, CONSENT, LEGAL, DEL rounds |
| 14 Email | Auth email smoke лише якщо provider працює; решта BLOCKED/out of scope |
| 15 SEO/Public URLs | SEO-01…SEO-10, rating FLOW |
| 16 Analytics/Sentry/Onboarding | AUTH-10…AUTH-16, AN/ERR sections |
| 17 Basic infrastructure | DEP, RATE, PERF; лише вже реалізовані headers/rate-limit/code checks |
| 18 Image moderation | IMG-01…IMG-08, FLOW-06…FLOW-11, MOD-01 |
| 19 Monetization | Не реалізовано — out of scope |
| 20 Footer/global UI | UI-05/UI-06; залежні newsletter/social items out of scope |
| 21 Global UI | UI-07…UI-17, AUTO-07/AUTO-08 |
| 22 Pre-launch QA | Увесь документ; real-device/admin/soft-launch хвости лишаються до виконання |

---

## Exit criteria

QA-раунд можна вважати завершеним лише коли:

1. усі in-scope tests мають `PASS` або погоджений `N/A`;
2. немає unresolved critical/high defects у Auth, RLS, GDPR, data integrity, recipe publication, admin access і cron security;
3. кожний `BLOCKED` має owner, dependency і наступну дію;
4. destructive tests виконано тільки на Delete User з доказом cleanup;
5. coverage matrix не має фази, позначеної done у Roadmap, без відповідного test/evidence;
6. release checklist пройдено на тому самому deployment, який піде в soft launch.
