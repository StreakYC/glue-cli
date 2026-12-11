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

  const entriesToMigrate: Deno.KvEntry<unknown>[] = [];
  for await (const entry of kv.list({ prefix: [] })) {
    if (entry.key[0] === "migrations") {
      continue;
    }
    if (!entry.key.includes(fromDomain)) {
      continue;
    }
    entriesToMigrate.push(entry);
  }

  for (const entry of entriesToMigrate) {
    const newKey = entry.key.map((part) => (part === fromDomain ? toDomain : part));
    // Only copy if the source entry is still intact and the destination key does not already exist.
    await kv.atomic()
      .check(entry)
      .check({ key: newKey, versionstamp: null })
      .set(newKey, entry.value)
      .commit();
  }

  await kv.set(markerKey, { migratedAt: Date.now() });
}
