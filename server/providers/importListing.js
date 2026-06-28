import * as cheerio from "cheerio";
import { getSuburbCentre } from "../sampleData.js";
import { extractJsonObjects, fetchHtml, listingFromObject, parseLocation } from "./utils.js";

const allowedHosts = new Set([
  "allhomes.com.au",
  "www.allhomes.com.au",
  "domain.com.au",
  "www.domain.com.au"
]);

export async function importListingUrl(rawUrl) {
  const url = normaliseUrl(rawUrl);
  const source = sourceFromUrl(url);

  try {
    const html = await fetchHtml(url.toString());
    const parsed = parseListingPage(html, source, url);
    return {
      listing: {
        ...parsed,
        source,
        url: url.toString(),
        saved: true,
        imported: true,
        importedAt: new Date().toISOString(),
        fetchedAt: new Date().toISOString()
      },
      warning: parsed.importWarning
    };
  } catch (error) {
    const fallback = listingFromUrl(url, source);
    return {
      listing: {
        ...fallback,
        saved: true,
        imported: true,
        importWarning: `Could not fetch page details: ${error.message}`,
        importedAt: new Date().toISOString(),
        fetchedAt: new Date().toISOString()
      },
      warning: `Could not fetch page details: ${error.message}`
    };
  }
}

function normaliseUrl(rawUrl) {
  let url;
  try {
    url = new URL(String(rawUrl).trim());
  } catch {
    throw new Error("Enter a valid Domain or Allhomes URL.");
  }

  const host = url.hostname.toLowerCase().replace(/^m\./, "www.");
  if (!allowedHosts.has(host)) {
    throw new Error("Only Domain and Allhomes listing URLs are supported.");
  }

  url.hostname = host;
  url.hash = "";
  return url;
}

function sourceFromUrl(url) {
  return url.hostname.includes("allhomes") ? "Allhomes" : "Domain";
}

function parseListingPage(html, source, url) {
  const urlFallback = listingFromUrl(url, source);
  const objectListing = extractJsonObjects(html)
    .map((object) => listingFromObject(object.listing ?? object, source, urlFallback.address))
    .find((listing) => listing?.url || listing?.address);
  const metaListing = listingFromMeta(html, source, url, urlFallback);
  const merged = compactListing({
    ...urlFallback,
    ...objectListing,
    ...metaListing,
    id: objectListing?.id ?? urlFallback.id,
    url: url.toString(),
    imageUrls: unique([
      ...(objectListing?.imageUrls ?? []),
      ...(metaListing.imageUrls ?? []),
      ...(urlFallback.imageUrls ?? [])
    ]),
    inspections: objectListing?.inspections ?? metaListing.inspections ?? [],
    auctions: objectListing?.auctions ?? metaListing.auctions ?? []
  });

  if (!objectListing && !metaListing.hasPageSignals) {
    merged.importWarning = "Imported from the URL because structured page details were not found.";
  }

  return merged;
}

function listingFromMeta(html, source, url, fallback) {
  const $ = cheerio.load(html);
  const title = cleanText($("meta[property='og:title']").attr("content") || $("title").first().text());
  const description = cleanText($("meta[property='og:description']").attr("content") || $("meta[name='description']").attr("content"));
  const imageUrls = unique([
    $("meta[property='og:image']").attr("content"),
    $("meta[name='twitter:image']").attr("content"),
    ...$("img").map((_, img) => $(img).attr("src") || $(img).attr("data-src")).get()
  ].filter(Boolean)).slice(0, 6);
  const text = `${title} ${description} ${url.pathname}`;
  const features = inferFeatures(text);
  const location = inferLocation(`${title} ${description}`, fallback);
  const [lat, lng] = getSuburbCentre(location.suburb || fallback.suburb);

  return {
    id: fallback.id,
    source,
    title: title || fallback.title,
    address: inferAddressFromTitle(title, location.suburb) || fallback.address,
    suburb: location.suburb || fallback.suburb,
    state: location.state || fallback.state,
    postcode: location.postcode || fallback.postcode,
    price: inferPrice(text) || fallback.price,
    bedrooms: features.bedrooms ?? fallback.bedrooms,
    bathrooms: features.bathrooms ?? fallback.bathrooms,
    parking: features.parking ?? fallback.parking,
    propertyType: fallback.propertyType,
    url: url.toString(),
    imageUrls,
    lat: fallback.lat || lat,
    lng: fallback.lng || lng,
    inspections: [],
    auctions: /auction/i.test(text) ? [{ startsAt: "", location: "See listing" }] : [],
    description,
    hasPageSignals: Boolean(title || description || imageUrls.length)
  };
}

