function escapeText(value = "") {
  return String(value)
    .replaceAll("\\", "\\\\")
    .replaceAll(";", "\\;")
    .replaceAll(",", "\\,")
    .replaceAll("\n", "\\n");
}

function formatIcsDate(value) {
  return new Date(value).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

function foldLine(line) {
  const chunks = [];
  let current = line;
  while (current.length > 73) {
    chunks.push(current.slice(0, 73));
    current = ` ${current.slice(73)}`;
  }
  chunks.push(current);
  return chunks.join("\r\n");
}

export function buildCalendar(events, listings, baseUrl) {
  const listingById = new Map(listings.map((listing) => [listing.id, listing]));
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Property Radar//Real Estate Calendar//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:Property Radar",
    "X-WR-CALDESC:Inspections and auctions from Property Radar"
  ];

  for (const event of events) {
    const listing = listingById.get(event.propertyId);
    const titleParts = [
      event.type === "auction" ? "Auction" : event.type === "inspection" ? "Inspection" : "Property appointment",
      listing?.address ?? event.title
    ].filter(Boolean);
    const description = [
      listing?.price,
      listing?.description,
      listing?.url ? `Listing: ${listing.url}` : "",
      event.note
    ].filter(Boolean).join("\n\n");

    lines.push(
      "BEGIN:VEVENT",
      `UID:${event.id}@property-radar.local`,
      `DTSTAMP:${formatIcsDate(new Date())}`,
      `DTSTART:${formatIcsDate(event.startsAt)}`,
      `DTEND:${formatIcsDate(event.endsAt)}`,
      `SUMMARY:${escapeText(titleParts.join(" - "))}`,
      `DESCRIPTION:${escapeText(description)}`,
      `LOCATION:${escapeText(listing?.address ?? event.location ?? "")}`,
      `URL:${escapeText(listing?.url ?? `${baseUrl}/`)}`,
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      `DESCRIPTION:${escapeText(titleParts.join(" - "))}`,
      `TRIGGER:-PT${Number(event.reminderMinutes ?? 60)}M`,
      "END:VALARM",
      "END:VEVENT"
    );
  }

  lines.push("END:VCALENDAR");
  return `${lines.map(foldLine).join("\r\n")}\r\n`;
}

export function buildSingleEventCalendar(event, listings, baseUrl) {
  return buildCalendar([event], listings, baseUrl);
}
