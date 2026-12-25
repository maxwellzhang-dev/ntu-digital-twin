# NTU 3D Campus Digital Twin

![NTU 3D Digital Twin](images/digital-twin-overview.jpg)

A live 3D map of the Nanyang Technological University campus: public buses at their real GPS positions, haze, rain and lightning, and which pools and courts are likely closed because of them.

Adapted from [jarrettyeo/nus-digital-twin-map-workshop](https://github.com/jarrettyeo/nus-digital-twin-map-workshop). The architecture and file layout follow the original. The data layer is rebuilt for NTU, and the haze, rain, lightning, facility status and real-world imagery features are new.

## Features

- **3D campus**: OpenStreetMap footprints and floor counts for 354 buildings inside the campus boundary, on MapLibre GL.
- **Live buses**: services 179 and 199 from the LTA DataMall Bus Arrival API, drawn as Three.js models at their reported GPS position.
- **Campus shuttles**: routes, stops and timetable status only. NTU publishes no live shuttle feed, so no vehicles are drawn.
- **Air and weather**: 24-hour PSI, PM2.5, rain at the on-campus NEA gauge, and lightning strikes.
- **Facility status**: pools and outdoor courts are marked open or closed from NTU's published haze and rain rules, plus a reference lightning rule.
- **Energy view**: ranked buildings and a 12-month breakdown. *The energy figures are simulated*, because no public per-building data exists.
- **Satellite and Real 3D**: Esri imagery, and optional Google Photorealistic 3D Tiles with routes and buses draped onto the mesh.

| Satellite mode | Energy mode |
|---|---|
| ![Satellite](images/satellite-mode.jpg) | ![Energy](images/energy-mode.jpg) |

| Real 3D mode (Google Photorealistic 3D Tiles) | Live 3D bus |
|---|---|
| ![Real 3D](images/real-3d-mode.jpg) | ![Live 3D bus](images/live-bus-3d.png) |

## Architecture

```
 ┌────────────────────────────── Data sources ──────────────────────────────┐
 │ OpenStreetMap (Overpass)   LTA DataMall          NEA via data.gov.sg      │
 │  buildings · facilities     v3 BusArrival         PSI · PM2.5 · rainfall   │
 │  shuttle & bus routes       (live GPS, load)      lightning                │
 │        │ one-off snapshot          │ 20 s cache          │ 60 s cache       │
 │        ▼ scripts/fetch-osm.ts      │                     │                  │
 │   data/*.json (committed)          │                     │   Google Map     │
 └────────┼───────────────────────────┼─────────────────────┼───Tiles API─────┘
          ▼                           ▼                     ▼        │ (browser)
 ┌──────────────────────── Next.js 16 route handlers ─────────────────┼──────┐
 │ /api/buildings  /api/facilities  /api/transit/stops   ('use cache')│      │
 │ /api/transit/buses  /api/environment                  (request time)      │
 │ lib/digitaltwin.ts  lib/transit.ts  lib/environment.ts                    │
 └────────────────────────────────────┬──────────────────────────────┼──────┘
                                      ▼                              ▼
 ┌──────────────────────── Client (MapLibre GL + Three.js + deck.gl) ─────────┐
 │ 3D buildings · energy pillars · routes · facilities · lightning · haze     │
 │ Three.js 3D buses │ satellite raster │ Google 3D tiles + draped overlays   │
 │ HUD: Air & Weather · Live Transit · Energy chart · Building inspector      │
 └────────────────────────────────────────────────────────────────────────────┘
```

## What changed vs. the NUS original

| NUS original | NTU version | Why |
|---|---|---|
| `nus-digital-twin.com` buildings API (points only) | OSM snapshot of real footprints and floor counts inside the campus boundary | No NTU equivalent exists. OSM gives real shapes instead of 36 m squares |
| NUS transit proxy (ETA-estimated positions) | LTA DataMall v3 BusArrival (real GPS) | No NTU shuttle feed exists, while LTA gives real coordinates for public buses |
| `export const revalidate = 3600` | `'use cache'` + `cacheLife('hours')` | Next.js 16 with `cacheComponents` rejects route segment configs |
| `import maplibregl from 'maplibre-gl'` | `import * as maplibregl` + `setWorkerUrl` | MapLibre v6 has no default export, and Turbopack breaks its worker URL |
| — | Haze, rain, lightning and facility status | Real-time NEA data and NTU's published rules |
| — | Satellite & Google Photorealistic 3D | Real-world imagery |

## Run it

Requires Node.js 20+.

```bash
npm install
cp .env.example .env.local   # add your LTA key
npm run dev
```

Open <http://localhost:3000>. Buses run from about 05:30 to 00:30.

### Environment variables (`.env.local`)

```bash
cp .env.example .env.local
```

| Variable | Required | Where to get it |
|---|---|---|
| `LTA_ACCOUNT_KEY` | Yes (live buses) | [LTA DataMall](https://datamall.lta.gov.sg/content/datamall/en/request-for-api.html), usually emailed within a day |
| `LTA_DATAMALL_API` | Yes | `https://datamall2.mytransport.sg/ltaodataservice` |
| `DATA_GOV_API_KEY` | Optional | [data.gov.sg](https://data.gov.sg) developer portal |
| `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` | Optional (Real 3D) | Google Cloud Console → enable **Map Tiles API** → create an API key → restrict it by HTTP referrer |

`.env.local` is git-ignored, so never commit real keys.

### Real 3D (Google Photorealistic 3D Tiles)

1. In [Google Cloud Console](https://console.cloud.google.com/), create a project and enable billing (the free monthly quota covers personal use).
2. Enable **Map Tiles API**.
3. Create an **API key** and restrict it to **HTTP referrers** (`http://localhost:3000/*` and your deployed domain) and to the Map Tiles API.
4. Put it in `.env.local` as `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY`, then restart `npm run dev` (`NEXT_PUBLIC_` variables are read at startup).
5. Open the app at **http://localhost:3000** (the referrer must match the key restriction) and click **Real 3D**. Our own extrusions, labels and Three.js buses are hidden. Routes, stops, facilities and lightning are re-drawn by deck.gl and draped onto Google's mesh, and the live buses stay 3D models sitting on the real roads. Switching off restores the normal view.

> [!TIP]
> When you create the key, Google's console accepts `localhost:3000/*` but may reject raw-IP referrers such as `127.0.0.1`. A brand-new key or restriction can return HTTP 403 for a few minutes until it propagates.

## Tests

```bash
npm test
```

The tests replace the NEA API with fixed readings and check the closure rules: PSI at 200 and 201, rain at the campus gauge only, lightning by age and distance, and what happens when the API stops answering. CI runs them with a type check and a production build.

## Data Sources & API Reference

### 1. LTA DataMall: Bus Arrival v3 (live GPS)
* **Endpoint**: `https://datamall2.mytransport.sg/ltaodataservice/v3/BusArrival?BusStopCode=<code>`
* **Auth**: header `AccountKey: <LTA_ACCOUNT_KEY>`. The key is free: [request one here](https://datamall.lta.gov.sg/content/datamall/en/request-for-api.html). Only the **API Account Key** is needed. The *Extended OBU Library SDK* key LTA may also send is for in-vehicle ERP units and is not used here.
* **Response**: `Services[].NextBus{,2,3}` with `EstimatedArrival`, `Monitored` (1 = live GPS), `Latitude`/`Longitude` (strings, `"0.0"` when unmonitored), `Load` (`SEA`/`SDA`/`LSD`) and `Type` (`SD`/`DD`/`BD`).
* **How we use it**: we poll 9 in-campus stops (`27011 27031 27051 27061 27211 27241 27261 27281 27311`), keep services 179/179A/179B/199, and dedupe each bus by service and coordinates (the same bus appears at several stops). Results are cached server-side for 20 s, which works out to roughly 27 requests per minute.

### 2. NEA real-time data (data.gov.sg, no key required)
| Data | Endpoint | Field used |
|---|---|---|
| PSI | `https://api-open.data.gov.sg/v2/real-time/api/psi` | `psi_twenty_four_hourly.west` (NTU is in the **west** region) |
| PM2.5 | `https://api-open.data.gov.sg/v2/real-time/api/pm25` | `pm25_one_hourly.west` |
| Rain | `https://api-open.data.gov.sg/v2/real-time/api/rainfall` | station **S44 Nanyang Avenue** (on campus), mm per 5 min |
| Lightning | `https://api-open.data.gov.sg/v2/real-time/api/weather?api=lightning&date=<SGT>` | `records[].item.readings[]` → `{ location, type: C/G, datetime }` |

data.gov.sg rate-limits anonymous bursts (HTTP 429 after about 5 quick calls). The server caches results for 60 s and falls back to the last good reading (shown as *stale*). An optional `DATA_GOV_API_KEY` raises the limit.

### 3. Facility status rules
| Trigger | Rule | Source |
|---|---|---|
| Haze | Outdoor and non-air-conditioned sports facilities **close when 24-hr PSI > 200** | **NTU official**: [NTU Haze Response Guidelines](https://www.ntu.edu.sg/life-at-ntu/health-and-safety/ntu-haze-response-guidelines) |
| Rain | Stop outdoor play "when it is raining"; evacuate the pool in "inclement weather" | **NTU official** wording: [SRC Eligibility & Usage](https://www.ntu.edu.sg/life-at-ntu/recreational-spaces-facilities/sports-recreation-centre/eligibility-usage). Implemented as rain > 0 mm at S44 in the latest 5 min |
| Lightning | Strike within **8 km** in the last **30 min** → outdoor closed | **Reference only**. NTU uses its own lightning siren and publishes no distance or time. Adjust `RULES` in `lib/environment.ts` |

> [!IMPORTANT]
> The app shows an *advisory* status computed from public data. Lifeguards and SRC notices always have the final say.

### 4. OpenStreetMap snapshot
`scripts/fetch-osm.ts` queries Overpass once and writes `data/ntu-buildings.json`, `data/ntu-facilities.json` and `data/ntu-transit.json`. Overpass frequently returns 502/504, so the script retries with back-off and the app **never calls Overpass at runtime**. Key OSM IDs: campus boundary way `115105262`; shuttle relations CL-R `2571769`, CL-B `2571810`, CR `2571820`, CWR `19791593`; bus relations 179 `1155343`, 199 `1157111`.

### 5. Imagery
* **Satellite**: Esri World Imagery raster tiles (no key; attribution "Imagery © Esri, Maxar, Earthstar Geographics").
* **Real 3D**: [Google Photorealistic 3D Tiles](https://developers.google.com/maps/documentation/tile/3d-tiles) (`https://tile.googleapis.com/v1/3dtiles/root.json`). Requires a Google Maps Platform key with the **Map Tiles API** enabled and billing set up (there is a monthly free quota). Per the [Map Tiles API policies](https://developers.google.com/maps/documentation/tile/policies), the Google logo and the per-viewport data credits are shown in their own box, and tiles are never cached or stored.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| Map is black, console shows `Worker failed to load` | Turbopack bundles MapLibre v6, which breaks its relative worker URL | `postinstall` copies the worker to `public/`, and `maplibregl.setWorkerUrl('/maplibre-gl-worker.mjs')` points to it |
| Map is black, no errors, panels show data | MapLibre sets `position: relative` on its container, overriding `absolute inset-0` (height 0) | Put the absolute sizing on a wrapper div |
| `Module has no default export` for maplibre-gl | MapLibre v6 is ESM-only | `import * as maplibregl from 'maplibre-gl'` |
| Build error about `revalidate` / `dynamic` exports | Next.js 16 `cacheComponents` | Use `'use cache'` + `cacheLife()` in a helper function |
| `Overpass HTTP 502/504` | Public Overpass is overloaded | The script retries; rerun with `--only=…` |
| Overpass `406 Not Acceptable` | Missing User-Agent / POST blocked | The script uses GET with a `User-Agent` header |
| Air & Weather shows "stale" or "unavailable" | data.gov.sg 429 rate limit | Wait a minute, or set `DATA_GOV_API_KEY` |
| A giant red polygon over campus | Running tracks are mapped as open lines in OSM | The script keeps only closed rings |
| Real 3D on, but the HUD panels disappear | deck.gl's canvas lives inside MapLibre's control container (`z-index: 2`) | Give the HUD, haze overlay and Google attribution an explicit z-index (`z-10` / `z-[3]` / `z-[5]`) |
| Page feels sluggish, GPU busy while idle | A custom layer calling `map.triggerRepaint()` inside `render()` keeps MapLibre redrawing at 60 fps forever (the original workshop pattern) | Repaint only when bus data changes (`setBuses`). Also skip `setData` for sources whose input did not change. Idle draw calls went from about 40,000/s to 0 |
| Blocked cross-origin `/_next/hmr` from 127.0.0.1 | Next.js 16 dev-origin protection | `allowedDevOrigins: ['127.0.0.1']` in `next.config.ts` |

## Credits & Disclaimer

* Original workshop: [jarrettyeo/nus-digital-twin-map-workshop](https://github.com/jarrettyeo/nus-digital-twin-map-workshop)
* Map data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, basemap by [OpenFreeMap](https://openfreemap.org)
* Bus data © LTA DataMall, under the [Singapore Open Data Licence](https://data.gov.sg/open-data-licence)
* Air quality, rainfall and lightning © NEA via [data.gov.sg](https://data.gov.sg)
* Satellite imagery © Esri, Maxar, Earthstar Geographics · Photorealistic 3D © Google
* Energy figures are **simulated**. Facility status is an **advisory** derived from public data and NTU's published rules, not an official NTU service. This project is not affiliated with NTU or LTA.
