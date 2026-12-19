import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage, LegalSection } from "@/components/legal-page";
import { STORE } from "@/config/store";

export const metadata: Metadata = { title: "Политика конфиденциальности" };

const instagramUrl = `https://instagram.com/${STORE.instagram}`;

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Политика конфиденциальности"
      english={
        <>
          <h2>Privacy Policy (summary in English)</h2>
          <p>
            {STORE.name} is a demo online store. An AI sales assistant answers
            customers in the website chat and in Instagram Direct messages. We
            collect only what is needed to answer and process orders: message
            texts, the Instagram-scoped user ID (or a random website visitor
            ID), cart contents and order details. Card data is entered on the
            Stripe page and never reaches us. Messages are processed by the AI
            model provider (Google Gemini API) to generate replies, by Meta to
            deliver Instagram messages, and by Stripe for payments. We do not
            sell data or use it for advertising. To have your data deleted, send
            “delete my data” to @{STORE.instagram} on Instagram or see{" "}
            <Link href="/data-deletion">Data deletion</Link>; we delete it
            within 30 days.
          </p>
        </>
      }
    >
      <LegalSection title="Кто мы">
        <p>
          {STORE.name} — учебный интернет-магазин техники Apple.{" "}
          {STORE.disclaimer} На вопросы покупателей в чате на сайте и в директ
          Instagram <a href={instagramUrl}>@{STORE.instagram}</a> отвечает
          ИИ-продавец, при необходимости — менеджер магазина.
        </p>
      </LegalSection>

      <LegalSection title="Какие данные мы получаем">
        <ul>
          <li>
            Тексты сообщений в чате на сайте и в директ Instagram, а также наши
            ответы.
          </li>
          <li>
            Идентификатор собеседника: в Instagram — идентификатор пользователя,
            который Meta выдаёт нашему приложению (IGSID); на сайте — случайный
            идентификатор посетителя в технической cookie.
          </li>
          <li>
            Корзину и заказы: товары, способ доставки, сумму, номер заказа и
            статус оплаты.
          </li>
        </ul>
        <p>
          Данные банковской карты, имя, email и адрес вы вводите на странице
          платёжной системы Stripe — к нам они не попадают. Имя профиля, фото и
          публикации Instagram мы не запрашиваем.
        </p>
      </LegalSection>

      <LegalSection title="Зачем">
        <ul>
          <li>Отвечать на вопросы о товарах, доставке и скидках.</li>
          <li>
            Собирать корзину, выставлять ссылку на оплату и подтверждать заказ.
          </li>
          <li>Передавать разговор менеджеру, если нужен человек.</li>
        </ul>
        <p>
          Мы не продаём данные, не используем их для рекламы и не пишем вам
          первыми: в Instagram мы отвечаем только на ваши сообщения.
        </p>
      </LegalSection>

      <LegalSection title="Кто ещё обрабатывает данные">
        <ul>
          <li>
            Поставщик ИИ-модели (Google Gemini API; при смене модели — Anthropic
            Claude API): получает историю разговора, чтобы составить ответ.
          </li>
          <li>Meta Platforms: доставляет сообщения в директ Instagram.</li>
          <li>Stripe: принимает оплату.</li>
          <li>
            Хостинг и сеть: сервер магазина и Cloudflare, через который сайт
            доступен из интернета.
          </li>
        </ul>
      </LegalSection>

      <LegalSection title="Сколько храним">
        <p>
          Разговоры, корзины и заказы хранятся, пока магазин работает, или до
          вашего запроса на удаление. По запросу удаляем их в течение 30 дней.
        </p>
      </LegalSection>

      <LegalSection title="Ваши права">
        <p>
          Вы можете узнать, какие данные о вас есть, исправить или удалить их.
          Как удалить — на странице{" "}
          <Link href="/data-deletion">Удаление данных</Link>. Вопросы пишите в
          директ <a href={instagramUrl}>@{STORE.instagram}</a>.
        </p>
      </LegalSection>

      <LegalSection title="Изменения">
        <p>
          Если политика изменится, новая версия появится на этой странице с
          новой датой.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
