// Facility closure rules, tested through getEnvironment() with the NEA API mocked.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { getEnvironment, psiBand } from '@/lib/environment';

const CAMPUS = { latitude: 1.3455, longitude: 103.6835 };
const realNow = Date.now;
let now = Date.parse('2026-10-01T15:30:00+08:00');

interface Weather { psi?: number; rain?: number; strikes?: { minutesAgo: number; latitude: number; longitude: number }[]; down?: boolean }

function mockNea({ psi = 40, rain = 0, strikes = [], down = false }: Weather) {
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input);
    if (down) return new Response('', { status: 429 });
    let data: unknown;
    if (url.endsWith('/psi')) data = { items: [{ updatedTimestamp: 't', readings: { psi_twenty_four_hourly: { west: psi, east: 999 } } }] };
    else if (url.endsWith('/pm25')) data = { items: [{ readings: { pm25_one_hourly: { west: 12 } } }] };
    else if (url.endsWith('/rainfall')) data = { readings: [{ data: [{ stationId: 'S44', value: rain }, { stationId: 'S1', value: 99 }] }] };
    else data = { records: [{ item: { readings: strikes.map((s) => ({ location: s, type: 'G', datetime: new Date(now - s.minutesAgo * 60_000).toISOString() })) } }] };
    return Response.json({ data });
  }) as typeof fetch;
}

const statuses = async (indoor: boolean) => {
  const { facilities } = await getEnvironment();
  return new Set(facilities.filter((f) => (f.kind === 'indoor') === indoor).map((f) => f.status));
};
const only = (status: string) => new Set([status]);

beforeEach(() => {
  now += 60 * 60_000; // past the 60 s cache and the 30 min stale limit
  Date.now = () => now;
});
test.after(() => { Date.now = realNow; });

test('clear weather keeps everything open', async () => {
  mockNea({});
  assert.deepEqual(await statuses(false), only('open'));
});

test('haze closes outdoor facilities above 200, not at 200', async () => {
  mockNea({ psi: 200 });
  assert.deepEqual(await statuses(false), only('open'));
  now += 61_000;
  mockNea({ psi: 201 });
  assert.deepEqual(await statuses(false), only('closed'));
  assert.deepEqual(await statuses(true), only('open'));
});

test('rain counts only at the campus gauge', async () => {
  mockNea({ rain: 0 }); // station S1 reports 99 mm
  assert.deepEqual(await statuses(false), only('open'));
  now += 61_000;
  mockNea({ rain: 0.2 });
  assert.deepEqual(await statuses(false), only('closed'));
});

test('lightning closes only when it is recent and near', async () => {
  mockNea({ strikes: [{ minutesAgo: 31, ...CAMPUS }, { minutesAgo: 5, latitude: 1.3455, longitude: 103.85 }] });
  assert.deepEqual(await statuses(false), only('open'));
  now += 61_000;
  mockNea({ strikes: [{ minutesAgo: 5, ...CAMPUS }] });
  assert.deepEqual(await statuses(false), only('closed'));
});

test('a failed request reuses the last reading for 30 minutes, then reports unknown', async () => {
  mockNea({ psi: 80 });
  await getEnvironment();
  now += 5 * 60_000;
  mockNea({ down: true });
  const stale = await getEnvironment();
  assert.equal(stale.stale, true);
  assert.equal(stale.psi24h, 80);
  now += 31 * 60_000;
  const gone = await getEnvironment();
  assert.equal(gone.airOk, false);
  assert.deepEqual(await statuses(false), only('unknown'));
});

test('PSI bands follow the NEA boundaries', () => {
  const labels = [50, 51, 100, 101, 200, 201, 300, 301].map((v) => psiBand(v).label);
  assert.deepEqual(labels, ['Good', 'Moderate', 'Moderate', 'Unhealthy', 'Unhealthy', 'Very Unhealthy', 'Very Unhealthy', 'Hazardous']);
});
