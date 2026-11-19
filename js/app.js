/**
 * app.js — CarbonGlobe
 * Entry point: wires map ↔ ui, restores the autosave or seeds demo data.
 */
(function () {
  const { map: cgMap, ui: cgUI, team } = window.CG;

  const AUTOSAVE_KEY   = 'carbonglobe.autosave';
  const AUTOSAVE_DELAY = 500; // ms; coalesces bursts like waypoint dragging

  cgMap.initMap('map', {
    onRightClick:    coords          => cgUI.onMapRightClick(coords),
    onWaypointMove:  ()              => cgUI.onWaypointDragEnd(),
    onWaypointClick: (routeId, idx)  => cgUI.onWaypointClick(routeId, idx),
  });

  if (!restoreAutosave()) seedDemo();

  cgUI.initUI();

  // Autosave every change to the browser's local storage
  let saveTimer = null;
  team.onChange(() => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(writeAutosave, AUTOSAVE_DELAY);
  });
  window.addEventListener('pagehide', () => {
    if (saveTimer) writeAutosave();
  });

  function writeAutosave() {
    saveTimer = null;
    try {
      localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(team.serialize()));
    } catch (_) { /* storage blocked or full: the file save still works */ }
  }

  function restoreAutosave() {
    try {
      const raw = localStorage.getItem(AUTOSAVE_KEY);
      if (!raw) return false;
      team.deserialize(JSON.parse(raw));
      return true;
    } catch (_) {
      return false;
    }
  }

  /** Example plan shown on first visit: three members and one round-trip flight to India. */
  function seedDemo() {
    const max   = team.addMember('Max Mustermann', 40);
    const maria = team.addMember('Maria Musterfrau', 40);
    const otto = team.addMember('Otto Normalverbraucher', 20);
    team.setActiveMember(max);

    const route = team.addRoute('Konferenz Neu-Delhi');
    team.addWaypoint(route, [16.3738, 48.2082], 'Wien');  // [lng, lat]
    team.addWaypoint(route, [77.1025, 28.5562], 'Neu-Delhi', 'plane');
    team.setRouteRoundTrip(route, true);
    team.assignMember(route, max);
    team.assignMember(route, otto);
    team.setRouteImpact(route, 3);  // impact is per traveller, so set it after assigning
    team.setActiveRoute(route);
  }
})();
