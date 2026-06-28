# Property Radar

A local dashboard for Australian purchase listings from Domain and Allhomes, centred around a single map, search filters, inspection/auction details, and iCalendar reminders.

## Run

```bash
pnpm install
pnpm dev
```

Open the Vite URL shown in the terminal, usually `http://localhost:5173`.

## Calendar on iPhone

The app exposes:

- `GET /calendar.ics` for a subscribed calendar feed.
- `GET /api/events/:id/ics` for a single appointment download.

For an iPhone to auto-refresh reminders, deploy or tunnel the Express server and set `PUBLIC_BASE_URL` to that reachable HTTPS URL. Then subscribe to `https://your-host/calendar.ics` in iOS Calendar. Each event includes a `VALARM` reminder.

## Data sources

Domain has an official Developer API for residential sale listing search. This app includes a provider shape ready for credentials and a conservative public-page fallback for development. Allhomes currently uses a public-page adapter. Scraped pages can change at any time, so provider code is intentionally isolated under `server/providers/`.
