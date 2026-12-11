import { migrateDomainKeys } from "./lib/kvMigration.ts";

const home = Deno.env.get("HOME");
if (home) {
  const dir = `${home}/.glue`;
  await Deno.mkdir(dir, { recursive: true, mode: 0o700 });
}

export const kv = await Deno.openKv(`${home}/.glue/cli.sqlite3`);

await migrateDomainKeys(kv, "https://api.glue.wtf", "https://api.glue.run");
