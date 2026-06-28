import { useEffect, useMemo, useState } from "react";
import { CalendarDays, ExternalLink, Heart, Link, Loader2, MapPin, RefreshCw, Search, Settings, Trash2 } from "lucide-react";
import { MapContainer, Marker, Popup, TileLayer, useMap } from "react-leaflet";
import L from "leaflet";

const apiBase = import.meta.env.VITE_API_BASE || "";

const markerIcon = new L.Icon({
  iconUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png",
  iconRetinaUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png",
  shadowUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png",
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  popupAnchor: [1, -34],
  shadowSize: [41, 41]
});

export default function App() {
  const [settings, setSettings] = useState(null);
  const [listings, setListings] = useState([]);
  const [providerRuns, setProviderRuns] = useState([]);
  const [events, setEvents] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [suburbDraft, setSuburbDraft] = useState("");
  const [importUrl, setImportUrl] = useState("");
  const [importMessage, setImportMessage] = useState("");
  const [viewMode, setViewMode] = useState("matches");
  const [calendarUrl, setCalendarUrl] = useState("");
  const [sampleNotice, setSampleNotice] = useState(false);

  const selected = listings.find((listing) => listing.id === selectedId) ?? listings[0];
  const displayedListings = useMemo(
    () => viewMode === "saved" ? listings.filter((listing) => listing.saved || listing.imported) : listings,
    [listings, viewMode]
  );
  const visibleListings = useMemo(() => displayedListings.filter((listing) => listing.lat && listing.lng), [displayedListings]);
  const savedCount = listings.filter((listing) => listing.saved || listing.imported).length;

  useEffect(() => {
    loadAll();
  }, []);

  async function loadAll() {
    setLoading(true);
    const [settingsResponse, listingsResponse, eventsResponse] = await Promise.all([
      fetchJson("/api/settings"),
      fetchJson("/api/listings"),
      fetchJson("/api/events")
    ]);
    setSettings(settingsResponse);
    setListings(listingsResponse.listings ?? []);
    setProviderRuns(listingsResponse.providerRuns ?? []);
    setCalendarUrl(listingsResponse.calendarUrl ?? "");
    setEvents(eventsResponse ?? []);
    setSelectedId((listingsResponse.listings ?? [])[0]?.id ?? null);
    setLoading(false);
  }

  async function saveSettings(nextSettings) {
    const saved = await fetchJson("/api/settings", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(nextSettings)
    });
    setSettings(saved);
    await loadListingsOnly();
  }

  async function loadListingsOnly() {
    const listingsResponse = await fetchJson("/api/listings");
    setListings(listingsResponse.listings ?? []);
    setProviderRuns(listingsResponse.providerRuns ?? []);
    setCalendarUrl(listingsResponse.calendarUrl ?? "");
  }

  async function refreshProviders() {
    setRefreshing(true);
    try {
      const response = await fetchJson("/api/refresh", { method: "POST" });
      setListings(response.listings ?? []);
      setProviderRuns(response.providerRuns ?? []);
      setSampleNotice(Boolean(response.usedSampleData));
      setSelectedId((response.listings ?? [])[0]?.id ?? null);
    } finally {
      setRefreshing(false);
    }
  }

  async function importListing() {
    if (!importUrl.trim()) return;
    setImporting(true);
    setImportMessage("");
    try {
      const response = await fetchJson("/api/import-url", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url: importUrl.trim() })
      });
      setListings(response.listings ?? []);
      setSelectedId(response.listing?.id ?? null);
      setViewMode("saved");
      setImportUrl("");
      setImportMessage(response.warning || "Imported and saved to shortlist.");
    } catch (error) {
      setImportMessage(error.message);
    } finally {
      setImporting(false);
    }
  }

  async function toggleSaved(listing) {
    const updated = await fetchJson(`/api/listings/${listing.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ saved: !listing.saved })
    });
    setListings((items) => items.map((item) => item.id === listing.id ? updated : item));
  }

  async function createAppointment(payload) {
    const event = await fetchJson("/api/events", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload)
    });
    setEvents((items) => [...items, event].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt)));
    window.location.href = `${apiBase}/api/events/${event.id}/ics`;
  }

  async function deleteEvent(id) {
    await fetch(`${apiBase}/api/events/${id}`, { method: "DELETE" });
    setEvents((items) => items.filter((item) => item.id !== id));
  }

  if (loading || !settings) {
    return (
      <main className="loading">
        <Loader2 className="spin" />
        <span>Loading Property Radar</span>
      </main>
    );
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <header className="brand">
          <div>
            <p className="eyebrow">Purchase search</p>
            <h1>Property Radar</h1>
          </div>
          <button className="icon-button" onClick={refreshProviders} disabled={refreshing} title="Refresh listings">
            {refreshing ? <Loader2 className="spin" /> : <RefreshCw />}
          </button>
        </header>

        <section className="panel">
          <div className="section-heading">
            <Settings size={17} />
            <h2>Search Filters</h2>
          </div>
          <label>
            Suburbs
            <div className="suburb-entry">
              <input
                value={suburbDraft}
                placeholder="Braddon ACT 2612"
                onChange={(event) => setSuburbDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && suburbDraft.trim()) {
                    saveSettings({ ...settings, suburbs: [...settings.suburbs, suburbDraft.trim()] });
                    setSuburbDraft("");
                  }
                }}
              />
              <button
                onClick={() => {
                  if (!suburbDraft.trim()) return;
                  saveSettings({ ...settings, suburbs: [...settings.suburbs, suburbDraft.trim()] });
                  setSuburbDraft("");
                }}
              >
                Add
              </button>
            </div>
          </label>
          <div className="chips">
            {settings.suburbs.map((suburb) => (
              <button
                className="chip"
                key={suburb}
                onClick={() => saveSettings({ ...settings, suburbs: settings.suburbs.filter((item) => item !== suburb) })}
                title="Remove suburb"
              >
                {suburb}
              </button>
            ))}
          </div>
          <div className="two-up">
            <label>
              Min beds
              <input
                type="number"
                min="0"
                value={settings.minBedrooms}
                onChange={(event) => saveSettings({ ...settings, minBedrooms: Number(event.target.value) })}
              />
            </label>
            <label>
              Max beds
              <input
                type="number"
                min={settings.minBedrooms}
                value={settings.maxBedrooms ?? ""}
                placeholder="Any"
                onChange={(event) => saveSettings({ ...settings, maxBedrooms: event.target.value ? Number(event.target.value) : null })}
              />
            </label>
          </div>
          <label>
            Reminder minutes
            <input
              type="number"
              min="0"
              step="5"
              value={settings.reminderMinutes}
              onChange={(event) => saveSettings({ ...settings, reminderMinutes: Number(event.target.value) })}
            />
          </label>
          <button className="primary-action" onClick={refreshProviders} disabled={refreshing}>
            <Search size={17} />
            {refreshing ? "Refreshing" : "Refresh matching listings"}
          </button>
        </section>

        <section className="panel">
          <div className="section-heading">
            <Link size={17} />
            <h2>Import Listing</h2>
          </div>
          <label>
            Domain or Allhomes URL
            <div className="suburb-entry">
              <input
                value={importUrl}
                placeholder="https://www.allhomes.com.au/..."
                onChange={(event) => setImportUrl(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") importListing();
                }}
              />
              <button onClick={importListing} disabled={importing || !importUrl.trim()}>
                {importing ? "Importing" : "Import"}
              </button>
            </div>
          </label>
          {importMessage ? <p className="form-message">{importMessage}</p> : null}
        </section>

        <section className="panel status-panel">
          <div className="section-heading">
            <CalendarDays size={17} />
            <h2>Calendar</h2>
          </div>
          <a className="feed-link" href={calendarUrl}>Subscribed feed</a>
          <p>{events.length} appointment{events.length === 1 ? "" : "s"} scheduled with reminders.</p>
          <div className="event-list">
            {events.slice(0, 4).map((event) => (
              <div className="event-row" key={event.id}>
                <div>
                  <strong>{formatDateTime(event.startsAt)}</strong>
                  <span>{event.type}</span>
                </div>
                <button className="icon-button tiny" onClick={() => deleteEvent(event.id)} title="Delete appointment">
                  <Trash2 />
                </button>
              </div>
            ))}
          </div>
        </section>

        <section className="provider-runs">
          {providerRuns.map((run) => (
            <div className={run.ok ? "run ok" : "run warn"} key={`${run.provider}-${run.at}`}>
              <strong>{run.provider}</strong>
              <span>{run.mode}</span>
              {run.warning ? <small>{run.warning}</small> : null}
            </div>
          ))}
          {sampleNotice ? <div className="run warn"><strong>Sample fallback</strong><small>No provider returned listings, so demo properties are visible.</small></div> : null}
        </section>
      </aside>

      <main className="workspace">
        <section className="map-zone">
          <MapView listings={visibleListings} selected={selected} onSelect={setSelectedId} />
        </section>
        <section className="results">
          <div className="results-header">
            <div>
              <p className="eyebrow">{viewMode === "saved" ? "Shortlist" : "Matched properties"}</p>
              <h2>{displayedListings.length} listings</h2>
            </div>
            <div className="segmented">
              <button className={viewMode === "matches" ? "active" : ""} onClick={() => setViewMode("matches")}>
                Matches
              </button>
              <button className={viewMode === "saved" ? "active" : ""} onClick={() => setViewMode("saved")}>
                Saved {savedCount}
              </button>
            </div>
          </div>
          <div className="property-list">
            {displayedListings.map((listing) => (
              <PropertyCard
                key={listing.id}
                listing={listing}
                active={selected?.id === listing.id}
                onSelect={() => setSelectedId(listing.id)}
                onSave={() => toggleSaved(listing)}
              />
            ))}
          </div>
        </section>
        <PropertyDetails
          listing={selected}
          settings={settings}
          events={events.filter((event) => event.propertyId === selected?.id)}
          onCreateAppointment={createAppointment}
          onSave={toggleSaved}
        />
      </main>
    </div>
  );
}

function MapView({ listings, selected, onSelect }) {
  const center = selected?.lat && selected?.lng ? [selected.lat, selected.lng] : listings[0] ? [listings[0].lat, listings[0].lng] : [-35.2809, 149.13];
  return (
    <MapContainer center={center} zoom={13} scrollWheelZoom className="map">
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      <MapSync center={center} />
      {listings.map((listing) => (
        <Marker
          key={listing.id}
          position={[listing.lat, listing.lng]}
          icon={markerIcon}
          eventHandlers={{ click: () => onSelect(listing.id) }}
        >
          <Popup>
            <strong>{listing.price || listing.title}</strong>
            <span className="popup-address">{listing.address}</span>
          </Popup>
        </Marker>
      ))}
    </MapContainer>
  );
}

function MapSync({ center }) {
  const map = useMap();
  useEffect(() => {
    map.setView(center, map.getZoom(), { animate: true });
  }, [center, map]);
  return null;
}

function PropertyCard({ listing, active, onSelect, onSave }) {
  return (
    <article className={active ? "property-card active" : "property-card"} onClick={onSelect}>
      <img src={listing.imageUrls?.[0] || fallbackImage(listing)} alt="" />
      <div>
        <div className="card-topline">
          <span>{listing.source}</span>
          <button className={listing.saved ? "save-button saved" : "save-button"} onClick={(event) => { event.stopPropagation(); onSave(); }} title="Save property">
            <Heart size={16} fill={listing.saved ? "currentColor" : "none"} />
          </button>
        </div>
        <h3>{listing.price || "Price not listed"}</h3>
        <p>{listing.address}</p>
        <div className="features">
          <span>{listing.bedrooms ?? "-"} bed</span>
          <span>{listing.bathrooms ?? "-"} bath</span>
          <span>{listing.parking ?? "-"} car</span>
        </div>
      </div>
    </article>
  );
}

function PropertyDetails({ listing, settings, events, onCreateAppointment, onSave }) {
  const [customStart, setCustomStart] = useState("");
  if (!listing) {
    return (
      <aside className="details empty">
        <MapPin />
        <p>Refresh listings to start mapping inspections and auctions.</p>
      </aside>
    );
  }

  const suggestedTimes = [
    ...(listing.inspections ?? []).map((time) => ({ ...time, type: "inspection" })),
    ...(listing.auctions ?? []).map((time) => ({ ...time, type: "auction", endsAt: time.endsAt ?? addMinutes(time.startsAt, 45) }))
  ].filter((time) => time.startsAt);

  return (
    <aside className="details">
      <div className="photo-strip">
        {(listing.imageUrls?.length ? listing.imageUrls : [fallbackImage(listing)]).slice(0, 4).map((image) => (
          <img key={image} src={image} alt="" />
        ))}
      </div>
      <div className="details-heading">
        <div>
          <p className="eyebrow">{listing.source}</p>
          <h2>{listing.price || "Price not listed"}</h2>
          <p>{listing.address}</p>
        </div>
        <button className={listing.saved ? "icon-button saved" : "icon-button"} onClick={() => onSave(listing)} title="Save property">
          <Heart fill={listing.saved ? "currentColor" : "none"} />
        </button>
      </div>

      <div className="feature-grid">
        <strong>{listing.bedrooms ?? "-"}<span>Beds</span></strong>
        <strong>{listing.bathrooms ?? "-"}<span>Baths</span></strong>
        <strong>{listing.parking ?? "-"}<span>Cars</span></strong>
        <strong>{listing.propertyType || "Home"}<span>Type</span></strong>
      </div>

      {listing.description ? <p className="description">{listing.description}</p> : null}

      <div className="appointment-block">
        <h3>Inspections & auctions</h3>
        {suggestedTimes.length ? suggestedTimes.map((time, index) => (
          <button
            className="appointment-option"
            key={`${time.type}-${time.startsAt}-${index}`}
            onClick={() => onCreateAppointment({
              propertyId: listing.id,
              type: time.type,
              startsAt: time.startsAt,
              endsAt: time.endsAt ?? addMinutes(time.startsAt, 30),
              reminderMinutes: settings.reminderMinutes
            })}
          >
            <CalendarDays size={16} />
            <span>{time.type}</span>
            <strong>{formatDateTime(time.startsAt)}</strong>
          </button>
        )) : <p>No structured times found yet. Add one manually from the listing page.</p>}

        <label>
          Custom appointment
          <input type="datetime-local" value={customStart} onChange={(event) => setCustomStart(event.target.value)} />
        </label>
        <button
          className="primary-action"
          disabled={!customStart}
          onClick={() => {
            onCreateAppointment({
              propertyId: listing.id,
              type: "inspection",
              startsAt: new Date(customStart).toISOString(),
              endsAt: addMinutes(new Date(customStart).toISOString(), 30),
              reminderMinutes: settings.reminderMinutes
            });
            setCustomStart("");
          }}
        >
          <CalendarDays size={17} />
          Add to calendar
        </button>
      </div>

      {events.length ? (
        <div className="scheduled">
          <h3>Scheduled</h3>
          {events.map((event) => <p key={event.id}>{formatDateTime(event.startsAt)} - {event.type}</p>)}
        </div>
      ) : null}

      <a className="external" href={listing.url} target="_blank" rel="noreferrer">
        View original listing
        <ExternalLink size={16} />
      </a>
    </aside>
  );
}

async function fetchJson(path, options) {
  const response = await fetch(`${apiBase}${path}`, options);
  if (!response.ok) {
    let message = `${response.status} ${response.statusText}`;
    try {
      const body = await response.json();
      message = body.error || message;
    } catch {
      // Keep the HTTP status fallback when the response is not JSON.
    }
    throw new Error(message);
  }
  return response.json();
}

function formatDateTime(value) {
  if (!value) return "Time on listing";
  return new Intl.DateTimeFormat("en-AU", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit"
  }).format(new Date(value));
}

function addMinutes(value, minutes) {
  return new Date(new Date(value).getTime() + minutes * 60 * 1000).toISOString();
}

function fallbackImage(listing) {
  return `https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=1000&q=80&sig=${encodeURIComponent(listing?.id ?? "home")}`;
}
