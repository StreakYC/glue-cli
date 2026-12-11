export function domainMigrationMarkerKey(fromDomain: string, toDomain: string): Deno.KvKey {
  return ["migrations", "domain", fromDomain, toDomain];
}

export async function migrateDomainKeys(
  kv: Deno.Kv,
  fromDomain: string,
  toDomain: string,
): Promise<void> {
  const markerKey = domainMigrationMarkerKey(fromDomain, toDomain);
  const alreadyMigrated = await kv.get(markerKey);
  if (alreadyMigrated.versionstamp !== null) {
    return;
  }

  const entriesToMigrate: Array<{ newKey: Deno.KvKey; value: unknown }> = [];
  for await (const entry of kv.list({ prefix: [] })) {
    if (entry.key[0] === "migrations") {
      continue;
    }
    if (!entry.key.includes(fromDomain)) {
      continue;
    }
    const newKey = entry.key.map((part) => (part === fromDomain ? toDomain : part));
    entriesToMigrate.push({ newKey, value: entry.value });
  }

  for (const { newKey, value } of entriesToMigrate) {
    // Only copy if the destination key does not already exist so we don't overwrite newer data.
    await kv.atomic()
      .check({ key: newKey, versionstamp: null })
      .set(newKey, value)
      .commit();
  }

  await kv.set(markerKey, { migratedAt: Date.now() });
}
