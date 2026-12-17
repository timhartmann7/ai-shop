import type { Metadata } from "next";
import type { ReactNode } from "react";
import { ChatWidget } from "@/channels/web/chat-widget";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { STORE } from "@/config/store";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: `${STORE.name} · ${STORE.subtitle}`,
    template: `%s · ${STORE.name}`,
  },
  description: `${STORE.name}: iPhone, Mac и аксессуары. ${STORE.disclaimer}`,
};

type RootLayoutProps = {
  children: ReactNode;
  /** Слот @modal: карточка товара поверх витрины. */
  modal: ReactNode;
};

export default function RootLayout({ children, modal }: RootLayoutProps) {
  return (
    <html lang="ru">
      <body>
        <SiteHeader />
        <main>{children}</main>
        <SiteFooter />
        {modal}
        <ChatWidget />
      </body>
    </html>
  );
}
