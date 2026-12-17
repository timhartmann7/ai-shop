import { env } from "@/config/env";
import { openDatabase, type Db } from "./database";

export { openDatabase, type Db } from "./database";

/** Одна база на процесс. Хранится в globalThis, чтобы горячая перезагрузка `next dev` не плодила соединения. */
const holder = globalThis as typeof globalThis & { orchardDb?: Db };

export function getDb(): Db {
  holder.orchardDb ??= openDatabase(env().DATABASE_PATH);
  return holder.orchardDb;
}
