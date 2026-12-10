# Кабинет ознакомления

React 19, TypeScript (strict), Vite, Tailwind CSS 4, React Router, Radix Select,
Zod и Vitest. Исходный дизайн перенесён из `index.html` и `styles.css`:
цвета, шрифты, логотипы, формы, таблицы и адаптивные состояния сохранены.
Часть точных стилей оставлена в CSS, повторяющиеся раскладки используют Tailwind.

В приложении нет демоаккаунтов, фиктивных документов, имитации подписания,
локальной базы или сохранения сессии в браузерных хранилищах. Статические
ресурсы — только логотипы и шрифты с лицензией. Объекты для тестов находятся
только в `*.test.*` и не входят в production-сборку.

## Запуск

Node.js 22.12+ (или актуальная LTS):

```sh
cd frontend
npm ci
cp .env.example .env
npm run dev
```

Сервер разработки: `http://127.0.0.1:5173`. `/api` проксируется на
`http://127.0.0.1:8080`; адрес для локального бэкенда меняется в `vite.config.ts`.
В `.env` задаётся только публичный `VITE_API_BASE_URL`, по умолчанию `/api/v1`.
Токены шлюза и пароли 1С сюда не помещать: Vite включает переменные `VITE_*` в JS.

```sh
npm test
npm run build
npm run preview
```

Production-артефакт — `dist/`. Веб-сервер должен отдавать `index.html` для маршрутов
клиента (`/documents`, `/history`, `/journal`, `/assign`, `/people`) и отдельно
направлять `/api/*` в Go. Vite proxy действует только при разработке.
Для HTML включить revalidation, хешированные файлы `/assets/*` можно кэшировать
надолго. Шрифты `/fonts/*` не хешированы; при их обновлении сбрасывать кэш.
Не кэшировать API с персональными данными; использовать HTTPS.

## Подключение Go

В `backend/` реализованы вход, сессия, dashboard, чтение документов и маршруты
подписания. POST `/assignments`, POST `/people` и PATCH `/people/{id}` пока
остаются контрактом клиента и не реализованы на сервере.
Все обращения собраны в `src/lib/http-api.ts`, схемы JSON — в `src/lib/types.ts`.
Без доступного сервера форма входа отображает ошибку, а успешный вход/сохранение
не имитируются.

| Метод и путь относительно `/api/v1` | Запрос | Ответ |
| --- | --- | --- |
| GET `/session` | cookie | `{role, person, csrfToken, canSign}`, либо 401/null без сессии |
| POST `/auth/login` | `{login,password}` | `{role,person,csrfToken,canSign}` и серверная session cookie |
| POST `/auth/logout` | — | 204; сервер отзывает сессию и удаляет cookie |
| GET `/dashboard` | cookie | `{today,people,documents,assignments}` в пределах прав пользователя |
| GET `/assignments/{id}/document` | cookie | `{assignmentId,documentId,revision,title,sections,hasFile?}` точной редакции |
| GET `/assignments/{id}/file` | cookie | PDF, только если `hasFile=true` |
| GET `/assignments/{id}/signing-payload` | cookie | `{challengeId,content}` — канонический текст для подписания |
| POST `/assignments/{id}/acknowledgments` | `{challengeId,signatureBase64,thumbprint,signedContent}` | `{status:"signed",assignmentId,signedAt}` после проверки и сохранения |
| POST `/assignments` | `{document,revision,due,people:string[]}` | `{created:number}` |
| POST `/people` | `{employeeNumber,name,login,position,department}` | 200/201/204 после создания |
| PATCH `/people/{id}` | поля карточки или `{removed:boolean}` | 200/204 после изменения |

`role`: `employee`, `specialist` или `admin`. Для сотрудника `person` обязателен.
Администратор видит все назначения в разделе «Документы на подпись», открывает
материал и подписывает его. Сотрудник видит только свои документы и не может
вызывать подписание. `canSign` в сессии означает, что на сервере настроен
доверенный сертификат администратора; ключ на ПК и браузерный адаптер нужны отдельно.
Роль `specialist` текущий Go API не выдаёт.
`csrfToken` хранится только в памяти и передаётся как `X-CSRF-Token` при изменениях.
Запросы выполняются с `credentials: include`; сессию Go хранит в HttpOnly cookie
с Secure/SameSite. Для входа Go проверяет Origin; это также требуется для mutations.
При размещении фронта и API на разных origin нужны точные CORS-правила с credentials.

`dashboard` содержит:

```ts
type Person = {
  id: string; employeeNumber: string; name: string; login: string;
  department: string; position: string; certificate: boolean; removed?: boolean;
};
type Document = {
  id: string; code: string; area: string; title: string; revisions: string[];
};
type Assignment = {
  id: string; person: string; document: string; revision: string;
  due: string; signed?: string;
};
```

