import { Router } from 'express';
import { asyncH } from '../http.js';
import {
  INDIA_COUNTRY_ID,
  listCities,
  listCountries,
  listDistricts,
  listStates,
} from '../services/locations.js';

export const locationsRouter = Router();

/** Country list. India is the first supported country. */
locationsRouter.get(
  '/countries',
  asyncH(async (_req, res) => {
    res.json({ countries: await listCountries() });
  }),
);

locationsRouter.get(
  '/states',
  asyncH(async (req, res) => {
    const countryId = String(req.query.countryId ?? INDIA_COUNTRY_ID);
    res.json({ states: await listStates(countryId) });
  }),
);

locationsRouter.get(
  '/districts',
  asyncH(async (req, res) => {
    const stateId = String(req.query.stateId ?? '');
    res.json({ districts: stateId ? await listDistricts(stateId) : [] });
  }),
);

locationsRouter.get(
  '/cities',
  asyncH(async (req, res) => {
    const districtId = String(req.query.districtId ?? '');
    res.json({ cities: districtId ? await listCities(districtId) : [] });
  }),
);
