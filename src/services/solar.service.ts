import type { SolarSegment } from "../constants/index.js";
import type { ISolarEstimate } from "../models/index.js";

/**
 * Same assumptions as the website calculator (sunvika_realestate_website/src/lib/solar.ts).
 * The estimate is always computed on the server, never trusted from the client.
 * Keep both files in sync when local tariffs or subsidy rules change.
 */
export const calc = {
  unitsPerKwMonth: 120,
  panelWatt: 550,
  sqftPerKw: 100,
  kgCo2PerUnit: 0.82,
  kgCo2PerTreeYear: 21,
  billOffset: 0.9,
  residential: { tariff: 7, costPerKw: 58000, min: 1000, max: 15000 },
  commercial: { tariff: 9, costPerKw: 45000, min: 20000, max: 1000000 },
} as const;

/** PM Surya Ghar: ₹30k/kW up to 2 kW, ₹18k for the 3rd kW, max ₹78k. */
export const residentialSubsidy = (kw: number) =>
  Math.round(Math.min(kw, 2) * 30000 + Math.max(0, Math.min(kw - 2, 1)) * 18000);

const round = (n: number, d = 0) => Number(n.toFixed(d));

export function estimateSolar(segment: SolarSegment, monthlyBill: number): ISolarEstimate {
  const cfg = calc[segment];
  const units = monthlyBill / cfg.tariff;
  const raw = units / calc.unitsPerKwMonth;
  const systemKw = Math.max(1, segment === "residential" ? Math.ceil(raw * 2) / 2 : Math.ceil(raw));
  const systemCost = systemKw * cfg.costPerKw;
  const subsidy = segment === "residential" ? residentialSubsidy(systemKw) : 0;
  const netCost = systemCost - subsidy;
  const monthlySavings = Math.min(systemKw * calc.unitsPerKwMonth, units) * cfg.tariff * calc.billOffset;
  const yearlySavings = monthlySavings * 12;
  const co2 = (systemKw * calc.unitsPerKwMonth * 12 * calc.kgCo2PerUnit) / 1000;

  return {
    systemKw,
    panels: Math.ceil((systemKw * 1000) / calc.panelWatt),
    roofAreaSqft: systemKw * calc.sqftPerKw,
    monthlyUnits: round(systemKw * calc.unitsPerKwMonth),
    monthlySavings: round(monthlySavings),
    yearlySavings: round(yearlySavings),
    systemCost,
    subsidy,
    netCost,
    paybackYears: round(netCost / yearlySavings, 1),
    co2TonnesPerYear: round(co2, 2),
    treesEquivalent: round((co2 * 1000) / calc.kgCo2PerTreeYear),
  };
}
