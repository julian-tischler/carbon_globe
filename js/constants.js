/**
 * constants.js — CarbonGlobe
 * CO₂ factors (ClimCalc 2022, g CO₂eq / Pkm) and shared utilities.
 * Exposes: window.CG.constants
 */
window.CG = window.CG || {};

window.CG.constants = (function () {

  // perVehicle: co2PerKm counts per vehicle-km, so a leg's CO₂ scales with the
  // number of vehicles and is shared by the travellers. Otherwise per person-km.
  const CO2_FACTORS = {
    plane: { label: 'Flugzeug', short: 'Flug',  icon: 'plane', co2PerKm: null, speedKmh: 800 },
    train: { label: 'Bahn',     short: 'Bahn',  icon: 'train', co2PerKm: 9,   speedKmh: 120 },
    car:   { label: 'Pkw',      short: 'Pkw',   icon: 'car',   co2PerKm: 226, speedKmh: 90, perVehicle: true },
    ecar:  { label: 'E-Pkw',    short: 'E-Pkw', icon: 'ecar',  co2PerKm: 106, speedKmh: 90, perVehicle: true },
    bus:   { label: 'Fernbus',  short: 'Bus',   icon: 'bus',   co2PerKm: 49,  speedKmh: 80  },
  };

  const MAX_VEHICLES = 20;

  // ── Baseline (cleanest realistic way) ─────────────────────────────────────
  // Up to OVERLAND_MAX_KM a leg could have been done by train; beyond that the
  // plane is the realistic choice. CO₂ above the baseline counts as avoidable
  // and weighs AVOIDABLE_PENALTY times in the route grade.
  const OVERLAND_MAX_KM   = 1000;
  const OVERLAND_BASELINE = 'train';
  const AVOIDABLE_PENALTY = 2;

  function baselineMode(distKm) { return distKm <= OVERLAND_MAX_KM ? OVERLAND_BASELINE : 'plane'; }

  function isPerVehicle(mode) { return !!CO2_FACTORS[mode]?.perVehicle; }

  /** Whole number of vehicles in 1…MAX_VEHICLES; anything invalid becomes 1. */
  function clampVehicles(value) {
    const n = Math.round(Number(value));
    return n >= 1 ? Math.min(n, MAX_VEHICLES) : 1;
  }

  const MEMBER_COLORS = [
    '#4ade80','#f472b6','#60a5fa','#fb923c',
    '#a78bfa','#facc15','#34d399','#f87171',
    '#38bdf8','#e879f9',
  ];

  /** Weekly working hours for a member when none are given (= 1 FTE). */
  const DEFAULT_WORKING_HOURS = 40;

  /** ClimCalc 2022: flight g CO₂/km by distance bracket */
  function getFlightCO2Factor(distKm) {
    if (distKm <= 1000) return 283;   // Kurz-/Mittelstrecke
    if (distKm <= 4000) return 258;   // Kurze Langstrecke
    return 216;                        // Langstrecke > 4000 km
  }

  /** Returns CO₂ in kg for a distance + transport mode */
  function calcCO2(distKm, mode) {
    if (mode === 'plane') {
      return (distKm * getFlightCO2Factor(distKm)) / 1000;
    }
    const f = CO2_FACTORS[mode];
    if (!f || f.co2PerKm == null) return 0;
    return (distKm * f.co2PerKm) / 1000;
  }

  function calcTravelTime(distKm, mode) {
    const f = CO2_FACTORS[mode];
    return f ? distKm / f.speedKmh : 0;
  }

  function formatTime(hours) {
    const d = Math.floor(hours / 24);
    const h = Math.floor(hours % 24);
    const m = Math.round((hours % 1) * 60);
    const parts = [];
    if (d > 0) parts.push(`${d}d`);
    if (h > 0 || d > 0) parts.push(`${h}h`);
    parts.push(`${m}m`);
    return parts.join(' ');
  }

  function formatCO2(kg) {
    if (kg >= 1000) return `${(kg / 1000).toFixed(2)} t`;
    return `${kg.toFixed(1)} kg`;
  }

  function uid() {
    return Math.random().toString(36).slice(2, 10);
  }

  function escHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // ── Impact ────────────────────────────────────────────────────────────────
  // Set per traveller and route: how necessary the trip is for that person.
  // weight scales the traveller's budget share in the route grade; gradeShift
  // moves the member grade (+1 = one grade better); points (weight × 10) add up
  // to the Gesamtimpact, a number that should go up.
  const IMPACT_FACTORS = {
    1: { label: 'Niedrig', color: '#ef4444', weight: 0.5, gradeShift: -1 },
    2: { label: 'Mittel',  color: '#eab308', weight: 1,   gradeShift:  0 },
    3: { label: 'Hoch',    color: '#22c55e', weight: 1.5, gradeShift: +1 },
  };
  const DEFAULT_IMPACT = 2;

  function impactWeight(level) { return (IMPACT_FACTORS[level] ?? IMPACT_FACTORS[DEFAULT_IMPACT]).weight; }
  function impactPoints(level) { return impactWeight(level) * 10; }
  function impactShift(level)  { return (IMPACT_FACTORS[level] ?? IMPACT_FACTORS[DEFAULT_IMPACT]).gradeShift; }

  // ── Grades ────────────────────────────────────────────────────────────────
  // All grades compare CO₂ with the budget (its period is up to the user); `max` is the share of
  // budget (1 = 100 %) up to which a grade applies. Lower share = better.
  const GRADE_COLORS = { A: '#4ade80', B: '#a3e635', C: '#facc15', D: '#fb923c', E: '#f87171', F: '#ef4444' };

  // One trip: route CO₂ ÷ (Σ travellers' budget share × their impact weight)
  const ROUTE_GRADE_THRESHOLDS = [
    { max: 0.05, grade: 'A' },
    { max: 0.10, grade: 'B' },
    { max: 0.20, grade: 'C' },
    { max: 0.35, grade: 'D' },
    { max: 0.50, grade: 'E' },
    { max: Infinity, grade: 'F' },
  ];

  // Gesamtnote (and member grade, before the impact shift): CO₂ ÷ budget. A up to 50 % (the TU Graz reduction
  // target), B–E in equal 12.5 % steps up to the budget, anything over budget is F
  const TEAM_GRADE_THRESHOLDS = [
    { max: 0.500, grade: 'A' },
    { max: 0.625, grade: 'B' },
    { max: 0.750, grade: 'C' },
    { max: 0.875, grade: 'D' },
    { max: 1.000, grade: 'E' },
    { max: Infinity, grade: 'F' },
  ];


  /**
   * Grade for a budget share.
   * @param {number} share      – CO₂ ÷ budget (1 = the whole budget)
   * @param {Array}  thresholds – ROUTE_ or TEAM_GRADE_THRESHOLDS
   * @returns {{ grade, color, score }} score is the share itself
   */
  function calcGrade(share, thresholds) {
    const entry = thresholds.find(t => share <= t.max) ?? thresholds.at(-1);
    return { grade: entry.grade, color: GRADE_COLORS[entry.grade], score: share };
  }

  const GRADES = ['A', 'B', 'C', 'D', 'E', 'F'];

  /** Moves a grade by `steps` (+1 = one better), clamped to A…F. */
  function shiftGrade(grade, steps) {
    const idx = Math.min(GRADES.length - 1, Math.max(0, GRADES.indexOf(grade) - steps));
    return GRADES[idx];
  }

  /** Short CO₂ label for tight spots like mode buttons: "5 kg", "170 kg", "1.2 t". */
  function formatCO2Short(kg) {
    if (kg >= 999.5) return `${(kg / 1000).toLocaleString('de', { maximumFractionDigits: 1 })} t`;
    return `${kg < 10 ? kg.toLocaleString('de', { maximumFractionDigits: 1 }) : Math.round(kg)} kg`;
  }

  function formatPercent(share) {
    const pct = share * 100;
    return `${pct < 10 ? pct.toLocaleString('de', { maximumFractionDigits: 1 }) : Math.round(pct)} %`;
  }

  return {
    CO2_FACTORS, MEMBER_COLORS, IMPACT_FACTORS, DEFAULT_IMPACT, DEFAULT_WORKING_HOURS, MAX_VEHICLES,
    GRADE_COLORS, ROUTE_GRADE_THRESHOLDS, TEAM_GRADE_THRESHOLDS, GRADES,
    OVERLAND_MAX_KM, AVOIDABLE_PENALTY,
    isPerVehicle, clampVehicles, impactWeight, impactPoints, impactShift, baselineMode,
    getFlightCO2Factor, calcCO2, calcTravelTime,
    formatTime, formatCO2, formatCO2Short, formatPercent, calcGrade, shiftGrade, uid, escHtml,
  };
})();