function listingFromUrl(url, source) {
  const id = `${source.toLowerCase()}-${url.searchParams.get("tid") ?? url.pathname.match(/\d{6,}/)?.[0] ?? stableId(url.toString())}`;
  const pathParts = url.pathname.split("/").filter(Boolean);
  const slug = pathParts[pathParts.length - 1] ?? "";
  const words = slug
    .replace(/\d{6,}$/g, "")
    .replace(/-\d+$/g, "")
    .split("-")
    .filter(Boolean);
  const postcode = words.find((word) => /^\d{4}$/.test(word)) ?? "";
  const stateIndex = words.findIndex((word) => /^(act|nsw|vic|qld|sa|wa|tas|nt)$/i.test(word));
  const state = stateIndex >= 0 ? words[stateIndex].toUpperCase() : "";
  const suburbWords = stateIndex > 0 ? words.slice(Math.max(0, stateIndex - 2), stateIndex) : [];
  const suburb = titleCase(suburbWords.join(" ")) || "Imported";
  const addressWords = stateIndex > 0 ? words.slice(0, stateIndex) : words;
  const address = titleCase(addressWords.join(" ")) || `${source} listing`;
  const features = inferFeatures(slug);
  const [lat, lng] = getSuburbCentre(suburb);

  return {
    id,
    source,
    title: address,
    address: tidyAddress(address, suburb),
    suburb,
    state,
    postcode,
    price: inferPrice(slug),
    bedrooms: features.bedrooms,
    bathrooms: features.bathrooms,
    parking: features.parking,
    propertyType: "",
    url: url.toString(),
    imageUrls: [],
    lat,
    lng,
    inspections: [],
    auctions: [],
    description: "Manually imported listing. Open the original listing for any details that could not be extracted.",
    fetchedAt: new Date().toISOString()
  };
}

function inferLocation(text, fallback) {
  const suburbStatePostcode = text.match(/([A-Za-z][A-Za-z\s'-]{2,})\s+(ACT|NSW|VIC|QLD|SA|WA|TAS|NT)\s+(\d{4})/i);
  if (!suburbStatePostcode) return fallback;
  return parseLocation(`${suburbStatePostcode[1]} ${suburbStatePostcode[2]} ${suburbStatePostcode[3]}`);
}

function inferAddressFromTitle(title, suburb) {
  if (!title) return "";
  const withoutBrand = title.replace(/\s*[-|]\s*(Domain|Allhomes).*$/i, "");
  if (!suburb) return withoutBrand;
  const suburbIndex = withoutBrand.toLowerCase().indexOf(suburb.toLowerCase());
  return tidyAddress(suburbIndex >= 0 ? withoutBrand.slice(0, suburbIndex + suburb.length) : withoutBrand, suburb);
}

function inferFeatures(text) {
  return {
    bedrooms: numberFrom(text.match(/(\d+)\s*[- ]?\s*(?:bed|beds|bedroom|bedrooms|br)\b/i)?.[1]),
    bathrooms: numberFrom(text.match(/(\d+)\s*[- ]?\s*(?:bath|baths|bathroom|bathrooms)\b/i)?.[1]),
    parking: numberFrom(text.match(/(\d+)\s*[- ]?\s*(?:car|cars|garage|parking|carspace|carspaces)\b/i)?.[1])
  };
}

function inferPrice(text) {
  return text.match(/(?:Auction|Contact Agent|By Negotiation|\$[\d,.]+[mkK+]*)/i)?.[0] ?? "";
}

function compactListing(listing) {
  return Object.fromEntries(Object.entries(listing).filter(([, value]) => value !== undefined));
}

function unique(items) {
  return [...new Set(items.filter(Boolean))];
}

function cleanText(value = "") {
  return String(value).replace(/\s+/g, " ").trim();
}

function numberFrom(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function tidyAddress(address, suburb) {
  return cleanText(address)
    .replace(new RegExp(`([^,\\s])(${escapeRegExp(suburb)})$`, "i"), "$1, $2")
    .trim();
}

function titleCase(value) {
  return cleanText(value)
    .split(" ")
    .map((word) => word ? `${word[0].toUpperCase()}${word.slice(1)}` : "")
    .join(" ");
}

function stableId(value) {
  let hash = 0;
  for (const char of value) hash = ((hash << 5) - hash + char.charCodeAt(0)) | 0;
  return Math.abs(hash).toString(16);
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
