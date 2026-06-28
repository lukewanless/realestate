import { extractJsonObjects, fetchHtml, filterListings, listingFromObject, parseCards, saleSlug } from "./utils.js";

export async function searchAllhomes(settings) {
  const listings = [];
  const errors = [];

  for (const suburb of settings.suburbs) {
    const slug = saleSlug(suburb);
    const url = `https://www.allhomes.com.au/sale/${slug}/${bedroomQuery(settings)}`;
    try {
      const html = await fetchHtml(url);
      const fromJson = extractJsonObjects(html)
        .map((object) => listingFromObject(object.listing ?? object, "Allhomes", suburb))
        .filter(Boolean);
      const fromCards = parseCards(html, "Allhomes", "www.allhomes.com.au", suburb);
      listings.push(...dedupe([...fromJson, ...fromCards]));
    } catch (error) {
      errors.push(`${suburb}: ${error.message}`);
    }
  }

  return {
    listings: filterListings(dedupe(listings), settings),
    meta: {
      provider: "Allhomes",
      mode: "public-page",
      ok: listings.length > 0,
      warning: errors.join("; ")
    }
  };
}

function bedroomQuery(settings) {
  const min = Number(settings.minBedrooms || 0);
  const max = Number(settings.maxBedrooms || 0);
  const params = new URLSearchParams();
  if (min) params.set("bedrooms", max ? `${min}-${max}` : `${min}-any`);
  const query = params.toString();
  return query ? `?${query}` : "";
}

function dedupe(listings) {
  return [...new Map(listings.map((listing) => [listing.id || listing.url, listing])).values()];
}
