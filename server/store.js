import fs from "node:fs/promises";
import path from "node:path";

const dataDir = path.resolve("data");
const storePath = path.join(dataDir, "store.json");

const defaults = {
  settings: {
    suburbs: ["Braddon ACT 2612", "Lyneham ACT 2602", "Kingston ACT 2604"],
    minBedrooms: 2,
    maxBedrooms: 4,
    reminderMinutes: 60
  },
  listings: [],
  events: [],
  providerRuns: []
};

export async function readStore() {
  try {
    const raw = await fs.readFile(storePath, "utf8");
    return { ...defaults, ...JSON.parse(raw) };
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    await writeStore(defaults);
    return structuredClone(defaults);
  }
}

export async function writeStore(store) {
  await fs.mkdir(dataDir, { recursive: true });
  await fs.writeFile(storePath, `${JSON.stringify(store, null, 2)}\n`, "utf8");
}

export async function updateStore(updater) {
  const store = await readStore();
  const next = await updater(store);
  await writeStore(next);
  return next;
}

export function mergeListings(existing, incoming) {
  const byId = new Map();
  for (const listing of existing) byId.set(listing.id, listing);
  for (const listing of incoming) {
    const previous = byId.get(listing.id) ?? {};
    byId.set(listing.id, {
      ...previous,
      ...listing,
      saved: listing.saved ?? previous.saved ?? false,
      imported: Boolean(previous.imported || listing.imported),
      importedAt: listing.importedAt ?? previous.importedAt,
      notes: previous.notes ?? "",
      fetchedAt: listing.fetchedAt ?? new Date().toISOString()
    });
  }
  return [...byId.values()].sort((a, b) => {
    const aTime = Date.parse(a.fetchedAt ?? 0);
    const bTime = Date.parse(b.fetchedAt ?? 0);
    return bTime - aTime;
  });
}
