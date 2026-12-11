import { assertEquals, assertNotEquals } from "@std/assert";
import { domainMigrationMarkerKey, migrateDomainKeys } from "./kvMigration.ts";

const OLD_DOMAIN = "https://api.glue.wtf";
const NEW_DOMAIN = "https://api.glue.run";

Deno.test("migrateDomainKeys copies all keys for the old domain and sets migration marker", async () => {
  const kv = await Deno.openKv(":memory:");
  try {
    await kv.set(["authToken", OLD_DOMAIN], "secret-token");
    await kv.set(["skillInstallPrompted", OLD_DOMAIN], true);
    await kv.set(["glue-file-workspace", OLD_DOMAIN, "/tmp/a.ts", "my-glue"], "w_123");
    await kv.set(["glue-last-deployed-path", OLD_DOMAIN, "g_456"], "/tmp/a.ts");
    await kv.set(["authToken", "https://dev.glue.wtf"], "dev-token");
    await kv.set(["update-check", "@streak-glue/cli"], { latestVersion: "0.2.0", checkedAt: 1 });

    await migrateDomainKeys(kv, OLD_DOMAIN, NEW_DOMAIN);

    assertEquals((await kv.get(["authToken", NEW_DOMAIN])).value, "secret-token");
    assertEquals((await kv.get(["skillInstallPrompted", NEW_DOMAIN])).value, true);
    assertEquals(
      (await kv.get(["glue-file-workspace", NEW_DOMAIN, "/tmp/a.ts", "my-glue"])).value,
      "w_123",
    );
    assertEquals(
      (await kv.get(["glue-last-deployed-path", NEW_DOMAIN, "g_456"])).value,
      "/tmp/a.ts",
    );

    // Unrelated keys remain intact
    assertEquals((await kv.get(["authToken", "https://dev.glue.wtf"])).value, "dev-token");
    assertEquals((await kv.get(["update-check", "@streak-glue/cli"])).value, {
      latestVersion: "0.2.0",
      checkedAt: 1,
    });

    // Marker is recorded
    const marker = await kv.get(domainMigrationMarkerKey(OLD_DOMAIN, NEW_DOMAIN));
    assertNotEquals(marker.versionstamp, null);
  } finally {
    kv.close();
  }
});

Deno.test("migrateDomainKeys does not overwrite existing keys on the new domain", async () => {
  const kv = await Deno.openKv(":memory:");
  try {
    await kv.set(["authToken", OLD_DOMAIN], "old-token");
    await kv.set(["authToken", NEW_DOMAIN], "new-token");
    await kv.set(["skillInstallPrompted", OLD_DOMAIN], true);

    await migrateDomainKeys(kv, OLD_DOMAIN, NEW_DOMAIN);

    assertEquals((await kv.get(["authToken", NEW_DOMAIN])).value, "new-token");
    assertEquals((await kv.get(["skillInstallPrompted", NEW_DOMAIN])).value, true);
  } finally {
    kv.close();
  }
});

Deno.test("migrateDomainKeys does not re-run once migration marker exists", async () => {
  const kv = await Deno.openKv(":memory:");
  try {
    await migrateDomainKeys(kv, OLD_DOMAIN, NEW_DOMAIN);

    const marker = await kv.get(domainMigrationMarkerKey(OLD_DOMAIN, NEW_DOMAIN));
    assertNotEquals(marker.versionstamp, null);

    // Adding a key under the old domain after migration should not be migrated on future runs
    await kv.set(["authToken", OLD_DOMAIN], "late-old-token");

    await migrateDomainKeys(kv, OLD_DOMAIN, NEW_DOMAIN);

    assertEquals((await kv.get(["authToken", NEW_DOMAIN])).value, null);
  } finally {
    kv.close();
  }
});
