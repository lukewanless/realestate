import * as cheerio from "cheerio";
import { getSuburbCentre } from "../sampleData.js";

export function parseLocation(raw) {
  const value = String(raw).trim();
  const state = value.match(/\b(ACT|NSW|VIC|QLD|SA|WA|TAS|NT)\b/i)?.[1]?.toUpperCase() ?? "";
  const postcode = value.match(/\b\d{4}\b/)?.[0] ?? "";
  const suburb = value
    .replace(/\b(ACT|NSW|VIC|QLD|SA|WA|TAS|NT)\b/gi, "")
    .replace(/\b\d{4}\b/g, "")
    .replace(/[,]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return { suburb, state, postcode };
}

export function saleSlug(raw) {
  const { suburb, state, postcode } = parseLocation(raw);
  return [suburb, state, postcode]
    .filter(Boolean)
    .join(" ")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export async function fetchHtml(url) {
  const response = await fetch(url, {
    headers: {
      "accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      "accept-language": "en-AU,en;q=0.9",
      "cache-control": "no-cache",
      "user-agent": "PropertyRadar/0.1 (+local personal search dashboard)"
    }
  });
  if (!response.ok) {
    throw new Error(`${response.status} ${response.statusText}`);
  }
  return response.text();
}

export function extractJsonObjects(html) {
  const $ = cheerio.load(html);
  const roots = [];
  $("script[type='application/ld+json'], script#__NEXT_DATA__").each((_, script) => {
    const raw = $(script).text().trim();
    if (!raw) return;
    try {
      roots.push(JSON.parse(raw));
    } catch {
      // Ignore page scripts that are not standalone JSON.
    }
  });

  const objects = [];
  const visit = (value) => {
    if (!value || typeof value !== "object") return;
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    objects.push(value);
    Object.values(value).forEach(visit);
  };
  roots.forEach(visit);
  return objects;
}

export function parseCards(html, source, listingHost, fallbackSuburb) {
  const $ = cheerio.load(html);
  const byUrl = new Map();
  const fallback = parseLocation(fallbackSuburb);
  const [baseLat, baseLng] = getSuburbCentre(fallback.suburb);

  $("a[href]").each((index, anchor) => {
    const href = $(anchor).attr("href") ?? "";
    const absoluteUrl = href.startsWith("http") ? href : `https://${listingHost}${href.startsWith("/") ? href : `/${href}`}`;
    if (!absoluteUrl.includes(listingHost) || !/\d{6,}/.test(absoluteUrl)) return;
    if (/\/news\/|\/advice\/|\/living\//.test(absoluteUrl)) return;

    const card = $(anchor).closest("article, li, [data-testid], .css-1qp9106, div").first();
    const text = card.text().replace(/\s+/g, " ").trim() || $(anchor).text().replace(/\s+/g, " ").trim();
    if (!text || byUrl.has(absoluteUrl)) return;

    const image = card.find("img").map((_, img) => $(img).attr("src") || $(img).attr("data-src")).get().find(Boolean);
    const bedrooms = numberFrom(text.match(/(\d+)\s*(?:bed|beds|bedroom|bedrooms)/i)?.[1]);
    const bathrooms = numberFrom(text.match(/(\d+)\s*(?:bath|baths|bathroom|bathrooms)/i)?.[1]);
    const parking = numberFrom(text.match(/(\d+)\s*(?:car|cars|parking|garage)/i)?.[1]);
    const price = text.match(/(?:Auction|Contact Agent|By Negotiation|\$[\d,.]+[mkK+]*)/i)?.[0] ?? "";
    const address = inferAddress(text, fallback.suburb);

    byUrl.set(absoluteUrl, {
      id: `${source.toLowerCase()}-${absoluteUrl.match(/\d{6,}/)?.[0] ?? index}`,
      source,
      title: address || `${fallback.suburb} property`,
      address: address || fallback.suburb,
      suburb: fallback.suburb,
      state: fallback.state,
      postcode: fallback.postcode,
      price,
      bedrooms,
      bathrooms,
      parking,
      propertyType: "",
      url: absoluteUrl,
      imageUrls: image ? [image] : [],
      lat: baseLat + index * 0.0015,
      lng: baseLng + index * 0.0015,
      inspections: parseInspectionText(text),
      auctions: parseAuctionText(text),
      description: text.slice(0, 360),
      fetchedAt: new Date().toISOString()
    });
  });

  return [...byUrl.values()];
}

export function listingFromObject(object, source, fallbackSuburb) {
  const details = object.propertyDetails ?? object.property ?? object.address ?? {};
  const media = object.media ?? object.images ?? object.photos ?? [];
  const url = object.listingSlug
    ? `https://www.domain.com.au/${object.listingSlug}`
    : object.url ?? object.canonicalUrl ?? object.webUrl ?? object.listingUrl;
  const numericId = object.id ?? object.listingId ?? object.adId;
  if (!url && !numericId) return null;
  if (String(url).includes("/ah/research/")) return null;
  if (source === "Allhomes" && url && !String(url).includes("tid=")) return null;

  const fallback = parseLocation(fallbackSuburb);
  const suburb = details.suburb ?? object.suburb ?? fallback.suburb;
  const [lat, lng] = getSuburbCentre(suburb);
  const displayAddress = details.displayableAddress ?? details.displayAddress ?? object.address ?? object.name ?? "";
  const rawText = [
    object.headline,
    object.title,
    displayAddress,
    object.summaryDescription,
    object.description,
    url
  ].filter(Boolean).join(" ");
  const inferred = inferFeatures(rawText);

  return {
    id: `${source.toLowerCase()}-${numericId ?? String(url).match(/\d{6,}/)?.[0]}`,
    source,
    title: object.headline ?? object.title ?? displayAddress ?? `${suburb} property`,
    address: tidyAddress(displayAddress || `${suburb}${fallback.state ? ` ${fallback.state}` : ""}`, suburb),
    suburb,
    state: details.state ?? fallback.state,
    postcode: details.postcode ?? fallback.postcode,
    price: object.priceDetails?.displayPrice ?? object.price ?? object.displayPrice ?? "",
    bedrooms: numberFrom(details.bedrooms ?? object.bedrooms) ?? inferred.bedrooms,
    bathrooms: numberFrom(details.bathrooms ?? object.bathrooms) ?? inferred.bathrooms,
    parking: numberFrom(details.carspaces ?? details.parking ?? object.carspaces) ?? inferred.parking,
    propertyType: details.propertyType ?? object.propertyType ?? "",
    url: absoluteListingUrl(url, source),
    imageUrls: normaliseImages(media),
    lat: Number(details.latitude ?? object.latitude ?? lat),
    lng: Number(details.longitude ?? object.longitude ?? lng),
    inspections: normaliseInspections(object.inspectionSchedule ?? object.inspections),
    auctions: normaliseAuctions(object.auctionSchedule ?? object.auction),
    description: stripHtml(object.summaryDescription ?? object.description ?? ""),
    fetchedAt: new Date().toISOString()
  };
}

export function filterListings(listings, settings) {
  const locations = settings.suburbs.map(parseLocation);
  return listings.filter((listing) => {
    if (Number(settings.minBedrooms || 0) > 0 && !listing.bedrooms) return false;
    if (listing.bedrooms && Number(listing.bedrooms) < Number(settings.minBedrooms || 0)) return false;
    if (settings.maxBedrooms && !listing.bedrooms) return false;
    if (settings.maxBedrooms && listing.bedrooms && Number(listing.bedrooms) > Number(settings.maxBedrooms)) return false;
    return locations.some(({ suburb, state, postcode }) => {
      const suburbOk = !suburb || String(listing.suburb || listing.address).toLowerCase().includes(suburb.toLowerCase());
      const stateOk = !state || !listing.state || String(listing.state).toUpperCase() === state;
      const postcodeOk = !postcode || !listing.postcode || String(listing.postcode) === postcode;
      return suburbOk && stateOk && postcodeOk;
    });
  });
}

function inferAddress(text, suburb) {
  const suburbIndex = text.toLowerCase().indexOf(suburb.toLowerCase());
  if (suburbIndex === -1) return "";
  const start = Math.max(0, text.lastIndexOf(" ", Math.max(0, suburbIndex - 60)));
  return tidyAddress(text.slice(start, suburbIndex + suburb.length).replace(/^(New|Premium|Auction)\s+/i, "").trim(), suburb);
}

function numberFrom(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function normaliseImages(media) {
  const items = Array.isArray(media) ? media : [media];
  return items
    .map((item) => typeof item === "string" ? item : item?.url ?? item?.src ?? item?.uri)
    .filter(Boolean)
    .slice(0, 6);
}

function normaliseInspections(schedule) {
  if (!schedule) return [];
  const times = Array.isArray(schedule) ? schedule : schedule.times ?? [];
  return times.map((time) => ({
    startsAt: time.openingTime ?? time.startsAt ?? time.start,
    endsAt: time.closingTime ?? time.endsAt ?? time.end
  })).filter((time) => time.startsAt);
}

function normaliseAuctions(schedule) {
  if (!schedule) return [];
  const items = Array.isArray(schedule) ? schedule : [schedule];
  return items.map((auction) => ({
    startsAt: auction.time ?? auction.startsAt ?? auction.start,
    location: auction.auctionLocation ?? auction.location ?? "On site"
  })).filter((auction) => auction.startsAt);
}

function parseInspectionText() {
  return [];
}

function parseAuctionText(text) {
  return /auction/i.test(text) ? [{ startsAt: "", location: "See listing" }] : [];
}

function inferFeatures(text) {
  return {
    bedrooms: numberFrom(text.match(/(\d+)\s*[- ]?\s*(?:bed|beds|bedroom|bedrooms|br)\b/i)?.[1]),
    bathrooms: numberFrom(text.match(/(\d+)\s*[- ]?\s*(?:bath|baths|bathroom|bathrooms)\b/i)?.[1]),
    parking: numberFrom(text.match(/(\d+)\s*[- ]?\s*(?:car|cars|garage|parking|carspace|carspaces)\b/i)?.[1])
  };
}

function tidyAddress(address, suburb) {
  return String(address)
    .replace(/\s+/g, " ")
    .replace(new RegExp(`([^,\\s])(${escapeRegExp(suburb)})$`, "i"), "$1, $2")
    .trim();
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function absoluteListingUrl(url, source) {
  if (!url) return "";
  if (String(url).startsWith("http")) return String(url);
  const host = source === "Allhomes" ? "www.allhomes.com.au" : "www.domain.com.au";
  return `https://${host}/${String(url).replace(/^\//, "")}`;
}

function stripHtml(value) {
  return String(value).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}
