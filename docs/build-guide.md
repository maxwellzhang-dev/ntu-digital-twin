# Build guide

Step-by-step guide to rebuilding this project with a coding agent, in the format of the original
[NUS workshop](https://github.com/jarrettyeo/nus-digital-twin-map-workshop). To just run the app, see the [README](../README.md).

## Environment Setup

### 1. Prerequisites
* Node.js 20+ and npm
* An AI coding agent with workspace rules and a planning mode: **Google Antigravity** (as in the original codelab) or **Claude Code**. `CLAUDE.md` imports the same rules file.

### 2. Scaffold the project

```bash
npx create-next-app@latest ntu-digital-twin --typescript --tailwind --no-eslint --app --src-dir=false --import-alias="@/*" --use-npm --yes
cd ntu-digital-twin
npm install maplibre-gl three @types/three lucide-react dotenv
npm install @deck.gl/core @deck.gl/layers @deck.gl/geo-layers @deck.gl/mapbox @deck.gl/extensions
npm install -D tsx @types/node
```

Then add the MapLibre worker copy step (see *Troubleshooting* in the README):

```bash
npm pkg set scripts.postinstall="node -e \"require('fs').copyFileSync('node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs','public/maplibre-gl-worker.mjs')\""
npm run postinstall
```

### 3. Environment variables (`.env.local`)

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

### 4. Workspace rules (`.agents/rules/workspace.md`)
The rules file is the spec your agent builds from. It pins the campus coordinates, every API contract, the caching rules for Next.js 16, the MapLibre v6 pitfalls, the facility rules and the rendering conventions. Copy [`.agents/rules/workspace.md`](../.agents/rules/workspace.md) from this repo into your project. With Claude Code, also copy `CLAUDE.md`.

---

## Phase 0: Snapshot NTU Geodata

```bash
npx tsx scripts/fetch-osm.ts                      # everything
npx tsx scripts/fetch-osm.ts --only=facilities    # just one part (Overpass is flaky)
```

Expected output: about 354 buildings (162 named), 33 facilities (5 pools), and 6 routes with 65 stops.

## Phase 1: Architecture Blueprint with `/plan`

In Antigravity use `/plan`; in Claude Code use plan mode. Prompt:

```text
/plan Generate a comprehensive implementation plan to build the NTU 3D Campus Digital Twin according to our .agents/rules/workspace.md.
Detail the file creations and verification steps for:
1. `lib/types.ts`: BuildingEnergy, CampusBuilding, ShuttleEta, BusStop, ActiveBus, CampusRoute, TransitState, EnvironmentState, FacilityStatus, LightningStrike.
2. `lib/digitaltwin.ts`: read data/ntu-buildings.json, derive height (height tag → levels × 4 m → hashed 10–30 m), category, and a simulated 12-month EUI (cooling 55%, equipment 30%, lighting 15%).
3. `lib/transit.ts`: stops/routes GeoJSON from data/ntu-transit.json; live buses from LTA v3 BusArrival over the 9 campus stops with a 20 s in-memory cache, Monitored===1 only, deduped, with bearing/arc snapped to the route; NTU shuttle timetable status.
4. `lib/environment.ts`: NEA PSI (west), PM2.5, S44 rainfall and lightning; last-good fallback on HTTP 429; facility status from the RULES block (NTU haze > 200, NTU rain rule, reference 30-min/8 km lightning rule).
5. Route handlers: /api/buildings, /api/facilities, /api/transit/stops ('use cache' + cacheLife('hours') helpers); /api/transit/buses and /api/environment (await connection()).
6. `components/MapCanvas.tsx`: MapLibre v6 + OpenFreeMap dark, satellite raster under labels, setLight, building labels, facilities, lightning, haze sky + CSS overlay, layer toggles, ref-synced sources.
7. `lib/threeBusLayer.ts`: Three.js custom layer anchored at [103.6835, 1.3455] with 2.5x buses.
8. `lib/photorealistic.ts`: Google Photorealistic 3D Tiles via deck.gl Tile3DLayer (operation 'terrain+draw') with TerrainExtension-draped overlays and Google attribution.
9. HUD components: BusTracker, EnvironmentPanel, CampusEnergyChart, BuildingEnergyModal, LayerToggles.
10. `app/page.tsx`: client page; fetch in useEffect; poll buses every 5 s and environment every 60 s; MapCanvas via dynamic(..., { ssr: false }).
```

Review the generated `implementation_plan.md` (this repo includes one), then let the agent implement it.

## Phase 2: Inspect the Architecture

* **`lib/transit.ts`** dedupes LTA buses and snaps each one to its route polyline to get a heading. The same bus is reported by every stop it is approaching.
* **`lib/environment.ts`** keeps all the closure rules in a single `RULES` object. Closures are computed from *all* lightning strikes; the map only receives the latest 500 (one storm on 1 Oct 2026 produced more than 10,000 strikes in 30 minutes).
* **`lib/threeBusLayer.ts`** renders in local metres around the campus centre, so 32-bit float shaders keep full precision.
* **`lib/photorealistic.ts`** uses `operation: 'terrain+draw'`, which makes Google's mesh the terrain that the other deck.gl layers drape onto.

## Phase 3: Launch & Test

```bash
npm run dev
```

Open http://localhost:3000 and check:
1. **Live Transit** lists 179/199 buses (from about 05:30 to 00:30). Click one to fly to its 3D model.
2. **Air & Weather** shows PSI, PM2.5, campus rain and lightning. When PSI is above 200, the pools and outdoor courts turn red.
3. **Layer toggles**: Real 3D, Satellite, Buildings, Transit, Facilities, Haze and Energy. Turning on Satellite hides our building models by default, since the imagery already shows the real rooftops; the **Buildings** button brings them back. Picking a building in the energy chart turns on the pillars and opens its 12-month profile.
4. Landmark buttons fly to The Hive, North Spine, the Admin Building, The Arc, the Swimming Complex and Pioneer MRT.

To verify the lightning logic without waiting for a storm, replay a past one by mocking `Date.now` (for example `2026-10-01T15:30:00+08:00`, when a storm passed directly over NTU) and calling `getEnvironment()`.

## Phase 4: Real 3D (Google Photorealistic 3D Tiles)

1. In [Google Cloud Console](https://console.cloud.google.com/), create a project and enable billing (the free monthly quota covers personal use).
2. Enable **Map Tiles API**.
3. Create an **API key** and restrict it to **HTTP referrers** (`http://localhost:3000/*` and your deployed domain) and to the Map Tiles API.
4. Put it in `.env.local` as `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY`, then restart `npm run dev` (`NEXT_PUBLIC_` variables are read at startup).
5. Open the app at **http://localhost:3000** (the referrer must match the key restriction) and click **Real 3D**. Our own extrusions, labels and Three.js buses are hidden. Routes, stops, facilities and lightning are re-drawn by deck.gl and draped onto Google's mesh, and the live buses stay 3D models sitting on the real roads. Switching off restores the normal view.

> [!TIP]
> When you create the key, Google's console accepts `localhost:3000/*` but may reject raw-IP referrers such as `127.0.0.1`. A brand-new key or restriction can return HTTP 403 for a few minutes until it propagates.

## Phase 5: Supercharge the UI with Skills & `/grill-me`

As in the original codelab, install the design skills and let the agent interview you before restyling:

```bash
npx skills add Leonxlnx/taste-skill -y
```

```text
/grill-me I want to redesign the NTU digital twin command center (app/page.tsx, components/*) using our installed taste skills.
```

## Phase 6 (Optional): Deploy to Vercel

```bash
npm i -g vercel
vercel
```

Add `LTA_ACCOUNT_KEY`, `LTA_DATAMALL_API` and, optionally, `DATA_GOV_API_KEY` and `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` under **Project → Settings → Environment Variables**, then redeploy. Add the Vercel domain to the Google key's referrer list.