`today` и `due` — `YYYY-MM-DD`; `signed`/`signedAt` — ISO 8601 с часовым поясом.
Редакции — строки: поддерживаются номера вида `01-А`; числовые legacy-ответы
приводятся к строкам. `sections` — массив пар `[заголовок, текст]`, без HTML.
Содержимое конкретной редакции не берётся из общего списка документов.
`certificate` сохранён в DTO сотрудника для совместимости, но не разрешает
подписание. Доступ к кнопке подписи определяется ролью администратора и `canSign`.

Бэкенд обязан проверять роль и владельца каждого назначения, ограничивать состав
`dashboard`, проверять уникальность табельного номера/логина и дубли назначений.
Проверки маршрутов React управляют интерфейсом и не заменяют авторизацию Go.
Ошибки: 401 — повторный вход, 403 — недостаточно прав, 409 — конфликт,
400/422 — неверные поля, 429 — повторить позже, остальные 5xx — ошибка сервера.
Состояние перечитывается после изменений, каждые 30 секунд в активном окне и
при возврате фокуса. CSV строится только из полученных строк с текущими фильтрами.

## Подпись и 1С

Средство подписи подключается через типизированный адаптер:

```ts
window.lunarSigner = {
  async sign(content: string) {
    return { signedContent: content, signatureBase64, thumbprint };
  },
};
```

Сам адаптер CryptoPro/другого провайдера не реализован: его интерфейс и требования
нужно согласовать с разработчиком криптографической части. Без адаптера подписание
останавливается с сообщением, acknowledgment не отправляется. Перед запросом в Go
клиент проверяет, что провайдер вернул исходный текст. Сервер обязан независимо
проверить CMS, сертификат/владельца, срок действия challenge и привязку к назначению.
Ответ `pending` или пустой 204 не считается подтверждением подписания.

Браузер не вызывает 1С или `onec_gateway` и не знает Bearer-ключ обмена.
Go получает назначения из Kafka, сопоставляет `employeeNumber` с сотрудником,
`externalId` с `Assignment.id`, `documentId` с `Document.id`; `revisionId` должен
сохраняться на сервере отдельно от номера редакции. После проверки ЭП Go передаёт
подтверждение в `/integrations/1c/v1/assignments/{externalId}/confirmation` шлюза.
Канонический `content` должен включать хвост, ожидаемый модулем `ОбменСКабинетом`
(описан в `../onec_gateway/README.md`). Настройка сертификата администратора
и миграции описаны в `../backend/README.md`.

## Проверки

Тесты проверяют вход, маршруты ролей, потерю сессии, ошибки API, отсутствие локального
сохранения, привязку подписанного текста, статусы, получателей и CSV. Ответы сервера
подменяются только в тестах. Сквозная интеграция с Go и реальной ЭП ещё не проверена;
визуальный прогон интерфейса в браузере не выполнен.


## PWA на телефоне

Production-сборка создаёт `manifest.webmanifest`, `sw.js` и Workbox-файл вместе
с приложением. При публикации нужно загрузить весь `dist/` в корень сайта и
сохранить SPA fallback для маршрутов. `sw.js` и manifest отдавать настоящими
файлами (не `index.html`), без длительного HTTP-кэширования; `sw.js` — JavaScript,
manifest — `application/manifest+json`. Серверные ответы с персональными данными
и PDF должны иметь `Cache-Control: no-store`.

Для установки нужен доступный с телефона **HTTPS-адрес**. Исключение для localhost
относится к самому устройству: HTTP-адрес компьютера в локальной сети не считается
localhost телефона. В development service worker отключён, чтобы не сохранять
старые сборки. Локально production-PWA проверяется через:

```sh
npm run build
npm run preview
```

- Android/Chromium: при доступности нативной установки появляется кнопка
  «Установить приложение»; также можно использовать меню браузера.
- iPhone/iPad: открыть сайт в Safari → «Поделиться» → «На экран Домой» → «Добавить».
  Кнопка в приложении показывает инструкцию, а не имитирует системную установку.
- Установленная версия открывается отдельным окном; добавлены PNG-иконки
  192/512, maskable-иконка, apple-touch-icon и отступы для безопасных областей экрана.

Описание платформенных требований:
[MDN: установка PWA](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable),
[web.dev: установка на iOS](https://web.dev/learn/pwa/installation).

Service worker сохраняет только HTML-оболочку, JS, CSS, шрифты и иконки.
Ответы API, файлы документов, сессии, подписи и карточки сотрудников не попадают
в Cache Storage; fetch к API также использует `cache: no-store`.
Без интернета вход, получение документов и изменения недоступны; очереди
отложенного подписания нет. При новой версии появляется предложение обновиться,
перезагрузка выполняется только по нажатию «Обновить».

```sh
npm test
npm run test:pwa
```

`test:pwa` проверяет уже собранные manifest, PNG и service worker: в том числе
отсутствие API/документов в precache и исключение API из navigation fallback.
Установка на физическом Android/iPhone пока не проверялась.
