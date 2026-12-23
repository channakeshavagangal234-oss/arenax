import { all, one, run, transaction } from '../db.js';
import { INDIA_STATES } from '../data/indiaLocations.js';

export const INDIA_COUNTRY_ID = 'co-in';

function slug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export interface LocationRow {
  id: string;
  name: string;
  code?: string | null;
}

/** Writes India's country, states, districts and towns once. Safe to call on every boot. */
export async function syncLocations(): Promise<void> {
  const country = await one('SELECT 1 AS ok FROM countries WHERE id = ?', [INDIA_COUNTRY_ID]);
  const stateIds = new Set((await all<{ id: string }>('SELECT id FROM states')).map((row) => row.id));
  const districtIds = new Set((await all<{ id: string }>('SELECT id FROM districts')).map((row) => row.id));
  const cityIds = new Set((await all<{ id: string }>('SELECT id FROM cities')).map((row) => row.id));
  const fresh: string[] = [];

  for (const state of INDIA_STATES) {
    const stateId = `in-${state.code.toLowerCase()}`;
    if (!stateIds.has(stateId)) fresh.push('state');
    for (const district of state.districts) {
      const districtName = district[0];
      const districtId = `${stateId}-${slug(districtName)}`;
      if (!districtIds.has(districtId)) fresh.push('district');
      const towns = district.length > 1 ? district.slice(1) : [districtName];
      for (const town of towns) {
        if (!cityIds.has(`${districtId}-${slug(town)}`)) fresh.push('city');
      }
    }
  }
  if (country && fresh.length === 0) return;

  await transaction(async () => {
    if (!country) {
      await run('INSERT INTO countries (id, name, code) VALUES (?, ?, ?)', [INDIA_COUNTRY_ID, 'India', 'IN']);
    }
    for (const state of INDIA_STATES) {
      const stateId = `in-${state.code.toLowerCase()}`;
      if (!stateIds.has(stateId)) {
        await run('INSERT INTO states (id, country_id, name, code) VALUES (?, ?, ?, ?)', [
          stateId,
          INDIA_COUNTRY_ID,
          state.name,
          state.code,
        ]);
        stateIds.add(stateId);
      }
      for (const district of state.districts) {
        const districtName = district[0];
        const districtId = `${stateId}-${slug(districtName)}`;
        if (!districtIds.has(districtId)) {
          await run('INSERT INTO districts (id, state_id, name) VALUES (?, ?, ?)', [districtId, stateId, districtName]);
          districtIds.add(districtId);
        }
        const towns = district.length > 1 ? district.slice(1) : [districtName];
        for (const town of towns) {
          const cityId = `${districtId}-${slug(town)}`;
          if (!cityIds.has(cityId)) {
            await run('INSERT INTO cities (id, district_id, name) VALUES (?, ?, ?)', [cityId, districtId, town]);
            cityIds.add(cityId);
          }
        }
      }
    }
  });
}

export async function listCountries(): Promise<LocationRow[]> {
  return all<LocationRow>('SELECT id, name, code FROM countries ORDER BY name');
}

export async function listStates(countryId: string): Promise<LocationRow[]> {
  return all<LocationRow>('SELECT id, name, code FROM states WHERE country_id = ? ORDER BY name', [countryId]);
}

export async function listDistricts(stateId: string): Promise<LocationRow[]> {
  return all<LocationRow>('SELECT id, name FROM districts WHERE state_id = ? ORDER BY name', [stateId]);
}

export async function listCities(districtId: string): Promise<LocationRow[]> {
  return all<LocationRow>('SELECT id, name FROM cities WHERE district_id = ? ORDER BY name', [districtId]);
}

/** Finds the city row that matches a city name, with its state and district. */
export async function findCityByName(name: string): Promise<{ city_id: string; district_id: string; state_id: string } | undefined> {
  return one<{ city_id: string; district_id: string; state_id: string }>(
    `SELECT c.id AS city_id, d.id AS district_id, s.id AS state_id
     FROM cities c JOIN districts d ON d.id = c.district_id JOIN states s ON s.id = d.state_id
     WHERE lower(c.name) = lower(?) LIMIT 1`,
    [name],
  );
}

export async function findCityById(cityId: string): Promise<{ city_id: string; district_id: string; state_id: string; city_name: string } | undefined> {
  return one<{ city_id: string; district_id: string; state_id: string; city_name: string }>(
    `SELECT c.id AS city_id, d.id AS district_id, s.id AS state_id, c.name AS city_name
     FROM cities c JOIN districts d ON d.id = c.district_id JOIN states s ON s.id = d.state_id
     WHERE c.id = ?`,
    [cityId],
  );
}
