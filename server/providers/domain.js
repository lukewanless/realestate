import { extractJsonObjects, fetchHtml, filterListings, listingFromObject, parseLocation, parseCards, saleSlug } from "./utils.js";

export async function searchDomain(settings) {
  if (process.env.DOMAIN_API_KEY) {
    try {
      return {
        listings: filterListings(await searchDomainApi(settings), settings),
        meta: { provider: "Domain", mode: "api", ok: true }
      };
    } catch (error) {
      const fallback = await searchDomainPages(settings);
      return {
        ...fallback,
        meta: { provider: "Domain", mode: "public-page", ok: fallback.listings.length > 0, warning: `API failed: ${error.message}` }
      };
    }
  }
  return searchDomainPages(settings);
}

async function searchDomainApi(settings) {
  const results = [];
  for (const rawLocation of settings.suburbs) {
    const location = parseLocation(rawLocation);
    const response = await fetch("https://api.domain.com.au/v1/listings/residential/_search", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": process.env.DOMAIN_API_KEY
      },
      body: JSON.stringify({
        listingType: "Sale",
        minBedrooms: Number(settings.minBedrooms || 0) || undefined,
        maxBedrooms: Number(settings.maxBedrooms || 0) || undefined,
        locations: [{
          state: location.state,
          region: "",
          area: "",
          suburb: location.suburb,
          postCode: location.postcode,
          includeSurroundingSuburbs: false
        }]
      })
    });
    if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
    const body = await response.json();
    for (const item of body) {
      const listing = listingFromObject(item.listing ?? item, "Domain", rawLocation);
      if (listing) results.push(listing);
    }
  }
  return results;
}

async function searchDomainPages(settings) {
  const listings = [];
  const errors = [];
  for (const suburb of settings.suburbs) {
    const slug = saleSlug(suburb);
    const bedroomParam = bedroomRange(settings);
    const url = `https://www.domain.com.au/sale/${slug}/${bedroomParam}`;
    try {
      const html = await fetchHtml(url);
      const fromJson = extractJsonObjects(html)
        .map((object) => listingFromObject(object.listing ?? object, "Domain", suburb))
        .filter(Boolean);
      const fromCards = parseCards(html, "Domain", "www.domain.com.au", suburb);
      listings.push(...dedupe([...fromJson, ...fromCards]));
    } catch (error) {
      errors.push(`${suburb}: ${error.message}`);
    }
  }
  return {
    listings: filterListings(dedupe(listings), settings),
    meta: {
      provider: "Domain",
      mode: "public-page",
      ok: listings.length > 0,
      warning: errors.join("; ")
    }
  };
}

function bedroomRange(settings) {
  const min = Number(settings.minBedrooms || 0);
  const max = Number(settings.maxBedrooms || 0);
  if (!min && !max) return "";
  return `?bedrooms=${min || 0}-${max || "any"}`;
}

function dedupe(listings) {
  return [...new Map(listings.map((listing) => [listing.id || listing.url, listing])).values()];
}
