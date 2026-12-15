/**
 * team.js — CarbonGlobe
 * State: members (lightweight) + standalone routes.
 * Routes are decoupled from members; members are assigned to routes.
 * No DOM, no map side-effects.
 * Exposes: window.CG.team
 */
window.CG = window.CG || {};

window.CG.team = (function () {
  const C = window.CG.constants;

  // ── State ─────────────────────────────────────────────────────────────────

  const _members = new Map();   // id → { id, name, color }
  const _routes  = new Map();   // id → route object (see addRoute)

  let _activeMemberId = null;
  let _activeRouteId  = null;
  let _teamBudget     = 10000; // default: 10 t CO₂

  const _listeners = [];

  /** Subscribe to every state change (used for autosave). */
  function onChange(fn) { _listeners.push(fn); }
  function _changed()   { _listeners.forEach(fn => fn()); }

  // ── Members ───────────────────────────────────────────────────────────────

  function addMember(name, workingHours = C.DEFAULT_WORKING_HOURS) {
    const id    = C.uid();
    const color = C.MEMBER_COLORS[_members.size % C.MEMBER_COLORS.length];
    _members.set(id, {
      id,
      name,
      color,
      workingHours: Number(workingHours) > 0 ? Math.min(Number(workingHours), 80) : C.DEFAULT_WORKING_HOURS,
    });
    _changed();
    return id;
  }

  function setMemberName(id, name) {
    const member = _members.get(id);
    if (!member) return;
    member.name = name.trim() || member.name;
    _changed();
  }

  function setMemberHours(id, hours) {
    const member = _members.get(id);
    if (!member) return;
    const value = Number(hours);
    member.workingHours = value > 0 ? Math.min(value, 80) : member.workingHours;
    _changed();
  }

  function getMemberHours(id) {
    const member = _members.get(id);
    return member ? member.workingHours : C.DEFAULT_WORKING_HOURS;
  }

  function getMemberFTE(id) {
    return getMemberHours(id) / 40;
  }

  function getTeamFTE() {
    return Array.from(_members.values()).reduce((sum, member) => sum + ((member.workingHours || C.DEFAULT_WORKING_HOURS) / 40), 0);
  }

  function getMemberBudgetAllocation(memberId, budgetKg) {
    if (budgetKg <= 0) return 0;
    const member = _members.get(memberId);
    if (!member) return 0;
    const memberFTE = getMemberFTE(memberId);
    const totalFTE  = getTeamFTE();
    if (totalFTE <= 0) return 0;
    return (budgetKg * memberFTE) / totalFTE;
  }

  function removeMember(id) {
    _members.delete(id);
    if (_activeMemberId === id) _activeMemberId = null;
    // Unassign from all routes
    for (const r of _routes.values()) {
      r.assignedMemberIds = r.assignedMemberIds.filter(mid => mid !== id);
      delete r.memberImpacts[id];
    }
    _changed();
  }

  function getMembers()  { return Array.from(_members.values()); }
  function getMember(id) { return _members.get(id) ?? null; }

  function setActiveMember(id) { _activeMemberId = id; _changed(); }
  function getActiveMember()   { return _activeMemberId ? (_members.get(_activeMemberId) ?? null) : null; }
  function getActiveMemberId() { return _activeMemberId; }

  // ── Routes ────────────────────────────────────────────────────────────────

  function addRoute(label) {
    const id = C.uid();
    _routes.set(id, {
      id,
      label:             label || `Route ${_routes.size + 1}`,
      waypoints:         [],    // [[lng, lat], …]
      waypointNames:     [],    // string[]
      waypointModes:     [],    // mode of the leg arriving at waypoint i (index 0 unused)
      waypointVehicles:  [],    // vehicles on the leg arriving at waypoint i (car modes only)
      roundTrip:        false, // true → every leg is travelled back in reverse
      assignedMemberIds: [],    // string[]
      memberImpacts:     {},    // memberId → impact level 1 | 2 | 3, one per traveller
    });
    _changed();
    return id;
  }

  function removeRoute(id) {
    _routes.delete(id);
    if (_activeRouteId === id)
      _activeRouteId = _routes.size > 0 ? _routes.keys().next().value : null;
    _changed();
  }

  function getRoutes()   { return Array.from(_routes.values()); }
  function getRoute(id)  { return _routes.get(id) ?? null; }

  function setActiveRoute(id) { _activeRouteId = id; _changed(); }
  function getActiveRoute()   { return _activeRouteId ? (_routes.get(_activeRouteId) ?? null) : null; }
  function getActiveRouteId() { return _activeRouteId; }

  function setRouteLabel(id, label) {
    const r = _routes.get(id);
    if (r) r.label = label;
    _changed();
  }

  function setRouteRoundTrip(id, roundTrip) {
    const r = _routes.get(id);
    if (r) r.roundTrip = !!roundTrip;
    _changed();
  }

  // ── Impact (per traveller) ────────────────────────────────────────────────

  function _validImpact(level) {
    return Object.hasOwn(C.IMPACT_FACTORS, level) ? Number(level) : C.DEFAULT_IMPACT;
  }

  /** Sets the same impact for every traveller currently on the route. */
  function setRouteImpact(id, level) {
    const r = _routes.get(id);
    if (!r) return;
    r.assignedMemberIds.forEach(mid => { r.memberImpacts[mid] = _validImpact(level); });
    _changed();
  }

  function setMemberImpact(routeId, memberId, level) {
    const r = _routes.get(routeId);
    if (!r || !r.assignedMemberIds.includes(memberId)) return;
    r.memberImpacts[memberId] = _validImpact(level);
    _changed();
  }

  /** Impact level of one traveller on a route (Mittel if never set). */
  function getMemberImpact(route, memberId) {
    return _validImpact(route.memberImpacts?.[memberId]);
  }

  /** The level shared by all travellers, or null when they differ or nobody travels. */
  function getRouteImpact(route) {
    const levels = new Set(route.assignedMemberIds.map(mid => getMemberImpact(route, mid)));
    return levels.size === 1 ? [...levels][0] : null;
  }

  // ── Member assignment ─────────────────────────────────────────────────────

  function assignMember(routeId, memberId) {
    const r = _routes.get(routeId);
    if (!r || r.assignedMemberIds.includes(memberId)) return;
    r.assignedMemberIds.push(memberId);
    r.memberImpacts[memberId] = C.DEFAULT_IMPACT;
    _changed();
  }

  function unassignMember(routeId, memberId) {
    const r = _routes.get(routeId);
    if (!r) return;
    r.assignedMemberIds = r.assignedMemberIds.filter(id => id !== memberId);
    delete r.memberImpacts[memberId];
    _changed();
  }

  // ── Waypoints ─────────────────────────────────────────────────────────────

  /**
   * `mode` is the travel mode of the leg from the previous waypoint to this one;
   * `vehicles` is how many vehicles drive that leg (only counts for car modes).
   */
  function addWaypoint(routeId, coords, name, mode = 'plane', vehicles = 1) {
    const r = _routes.get(routeId);
    if (!r) return;
    r.waypoints.push([coords[0], coords[1]]);
    r.waypointNames.push(name || '');
    r.waypointModes.push(mode);
    r.waypointVehicles.push(C.clampVehicles(vehicles));
    _changed();
  }

  /** Removing a middle waypoint joins its neighbours using the following leg's mode. */
  function removeWaypoint(routeId, index) {
    const r = _routes.get(routeId);
    if (!r) return;
    r.waypoints.splice(index, 1);
    r.waypointNames.splice(index, 1);
    r.waypointModes.splice(index, 1);
    r.waypointVehicles.splice(index, 1);
    _changed();
  }

  function setWaypointMode(routeId, index, mode) {
    const r = _routes.get(routeId);
    if (!r || index <= 0 || index >= r.waypoints.length) return;
    r.waypointModes[index] = mode;
    _changed();
  }

  function setWaypointVehicles(routeId, index, vehicles) {
    const r = _routes.get(routeId);
    if (!r || index <= 0 || index >= r.waypoints.length) return;
    r.waypointVehicles[index] = C.clampVehicles(vehicles);
    _changed();
  }

  function moveWaypoint(routeId, index, newCoords) {
    const r = _routes.get(routeId);
    if (!r || index < 0 || index >= r.waypoints.length) return;
    r.waypoints[index] = [newCoords[0], newCoords[1]];
    r.waypointNames[index] = '';
    _changed();
  }

  // ── Statistics ────────────────────────────────────────────────────────────

  /**
   * Outbound legs of a route; leg i runs from waypoint i to waypoint i + 1.
   * co2Kg is per person, co2TotalKg for all assigned travellers. On car legs
   * the CO₂ scales with the vehicles and is split among the travellers; with
   * nobody assigned, per-person values are shown as if one person travelled.
   */
  function getRouteLegs(route) {
    const wp         = route.waypoints;
    const travellers = route.assignedMemberIds.length;
    const legs       = [];
    for (let i = 0; i < wp.length - 1; i++) {
      const mode       = route.waypointModes[i + 1] || 'plane';
      const vehicles   = C.isPerVehicle(mode) ? C.clampVehicles(route.waypointVehicles?.[i + 1]) : null;
      const distanceKm = turf.distance(wp[i], wp[i + 1]);
      const actual     = legCO2(distanceKm, mode, vehicles, travellers);
      // Baseline: the same leg by train (≤ OVERLAND_MAX_KM) or plane; never negative
      const best       = legCO2(distanceKm, C.baselineMode(distanceKm), null, travellers);
      legs.push({
        from: wp[i], to: wp[i + 1], toIndex: i + 1, mode, vehicles, distanceKm,
        co2Kg:            actual.perPerson,
        co2TotalKg:       actual.total,
        bestCo2Kg:        best.perPerson,
        bestCo2TotalKg:   best.total,
        avoidableKg:      Math.max(0, actual.perPerson - best.perPerson),
        avoidableTotalKg: Math.max(0, actual.total - best.total),
        timeHours:        C.calcTravelTime(distanceKm, mode),
      });
    }
    return legs;
  }

  /**
   * CO₂ of one leg for a given mode: per person and for all travellers.
   * Car legs scale with the vehicles and are split among the travellers;
   * with nobody assigned, per person is shown as if one person travelled.
   */
  function legCO2(distanceKm, mode, vehicles, travellers) {
    const base = C.calcCO2(distanceKm, mode); // per vehicle on car legs, else per person
    if (C.isPerVehicle(mode)) {
      const n = C.clampVehicles(vehicles);
      return { perPerson: (base * n) / Math.max(travellers, 1), total: travellers === 0 ? 0 : base * n };
    }
    return { perPerson: base, total: base * travellers };
  }

  /** Stats for one route (per-person and total CO₂), including the return trip if enabled. */
  function getRouteStats(route) {
    const legs = getRouteLegs(route);
    const k    = route.roundTrip ? 2 : 1;
    const sum  = key => k * legs.reduce((acc, l) => acc + l[key], 0);
    return {
      distanceKm:       sum('distanceKm'),
      co2Kg:            sum('co2Kg'),
      co2TotalKg:       sum('co2TotalKg'),
      bestCo2Kg:        sum('bestCo2Kg'),
      bestCo2TotalKg:   sum('bestCo2TotalKg'),
      avoidableKg:      sum('avoidableKg'),
      avoidableTotalKg: sum('avoidableTotalKg'),
      timeHours:        sum('timeHours'),
      modes:            [...new Set(legs.map(l => l.mode))],
    };
  }

  /** A member's share of the team budget (split by FTE), in kg. */
  function getMemberBudget(memberId) {
    return getMemberBudgetAllocation(memberId, _teamBudget);
  }

  /**
   * Route grade: the route's CO₂ against the travellers' budget shares,
   * each share scaled by that traveller's impact weight. Avoidable CO₂ (above
   * the train/plane baseline) counts AVOIDABLE_PENALTY times:
   *   (unavoidable + 2 × avoidable) ÷ Σ (budget share × impact weight)
   * Null while nobody is assigned or there is no budget to compare with.
   */
  function getRouteGrade(route) {
    const allowance = route.assignedMemberIds.reduce(
      (sum, mid) => sum + getMemberBudget(mid) * C.impactWeight(getMemberImpact(route, mid)), 0);
    if (allowance <= 0) return null;
    const s       = getRouteStats(route);
    const counted = s.co2TotalKg + (C.AVOIDABLE_PENALTY - 1) * s.avoidableTotalKg;
    return C.calcGrade(counted / allowance, C.ROUTE_GRADE_THRESHOLDS);
  }

  /** Team-wide avoidable CO₂: what choosing the baseline everywhere would have saved. */
  function getTeamAvoidableCO2() {
    let total = 0;
    for (const r of _routes.values()) total += getRouteStats(r).avoidableTotalKg;
    return total;
  }

  /**
   * Member grade, in two steps:
   *  1. base grade: the member's total CO₂ ÷ their budget share, on the
   *     Gesamtnote scale (A ≤ 50 % … F over budget);
   *  2. impact shift: each of their routes (with CO₂) counts Hoch +1, Mittel 0,
   *     Niedrig −1; the average moves the grade, rounded with halves going to
   *     the worse grade, clamped to A…F.
   * Returns { grade, color, score, baseGrade, shift, routes } or null without a budget.
   */
  function getMemberGrade(memberId) {
    const budget = getMemberBudget(memberId);
    if (budget <= 0) return null;

    const shifts = [];
    for (const r of _routes.values()) {
      if (r.assignedMemberIds.includes(memberId) && getRouteStats(r).co2Kg > 0)
        shifts.push(C.impactShift(getMemberImpact(r, memberId)));
    }
    const base  = C.calcGrade(getMemberCO2(memberId) / budget, C.TEAM_GRADE_THRESHOLDS);
    const mean  = shifts.length ? shifts.reduce((a, b) => a + b, 0) / shifts.length : 0;
    // Grade index after the shift (A = 0); Math.floor(x + 0.5) rounds halves up = worse
    const idx   = Math.floor(C.GRADES.indexOf(base.grade) - mean + 0.5);
    const shift = C.GRADES.indexOf(base.grade) - idx;          // whole steps, + = better
    const grade = C.shiftGrade(base.grade, shift);
    return { grade, color: C.GRADE_COLORS[grade], score: base.score, baseGrade: base.grade, shift: mean, routes: shifts.length };
  }

  /** Total CO₂ attributed to a member: sum of co2Kg across all routes they're on. */
  function getMemberCO2(memberId) {
    let total = 0;
    for (const r of _routes.values()) {
      if (r.assignedMemberIds.includes(memberId))
        total += getRouteStats(r).co2Kg;
    }
    return total;
  }

  /** Team total = sum of every route's total CO₂ (all assigned travellers). */
  function getTeamCO2() {
    let total = 0;
    for (const r of _routes.values()) total += getRouteStats(r).co2TotalKg;
    return total;
  }

  /**
   * Gesamtimpact: every traveller on every route adds their impact points
   * (Niedrig 5, Mittel 10, Hoch 15). Meant as a number that should go up.
   */
  function getTeamImpact() {
    let total = 0;
    for (const r of _routes.values()) {
      r.assignedMemberIds.forEach(mid => { total += C.impactPoints(getMemberImpact(r, mid)); });
    }
    return total;
  }

  /**
   * Gesamtnote: all CO₂ against the team budget. Impact is left
   * out on purpose, so rating trips higher never stretches the budget.
   * Null until something emits CO₂.
   */
  function getTeamGrade() {
    const co2 = getTeamCO2();
    if (co2 <= 0 || _teamBudget <= 0) return null;
    return C.calcGrade(co2 / _teamBudget, C.TEAM_GRADE_THRESHOLDS);
  }

  /** Members assigned to at least one route. */
  function getTravellingMemberCount() {
    const ids = new Set();
    for (const r of _routes.values()) r.assignedMemberIds.forEach(id => ids.add(id));
    return [...ids].filter(id => _members.has(id)).length;
  }

  function setTeamBudget(kg) { _teamBudget = kg; _changed(); }
  function getTeamBudget()   { return _teamBudget; }

  // ── Serialization ─────────────────────────────────────────────────────────

  const FORMAT  = 'carbonglobe';
  const VERSION = 1;

  // IDs and colours end up in HTML attributes and layer names, so only accept safe shapes
  const ID_RE    = /^[\w-]{1,40}$/;
  const COLOR_RE = /^#[0-9a-f]{3,8}$/i;

  /** Plain JSON-safe snapshot of the whole state. */
  function serialize() {
    return {
      format:         FORMAT,
      version:        VERSION,
      savedAt:        new Date().toISOString(),
      budgetKg:       _teamBudget,
      activeMemberId: _activeMemberId,
      activeRouteId:  _activeRouteId,
      members: getMembers().map(m => ({ ...m })),
      routes:  getRoutes().map(r => ({
        ...r,
        waypoints:         r.waypoints.map(p => [p[0], p[1]]),
        waypointNames:     [...r.waypointNames],
        waypointModes:     [...r.waypointModes],
        waypointVehicles:  [...r.waypointVehicles],
        assignedMemberIds: [...r.assignedMemberIds],
        memberImpacts:     { ...r.memberImpacts },
      })),
    };
  }

  /**
   * Replaces the whole state with a snapshot from serialize().
   * Validates first and throws on bad input, so a failed load leaves the state untouched.
   */
  function deserialize(data) {
    if (!data || data.format !== FORMAT) throw new Error('Keine CarbonGlobe-Datei.');
    if (data.version > VERSION)          throw new Error('Datei stammt aus einer neueren Version.');
    if (!Array.isArray(data.members) || !Array.isArray(data.routes)) throw new Error('Datei ist beschädigt.');

    const members = data.members.map((m, i) => {
      if (!m || !ID_RE.test(m.id)) throw new Error('Datei ist beschädigt.');
      const hours = Number(m.workingHours);
      return {
        id:           m.id,
        name:         String(m.name ?? ''),
        color:        COLOR_RE.test(m.color) ? m.color : C.MEMBER_COLORS[i % C.MEMBER_COLORS.length],
        workingHours: hours > 0 ? Math.min(hours, 80) : C.DEFAULT_WORKING_HOURS,
      };
    });
    const memberIds = new Set(members.map(m => m.id));

    const routes = data.routes.map((r, i) => {
      if (!r || !ID_RE.test(r.id) || !Array.isArray(r.waypoints)) throw new Error('Datei ist beschädigt.');
      const waypoints = r.waypoints.map(p => {
        const lng = Number(p?.[0]), lat = Number(p?.[1]);
        if (!isFinite(lng) || !isFinite(lat)) throw new Error('Datei enthält ungültige Koordinaten.');
        return [lng, lat];
      });
      const names = Array.isArray(r.waypointNames) ? r.waypointNames : [];
      const modes = Array.isArray(r.waypointModes) ? r.waypointModes : [];
      // Older files have no vehicle counts: every car leg then uses one vehicle
      const vehicles = Array.isArray(r.waypointVehicles) ? r.waypointVehicles : [];
      const assigned = (Array.isArray(r.assignedMemberIds) ? r.assignedMemberIds : [])
                         .filter(id => memberIds.has(id));
      // Older files have one impact per route: every traveller gets that level
      const savedImpacts = r.memberImpacts && typeof r.memberImpacts === 'object' ? r.memberImpacts : {};
      const memberImpacts = Object.fromEntries(assigned.map(id => [id,
        _validImpact(Object.hasOwn(savedImpacts, id) ? savedImpacts[id] : r.impactFactor)]));
      return {
        id:                r.id,
        label:             String(r.label || `Route ${i + 1}`),
        waypoints,
        waypointNames:     waypoints.map((_, j) => String(names[j] ?? '')),
        waypointModes:     waypoints.map((_, j) => Object.hasOwn(C.CO2_FACTORS, modes[j]) ? modes[j] : 'plane'),
        waypointVehicles:  waypoints.map((_, j) => C.clampVehicles(vehicles[j])),
        roundTrip:        !!r.roundTrip,
        assignedMemberIds: assigned,
        memberImpacts,
      };
    });

    _members.clear();
    _routes.clear();
    members.forEach(m => _members.set(m.id, m));
    routes.forEach(r => _routes.set(r.id, r));

    _teamBudget     = Number(data.budgetKg) > 0 ? Number(data.budgetKg) : _teamBudget;
    _activeMemberId = _members.has(data.activeMemberId) ? data.activeMemberId : null;
    _activeRouteId  = _routes.has(data.activeRouteId)
      ? data.activeRouteId
      : (_routes.size > 0 ? _routes.keys().next().value : null);
    _changed();
  }

  // ── Export ────────────────────────────────────────────────────────────────

  return {
    // Members
    addMember, removeMember, getMembers, getMember,
    setActiveMember, getActiveMember, getActiveMemberId,
    setMemberName, setMemberHours, getMemberHours, getMemberFTE, getTeamFTE, getMemberBudgetAllocation,
    // Routes
    addRoute, removeRoute, getRoutes, getRoute,
    setActiveRoute, getActiveRoute, getActiveRouteId,
    setRouteLabel, setRouteRoundTrip,
    // Impact (per traveller)
    setRouteImpact, setMemberImpact, getMemberImpact, getRouteImpact,
    // Assignment
    assignMember, unassignMember,
    // Waypoints
    addWaypoint, removeWaypoint, moveWaypoint, setWaypointMode, setWaypointVehicles,
    // Stats
    getRouteLegs, legCO2, getRouteStats, getRouteGrade, getMemberGrade, getMemberCO2,
    getTeamCO2, getTeamAvoidableCO2, getTeamGrade, getTeamImpact, getTravellingMemberCount,
    // Budget (period chosen by the user)
    setTeamBudget, getTeamBudget, getMemberBudget,
    // Serialization
    serialize, deserialize,
    // Change notification
    onChange,
  };
})();