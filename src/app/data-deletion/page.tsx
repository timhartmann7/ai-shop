import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage, LegalSection } from "@/components/legal-page";
import { STORE } from "@/config/store";

export const metadata: Metadata = { title: "Удаление данных" };

const instagramUrl = `https://instagram.com/${STORE.instagram}`;

export default function DataDeletionPage() {
  return (
    <LegalPage
      title="Удаление данных"
      english={
        <>
          <h2>Data deletion instructions</h2>
          <ol>
            <li>
              Send a Direct message “delete my data” to{" "}
              <a href={instagramUrl}>@{STORE.instagram}</a> on Instagram (or
              write the same in the website chat).
            </li>
            <li>
              A store manager deletes your conversation, cart and orders from
              our database within 30 days and confirms in the same chat.
            </li>
            <li>
              To also stop the app from receiving your messages, remove it in
              Instagram: Settings → Website permissions → Apps and websites.
            </li>
          </ol>
          <p>
            Payment records kept by Stripe are governed by Stripe’s own privacy
            policy.
          </p>
        </>
      }
    >
      <LegalSection title="Что удаляется">
        <p>
          Вся переписка с магазином в этом канале, ваш идентификатор
          (Instagram-идентификатор или id посетителя сайта), корзина и заказы.
          Что именно мы храним — в{" "}
          <Link href="/privacy">Политике конфиденциальности</Link>.
        </p>
      </LegalSection>

      <LegalSection title="Как удалить">
        <ol>
          <li>
            Напишите в директ <a href={instagramUrl}>@{STORE.instagram}</a>{" "}
            «удалите мои данные». С сайта — то же сообщение в чат.
          </li>
          <li>
            Запрос получит менеджер магазина. Он удалит данные из нашей базы в
            течение 30 дней и подтвердит это в том же чате.
          </li>
          <li>
            Чтобы приложение магазина больше не получало ваши сообщения,
            отключите его в Instagram: Настройки → Сайты и приложения → Apps and
            websites.
          </li>
        </ol>
        <p>
          Записи об оплате, которые хранит Stripe, регулируются политикой
          конфиденциальности Stripe.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
