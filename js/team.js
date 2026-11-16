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
      roundTrip:         false, // true → every leg is travelled back in reverse
      impactFactor:      2,     // 1 | 2 | 3
      assignedMemberIds: [],    // string[]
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

  function setRouteImpact(id, factor) {
    const r = _routes.get(id);
    if (r) r.impactFactor = Number(factor);
    _changed();
  }

  // ── Member assignment ─────────────────────────────────────────────────────

  function assignMember(routeId, memberId) {
    const r = _routes.get(routeId);
    if (!r || r.assignedMemberIds.includes(memberId)) return;
    r.assignedMemberIds.push(memberId);
    _changed();
  }

  function unassignMember(routeId, memberId) {
    const r = _routes.get(routeId);
    if (!r) return;
    r.assignedMemberIds = r.assignedMemberIds.filter(id => id !== memberId);
    _changed();
  }

  // ── Waypoints ─────────────────────────────────────────────────────────────

  /** `mode` is the travel mode of the leg from the previous waypoint to this one. */
  function addWaypoint(routeId, coords, name, mode = 'plane') {
    const r = _routes.get(routeId);
    if (!r) return;
    r.waypoints.push([coords[0], coords[1]]);
    r.waypointNames.push(name || '');
    r.waypointModes.push(mode);
    _changed();
  }

  /** Removing a middle waypoint joins its neighbours using the following leg's mode. */
  function removeWaypoint(routeId, index) {
    const r = _routes.get(routeId);
    if (!r) return;
    r.waypoints.splice(index, 1);
    r.waypointNames.splice(index, 1);
    r.waypointModes.splice(index, 1);
    _changed();
  }

  function setWaypointMode(routeId, index, mode) {
    const r = _routes.get(routeId);
    if (!r || index <= 0 || index >= r.waypoints.length) return;
    r.waypointModes[index] = mode;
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

  /** Outbound legs of a route; leg i runs from waypoint i to waypoint i + 1. */
  function getRouteLegs(route) {
    const wp   = route.waypoints;
    const legs = [];
    for (let i = 0; i < wp.length - 1; i++) {
      const mode       = route.waypointModes[i + 1] || 'plane';
      const distanceKm = turf.distance(wp[i], wp[i + 1]);
      legs.push({
        from: wp[i], to: wp[i + 1], toIndex: i + 1, mode, distanceKm,
        co2Kg:     C.calcCO2(distanceKm, mode),
        timeHours: C.calcTravelTime(distanceKm, mode),
      });
    }
    return legs;
  }

  /** Stats for one route (single-person CO₂), including the return trip if enabled. */
  function getRouteStats(route) {
    const legs = getRouteLegs(route);
    const k    = route.roundTrip ? 2 : 1;
    return {
      distanceKm: k * legs.reduce((sum, l) => sum + l.distanceKm, 0),
      co2Kg:      k * legs.reduce((sum, l) => sum + l.co2Kg, 0),
      timeHours:  k * legs.reduce((sum, l) => sum + l.timeHours, 0),
      modes:      [...new Set(legs.map(l => l.mode))],
    };
  }

  /** Grade for a route, factoring in assigned members and impact. */
  function getRouteGrade(route) {
    const { co2Kg } = getRouteStats(route);
    const impact    = C.IMPACT_FACTORS[route.impactFactor];
    return C.calcGrade(co2Kg, route.assignedMemberIds.length, impact ? impact.weight : 1);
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

  /** Team total = sum of (co2Kg × memberCount) per route. */
  function getTeamCO2() {
    let total = 0;
    for (const r of _routes.values()) {
      const { co2Kg } = getRouteStats(r);
      total += co2Kg * r.assignedMemberIds.length;
    }
    return total;
  }

  /** Team impact = sum of (impact weight × memberCount) per route. */
  function getTeamImpact() {
    let total = 0;
    for (const r of _routes.values()) {
      const factor = C.IMPACT_FACTORS[r.impactFactor];
      const weight = factor ? factor.weight : 0;
      total += weight * r.assignedMemberIds.length;
    }
    return total;
  }

  /**
   * Averaged grade across all routes that have actual emissions and at
   * least one assigned member. Averages the underlying numeric score
   * (not the letter grades) and re-maps it through the same thresholds,
   * so it stays consistent with individual route grades.
   */
  function getTeamGrade() {
    const scores = [];
    for (const r of _routes.values()) {
      const { co2Kg } = getRouteStats(r);
      if (co2Kg > 0 && r.assignedMemberIds.length > 0) {
        scores.push(getRouteGrade(r).score);
      }
    }
    if (!scores.length) return null;
    const avgScore = scores.reduce((sum, s) => sum + s, 0) / scores.length;
    const entry = C.GRADE_THRESHOLDS.find(t => avgScore <= t.max) ?? C.GRADE_THRESHOLDS.at(-1);
    return { grade: entry.grade, color: entry.color, score: avgScore };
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
        assignedMemberIds: [...r.assignedMemberIds],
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
      return {
        id:                r.id,
        label:             String(r.label || `Route ${i + 1}`),
        waypoints,
        waypointNames:     waypoints.map((_, j) => String(names[j] ?? '')),
        waypointModes:     waypoints.map((_, j) => Object.hasOwn(C.CO2_FACTORS, modes[j]) ? modes[j] : 'plane'),
        roundTrip:         !!r.roundTrip,
        impactFactor:      Object.hasOwn(C.IMPACT_FACTORS, r.impactFactor) ? Number(r.impactFactor) : 2,
        assignedMemberIds: (Array.isArray(r.assignedMemberIds) ? r.assignedMemberIds : [])
                             .filter(id => memberIds.has(id)),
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
    setRouteLabel, setRouteRoundTrip, setRouteImpact,
    // Assignment
    assignMember, unassignMember,
    // Waypoints
    addWaypoint, removeWaypoint, moveWaypoint, setWaypointMode,
    // Stats
    getRouteLegs, getRouteStats, getRouteGrade, getMemberCO2, getTeamCO2, getTeamGrade, getTeamImpact,
    getTravellingMemberCount,
    // Budget
    setTeamBudget, getTeamBudget,
    // Serialization
    serialize, deserialize,
    // Change notification
    onChange,
  };
})();