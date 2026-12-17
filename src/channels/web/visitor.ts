import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";

/** Cookie посетителя сайта: по нему находится его разговор. */
const VISITOR_COOKIE = "orchard_visitor";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** id посетителя из cookie или undefined, если cookie нет или она подделана. */
export async function readVisitorId(): Promise<string | undefined> {
  const value = (await cookies()).get(VISITOR_COOKIE)?.value;
  return value && UUID.test(value) ? value : undefined;
}

/** id посетителя; при первом сообщении ставит httpOnly-cookie со случайным UUID на год. */
export async function ensureVisitorId(): Promise<string> {
  const existing = await readVisitorId();
  if (existing) {
    return existing;
  }
  const id = randomUUID();
  (await cookies()).set(VISITOR_COOKIE, id, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
  return id;
}
