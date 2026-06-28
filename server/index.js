import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildCalendar, buildSingleEventCalendar } from "./calendar.js";
import { mergeListings, readStore, updateStore } from "./store.js";
import { sampleListings } from "./sampleData.js";
import { searchAllhomes } from "./providers/allhomes.js";
import { searchDomain } from "./providers/domain.js";
import { importListingUrl } from "./providers/importListing.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const port = Number(process.env.PORT || 4321);
const baseUrl = process.env.PUBLIC_BASE_URL || `http://localhost:${port}`;

app.use(express.json({ limit: "1mb" }));

app.get("/api/settings", async (_request, response) => {
  const store = await readStore();
  response.json(store.settings);
});

app.put("/api/settings", async (request, response) => {
  const next = await updateStore((store) => {
    store.settings = sanitiseSettings({ ...store.settings, ...request.body });
    store.listings = filterForSettings(store.listings, store.settings);
    return store;
  });
  response.json(next.settings);
});

app.get("/api/listings", async (_request, response) => {
  const store = await readStore();
  response.json({
    listings: filterForSettings(store.listings, store.settings),
    providerRuns: store.providerRuns,
    settings: store.settings,
    calendarUrl: `${baseUrl}/calendar.ics`
  });
});

app.post("/api/refresh", async (_request, response) => {
  const store = await readStore();
  const settings = sanitiseSettings(store.settings);
  const runs = await Promise.allSettled([searchDomain(settings), searchAllhomes(settings)]);
  const providerRuns = runs.map((run, index) => {
    if (run.status === "fulfilled") return { ...run.value.meta, at: new Date().toISOString() };
    return {
      provider: index === 0 ? "Domain" : "Allhomes",
      mode: "public-page",
      ok: false,
      warning: run.reason?.message ?? "Provider failed",
      at: new Date().toISOString()
    };
  });
  const incoming = runs.flatMap((run) => run.status === "fulfilled" ? run.value.listings : []);
  const listings = incoming.length || process.env.ALLOW_SAMPLE_DATA === "false"
    ? incoming
    : sampleListings(settings);

  const next = await updateStore((current) => ({
    ...current,
    settings,
    listings: filterForSettings(mergeListings(current.listings, listings), settings),
    providerRuns
  }));

  response.json({
    listings: next.listings,
    providerRuns: next.providerRuns,
    usedSampleData: listings.some((listing) => listing.isSample)
  });
});

app.patch("/api/listings/:id", async (request, response) => {
  const next = await updateStore((store) => {
    store.listings = store.listings.map((listing) => listing.id === request.params.id ? { ...listing, ...request.body } : listing);
    return store;
  });
  response.json(next.listings.find((listing) => listing.id === request.params.id));
});

app.post("/api/import-url", async (request, response) => {
  try {
    const imported = await importListingUrl(request.body.url);
    const next = await updateStore((store) => ({
      ...store,
      listings: mergeListings(store.listings, [imported.listing])
    }));
    response.status(201).json({
      listing: next.listings.find((listing) => listing.id === imported.listing.id),
      listings: filterForSettings(next.listings, next.settings),
      warning: imported.warning
    });
  } catch (error) {
    response.status(400).json({ error: error.message });
  }
});

app.get("/api/events", async (_request, response) => {
  const store = await readStore();
  response.json(store.events);
});

app.post("/api/events", async (request, response) => {
  const startsAt = new Date(request.body.startsAt);
  const endsAt = request.body.endsAt ? new Date(request.body.endsAt) : new Date(startsAt.getTime() + 30 * 60 * 1000);
  if (Number.isNaN(startsAt.getTime())) {
    response.status(400).json({ error: "startsAt is required" });
    return;
  }

  const event = {
    id: `evt_${Date.now()}_${Math.random().toString(16).slice(2)}`,
    propertyId: request.body.propertyId,
    type: request.body.type ?? "inspection",
    title: request.body.title ?? "Property appointment",
    startsAt: startsAt.toISOString(),
    endsAt: endsAt.toISOString(),
    reminderMinutes: Number(request.body.reminderMinutes ?? 60),
    note: request.body.note ?? "",
    createdAt: new Date().toISOString()
  };

  const next = await updateStore((store) => {
    store.events = [...store.events, event].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
    return store;
  });
  response.status(201).json(next.events.find((item) => item.id === event.id));
});

app.delete("/api/events/:id", async (request, response) => {
  await updateStore((store) => {
    store.events = store.events.filter((event) => event.id !== request.params.id);
    return store;
  });
  response.status(204).end();
});

app.get("/calendar.ics", async (_request, response) => {
  const store = await readStore();
  response.type("text/calendar").send(buildCalendar(store.events, store.listings, baseUrl));
});

app.get("/api/events/:id/ics", async (request, response) => {
  const store = await readStore();
  const event = store.events.find((item) => item.id === request.params.id);
  if (!event) {
    response.status(404).json({ error: "Event not found" });
    return;
  }
  response
    .type("text/calendar")
    .attachment(`${event.id}.ics`)
    .send(buildSingleEventCalendar(event, store.listings, baseUrl));
});

if (process.env.NODE_ENV === "production") {
  const distPath = path.resolve(__dirname, "../dist");
  app.use(express.static(distPath));
  app.get("*", (_request, response) => response.sendFile(path.join(distPath, "index.html")));
}

app.listen(port, () => {
  console.log(`Property Radar API listening on ${baseUrl}`);
});

function sanitiseSettings(settings) {
  const suburbs = Array.isArray(settings.suburbs)
    ? settings.suburbs.map((item) => String(item).trim()).filter(Boolean)
    : String(settings.suburbs ?? "").split(",").map((item) => item.trim()).filter(Boolean);
  return {
    suburbs: suburbs.length ? suburbs : ["Braddon ACT 2612"],
    minBedrooms: Math.max(0, Number(settings.minBedrooms || 0)),
    maxBedrooms: settings.maxBedrooms ? Math.max(Number(settings.minBedrooms || 0), Number(settings.maxBedrooms)) : null,
    reminderMinutes: Math.max(0, Number(settings.reminderMinutes ?? 60))
  };
}

function filterForSettings(listings, settings) {
  const suburbTerms = settings.suburbs.map((item) => item.replace(/\b(ACT|NSW|VIC|QLD|SA|WA|TAS|NT)\b|\b\d{4}\b/gi, "").trim().toLowerCase());
  return listings.filter((listing) => {
    if (listing.saved || listing.imported) return true;
    const bedrooms = Number(listing.bedrooms || 0);
    if (Number(settings.minBedrooms || 0) > 0 && !bedrooms) return false;
    if (bedrooms && bedrooms < Number(settings.minBedrooms || 0)) return false;
    if (settings.maxBedrooms && !bedrooms) return false;
    if (settings.maxBedrooms && bedrooms && bedrooms > Number(settings.maxBedrooms)) return false;
    return suburbTerms.some((term) => `${listing.suburb} ${listing.address}`.toLowerCase().includes(term));
  });
}
