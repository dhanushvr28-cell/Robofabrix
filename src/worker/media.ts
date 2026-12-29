import type { Sql } from "./core.ts";

/** Product photos and banner designs, kept in the site's own database. Nothing here is public: the /media routes decide what can be read. */
export function mediaStore(sql: Sql) {
  return {
    async get(key: string): Promise<Uint8Array<ArrayBuffer> | null> {
      const [r] = await sql`select body from media where key = ${key}`;
      return r ? new Uint8Array(r.body as Uint8Array) : null;
    },
    async put(key: string, bytes: Uint8Array) {
      await sql`insert into media (key, body) values (${key}, ${Buffer.from(bytes)})`;
    },
    async delete(key: string) {
      await sql`delete from media where key = ${key}`;
    },
  };
}
export type MediaStore = ReturnType<typeof mediaStore>;
