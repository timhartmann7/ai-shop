# Настройка Instagram (слайс 4)

Инструкция для владельца: как подключить директ Instagram магазина к ИИ-продавцу. Сверено с документацией Meta
«Instagram API with Unified Login» (Graph API v27.0) в декабре 2026. App Review и проверка бизнеса для теста
не нужны: работаем со Standard Access и аккаунтом-тестировщиком.

## Что нужно заранее

- Instagram **профессиональный** аккаунт магазина (бизнес или автор).
- Приложение в [Meta for Developers](https://developers.facebook.com/apps) типа Business с продуктом Instagram.
  Приложение принадлежит бизнес-портфолио. Facebook-страница не нужна.
- Вы — администратор приложения.
- Запущенный сайт (`npm run dev`) и туннель: `cloudflared tunnel --url http://localhost:3000`. Адрес вида
  `https://<слова>.trycloudflare.com` меняется при каждом перезапуске туннеля, и тогда его надо обновить в `.env`
  и в настройках вебхука.

## 1. Тестировщик

1. App Dashboard → **Instagram** → **API setup with Unified login** → шаг «Generate access tokens» →
   **Add account** (или App roles → Roles → **Instagram Testers** → Add) → имя аккаунта Instagram.
2. В Instagram (тот же аккаунт): **Настройки → Сайты и приложения → Website permissions → Apps and websites →
   Tester invites** → принять приглашение.
3. Аккаунт клиента, с которого будете писать магазину, тоже должен иметь роль в приложении (тестировщик), пока
   приложение не прошло App Review.

## 2. Токен и id аккаунта

1. Там же, в «Generate access tokens», у добавленного аккаунта нажмите **Generate token** и войдите в Instagram.
   Разрешите сообщения (`instagram_manage_messages` / `instagram_business_manage_messages`).
2. Скопируйте токен в `.env` → `INSTAGRAM_ACCESS_TOKEN`. Хост Graph API код выбирает сам: токен `IGAA…` →
   `graph.instagram.com`, токен системного пользователя (`EAA…`) → `graph.facebook.com`. Если нужно иначе —
   `INSTAGRAM_GRAPH_HOST`.
3. Id аккаунта (необязательно — без него код возьмёт id из первого вебхука):
   ```bash
   curl "https://graph.instagram.com/v27.0/me?fields=user_id,username&access_token=$INSTAGRAM_ACCESS_TOKEN"
   ```
   для токена `IGAA…`; для системного пользователя — `https://graph.facebook.com/v27.0/me/assigned_instagram_accounts`.
   Значение — в `INSTAGRAM_ACCOUNT_ID`.

## 3. Секреты и `.env`

```dotenv
PUBLIC_BASE_URL=https://<адрес-туннеля>
INSTAGRAM_VERIFY_TOKEN=<любая строка>
META_APP_SECRET=<App settings → Basic → App secret>
INSTAGRAM_APP_SECRET=<Instagram → API setup → Business login settings → Instagram app secret>
INSTAGRAM_ACCESS_TOKEN=<из шага 2>
INSTAGRAM_ACCOUNT_ID=<из шага 2, можно пусто>
```

Документация Meta не говорит однозначно, каким из двух секретов подписан вебхук, поэтому код принимает подпись
любым из них. Хватит и одного, если он верный. После правки `.env` dev-сервер подхватывает его сам.

## 4. Вебхук

1. App Dashboard → **Instagram** → **API setup with Unified login** → **Configure webhooks**:
   - **Callback URL:** `https://<адрес-туннеля>/api/instagram/webhook`
   - **Verify token:** значение `INSTAGRAM_VERIFY_TOKEN`
   - **Verify and save.** В логе сервера появится `[instagram] Meta подтвердила адрес вебхука`.
2. Подпишитесь на поле **messages** (кнопка Subscribe у поля). Остальные поля не нужны.
3. Включите доставку событий для аккаунта магазина: переключатель **Webhook subscription** у аккаунта в
   «Generate access tokens» или запросом
   ```bash
   curl -X POST "https://graph.instagram.com/v27.0/me/subscribed_apps?subscribed_fields=messages&access_token=$INSTAGRAM_ACCESS_TOKEN"
   ```
   (для системного пользователя — `https://graph.facebook.com/v27.0/$INSTAGRAM_ACCOUNT_ID/subscribed_apps`).
   Ответ `{"success": true}`.
4. В Instagram магазина: **Настройки → Сообщения и ответы на истории → Инструменты для сообщений →
   Разрешить доступ к сообщениям** — включено.

## 5. Как проверить

1. С аккаунта-тестировщика клиента напишите в директ магазина «есть iPhone Air в голубом?». В логе:
   `[agent] model=…`, ответ приходит в директ.
2. «Покажи его» → фото. «Беру iPhone Air 256 ГБ голубой, самовывоз» → корзина текстом и карточка «Оплатить».
3. Оплатите тестовой картой `4242 4242 4242 4242` → в директ приходит подтверждение с номером заказа.
4. «Позовите человека» → разговор в `/manager`, ответ оттуда приходит в директ.

Без Meta адрес можно проверить сразу:

```bash
curl "https://<адрес-туннеля>/api/instagram/webhook?hub.mode=subscribe&hub.verify_token=<INSTAGRAM_VERIFY_TOKEN>&hub.challenge=42"
# → 42
```

## Если не работает

| Симптом                                                        | Что проверить                                                                                      |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Meta: «The callback URL or verify token couldn't be validated» | туннель жив, адрес в Meta совпадает, `INSTAGRAM_VERIFY_TOKEN` тот же                               |
| В логе `вебхук с неверной подписью отклонён`                   | `META_APP_SECRET` / `INSTAGRAM_APP_SECRET`: секреты именно этого приложения                        |
| Вебхук не приходит вообще                                      | подписка на `messages`, шаг 4.3, доступ к сообщениям в Instagram, у клиента есть роль тестировщика |
| `Send API не принял … (HTTP 400/190)`                          | токен истёк или не тот хост: `INSTAGRAM_GRAPH_HOST`                                                |
| Ответ менеджера не ушёл, в логе «окно 24 часа»                 | клиент не писал больше суток: Meta запрещает писать первым                                         |
