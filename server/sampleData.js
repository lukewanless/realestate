const sampleImages = [
  "https://images.unsplash.com/photo-1605276374104-dee2a0ed3cd6?auto=format&fit=crop&w=1200&q=80",
  "https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=1200&q=80",
  "https://images.unsplash.com/photo-1600607687939-ce8a6c25118c?auto=format&fit=crop&w=1200&q=80"
];

const suburbCentres = {
  braddon: [-35.2707, 149.1357],
  lyneham: [-35.2524, 149.1244],
  kingston: [-35.3157, 149.1415],
  turner: [-35.2668, 149.1246],
  "newtown": [-33.8983, 151.1773],
  "surry hills": [-33.8861, 151.2111]
};

function parseSuburb(value) {
  return String(value).replace(/\b(ACT|NSW|VIC|QLD|SA|WA|TAS|NT)\b.*/i, "").trim();
}

export function getSuburbCentre(suburb) {
  return suburbCentres[String(suburb).toLowerCase()] ?? [-35.2809, 149.13];
}

export function sampleListings(settings) {
  const suburbs = settings.suburbs.length ? settings.suburbs : ["Braddon ACT 2612"];
  const minBedrooms = Number(settings.minBedrooms || 2);
  const now = new Date();

  return suburbs.slice(0, 3).map((rawSuburb, index) => {
    const suburb = parseSuburb(rawSuburb);
    const [lat, lng] = getSuburbCentre(suburb);
    const id = `sample-${suburb.toLowerCase().replace(/\s+/g, "-")}-${index}`;
    const inspectionStart = new Date(now.getTime() + (index + 1) * 36 * 60 * 60 * 1000);
    const auctionTime = new Date(now.getTime() + (index + 8) * 24 * 60 * 60 * 1000);

    return {
      id,
      source: "Sample",
      title: `${minBedrooms + index} bedroom home near ${suburb}`,
      address: `${12 + index * 7} Example Street, ${suburb}`,
      suburb,
      state: rawSuburb.match(/\b(ACT|NSW|VIC|QLD|SA|WA|TAS|NT)\b/i)?.[1]?.toUpperCase() ?? "ACT",
      postcode: rawSuburb.match(/\b\d{4}\b/)?.[0] ?? "",
      price: index === 0 ? "Auction" : `$${(780 + index * 115).toLocaleString()}k+`,
      bedrooms: minBedrooms + index,
      bathrooms: 1 + (index % 2),
      parking: index + 1,
      propertyType: index === 1 ? "Apartment" : "House",
      url: "https://www.domain.com.au/",
      imageUrls: [sampleImages[index % sampleImages.length]],
      lat: lat + index * 0.004,
      lng: lng + index * 0.004,
      inspections: [
        {
          startsAt: inspectionStart.toISOString(),
          endsAt: new Date(inspectionStart.getTime() + 30 * 60 * 1000).toISOString()
        }
      ],
      auctions: [
        {
          startsAt: auctionTime.toISOString(),
          location: "On site"
        }
      ],
      description: "Development sample shown because no provider returned listings yet. Configure suburbs, then refresh providers.",
      fetchedAt: now.toISOString(),
      isSample: true
    };
  });
}
