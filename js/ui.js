/**
 * ui.js — CarbonGlobe
 * DOM rendering and event wiring.
 * Static buttons bound ONCE in _bindStaticEvents.
 * Dynamic lists rendered via innerHTML replacement.
 * Exposes: window.CG.ui
 */
window.CG = window.CG || {};

window.CG.ui = (function () {
  const C     = window.CG.constants;
  const team  = window.CG.team;
  const cgMap = window.CG.map;

  let _toastTimeout    = null;
  let _currentMode     = 'plane'; // travel mode for the next waypoint (Manuell + map)
  let _currentVehicles = 1;       // vehicles for the next car leg (Manuell + map)
  let _manualStepper   = null;    // stepper in the Manuell section
  let _expandedRouteId = null;    // route whose settings card is open

  // ── Bootstrap ─────────────────────────────────────────────────────────────

  function initUI() {
    _renderStaticIcons();
    _bindStaticEvents();
    _renderLegend();
    _renderFormulas();
    renderAll();
  }

  /** Fill the <span data-icon="…"> placeholders in index.html with Tabler icons. */
  function _renderStaticIcons() {
    document.querySelectorAll('[data-icon]').forEach(el => {
      el.innerHTML = CG.icons.html(el.dataset.icon);
    });
  }

  /**
   * "So entstehen die Noten": draws each grade scale from its thresholds and the
   * impact levels from IMPACT_FACTORS, so the legend follows the constants.
   * data-marks lists the shares to label below the scale ("0.5:Ziel" adds a word).
   */
  function _renderLegend() {
    const scales = { team: C.TEAM_GRADE_THRESHOLDS, route: C.ROUTE_GRADE_THRESHOLDS };
    const pct    = v => `${(v * 100).toLocaleString('de')} %`;

    document.querySelectorAll('.legend-scale[data-scale]').forEach(el => {
      const thresholds = scales[el.dataset.scale];
      if (!thresholds) return;
      const lastMax = thresholds.filter(t => Number.isFinite(t.max)).at(-1).max;
      const end     = lastMax * 1.25;                       // leaves room for the F zone
      const pos     = v => `${(Math.min(v, end) / end) * 100}%`;

      let from = 0;
      const zones = thresholds.map(t => {
        const to   = Math.min(t.max, end);
        const html = `<span style="flex:${(to - from) * 100};background:${C.GRADE_COLORS[t.grade]}"
                            title="Note ${t.grade}: ${Number.isFinite(t.max) ? `bis ${pct(t.max)}` : `über ${pct(from)}`}">${t.grade}</span>`;
        from = to;
        return html;
      }).join('');

      const marks = (el.dataset.marks || '').split(',').filter(Boolean).map(m => {
        const [v, word] = m.split(':');
        return `<span style="left:${pos(+v)}">${pct(+v)}${word ? ` ${word}` : ''}</span>`;
      }).join('');

      el.innerHTML = `<div class="legend-zones">${zones}</div>
                      <div class="legend-marks"><span class="start">0 %</span>${marks}</div>`;
    });

    document.querySelectorAll('.legend-impacts[data-impacts]').forEach(el => {
      el.innerHTML = Object.entries(C.IMPACT_FACTORS).reverse().map(([level, f]) => {
        const value = el.dataset.impacts === 'shift'
          ? (f.gradeShift > 0 ? `+${f.gradeShift}` : f.gradeShift < 0 ? `−${-f.gradeShift}` : '±0')
          : `+${C.impactPoints(+level)}`;
        return `<span class="legend-pill">${_impactIcon(level)}${f.label} ${value}</span>`;
      }).join('');
    });
  }

  /** Typeset the grade formulas with KaTeX; without it (offline) the plain-text fallback stays. */
  function _renderFormulas() {
    if (!window.katex) return;
    document.querySelectorAll('.tex[data-tex]').forEach(el => {
      try {
        katex.render(el.dataset.tex, el, { displayMode: true, throwOnError: true });
      } catch (err) {
        console.warn('Formel konnte nicht gesetzt werden:', err.message);
      }
    });
  }

  function _bindStaticEvents() {

    // ── Save / load ───────────────────────────────────────────────────────
    const loadInput = document.getElementById('load-input');
    document.getElementById('btn-new').addEventListener('click', _handleNew);
    document.getElementById('btn-save').addEventListener('click', _handleSave);
    document.getElementById('btn-load').addEventListener('click', () => loadInput.click());
    loadInput.addEventListener('change', () => {
      const file = loadInput.files[0];
      loadInput.value = ''; // allow re-loading the same file
      if (file) _handleLoad(file);
    });

    // ── Team tab ──────────────────────────────────────────────────────────
    document.getElementById('btn-add-member').addEventListener('click', _handleAddMember);
    document.getElementById('new-member-name').addEventListener('keypress', e => {
      if (e.key === 'Enter') _handleAddMember();
    });

    // ── Route tab ─────────────────────────────────────────────────────────
    document.getElementById('btn-add-route').addEventListener('click', () => {
      const input = document.getElementById('new-route-name');
      const label = input.value.trim();
      const id    = team.addRoute(label || undefined);
      input.value = '';
      team.setActiveRoute(id);
      cgMap.updateRouteLayers(team.getRoute(id));
      renderAll();
    });

    document.getElementById('new-route-name').addEventListener('keypress', e => {
      if (e.key === 'Enter') document.getElementById('btn-add-route').click();
    });

    document.getElementById('btn-search').addEventListener('click', _handleSearch);
    document.getElementById('search-input').addEventListener('keypress', e => {
      if (e.key === 'Enter') _handleSearch();
    });

    // Manual mode buttons — pick the mode for the next waypoint
    document.querySelectorAll('#manual-modes .mode-btn').forEach(btn => {
      btn.addEventListener('click', () => setCurrentMode(btn.dataset.mode));
    });

    // Manual vehicle count — shown while a car mode is selected
    const manualVehicles = document.getElementById('manual-vehicles');
    manualVehicles.innerHTML = _vehicleField(_currentVehicles, C.isPerVehicle(_currentMode));
    _manualStepper = _bindStepper(manualVehicles, n => { _currentVehicles = n; }, _handleSearch);

    // Route cards — one delegated handler for the re-rendered list
    const routeList = document.getElementById('route-list');
    routeList.addEventListener('click', _handleRouteListClick);
    routeList.addEventListener('change', _handleRouteListChange);
    routeList.addEventListener('keydown', e => {
      if (e.key === 'Enter' && e.target.matches('.js-route-name')) e.target.blur();
    });

    // Waypoint list — collapsed by default
    const wpToggle = document.getElementById('btn-toggle-waypoints');
    wpToggle.addEventListener('click', () => {
      const list = document.getElementById('waypoint-list');
      list.hidden = !list.hidden;
      wpToggle.setAttribute('aria-expanded', String(!list.hidden));
    });

    // ── Dashboard tab ─────────────────────────────────────────────────────
    document.getElementById('btn-set-budget').addEventListener('click', () => {
      const val = parseFloat(document.getElementById('budget-input').value);
      if (isNaN(val) || val <= 0) return showToast('Bitte ein gültiges Budget eingeben.');
      team.setTeamBudget(val);
      cgMap.refreshAllLayers(); // route grades (and colours) depend on the budget
      renderAll();
      showToast(`Budget gesetzt: ${C.formatCO2(val)}`, 'success');
    });

    // ── Settings ──────────────────────────────────────────────────────────
    document.getElementById('style-select').addEventListener('change', e => {
      cgMap.changeMapStyle(e.target.value);
    });

    document.getElementById('btn-font-larger').addEventListener('click', () => {
      _adjustFontSize(1);
    });

    document.getElementById('btn-font-smaller').addEventListener('click', () => {
      _adjustFontSize(-1);
    });

    const themeToggle = document.getElementById('theme-toggle');
    themeToggle.addEventListener('change', () => {
      document.body.classList.toggle('light-theme', themeToggle.checked);
    });

    // ── Info panel ──────────────────────────────────────────────────────────
    const infoBtn   = document.getElementById('btn-info-toggle');
    const infoPanel = document.getElementById('info-panel');

    infoBtn.addEventListener('click', () => {
      const isOpen = infoPanel.classList.toggle('open');
      infoPanel.setAttribute('aria-hidden', !isOpen);
    });

    document.addEventListener('click', e => {
      if (!infoPanel.classList.contains('open')) return;
      if (e.target === infoBtn || infoBtn.contains(e.target) || infoPanel.contains(e.target)) return;
      infoPanel.classList.remove('open');
      infoPanel.setAttribute('aria-hidden', 'true');
    });

    // ── Tabs (sidebar and dashboard each switch independently) ────────────
    document.querySelectorAll('.tab-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const panel = btn.closest('#sidebar, #dashboard-panel');
        panel.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b === btn));
        panel.querySelectorAll('.tab-pane').forEach(p => p.classList.toggle('active', p.id === btn.dataset.tab));
      });
    });
  }

  function _handleAddMember() {
    const input = document.getElementById('new-member-name');
    const hoursRaw = parseFloat(document.getElementById('new-member-hours').value);
    const hours = isNaN(hoursRaw) || hoursRaw <= 0
      ? C.DEFAULT_WORKING_HOURS
      : Math.min(Math.max(Math.round(hoursRaw * 2) / 2, 0.5), 80);
    const name  = input.value.trim() || `Mitglied ${team.getMembers().length + 1}`;
    const id    = team.addMember(name, hours);
    team.setActiveMember(id);
    input.value = '';
    document.getElementById('new-member-hours').value = '';
    cgMap.refreshAllLayers(); // a new member shrinks everyone's budget share
    renderAll();
  }

  function _adjustFontSize(delta) {
    const current = parseFloat(getComputedStyle(document.documentElement).fontSize.replace('px', '')) || 13;
    const next    = Math.min(18, Math.max(11, current + delta));
    document.documentElement.style.fontSize = `${next}px`;
  }

  // ── Icons (Tabler, see js/icons.js) ───────────────────────────────────────

  const _icon = (name, opts) => CG.icons.html(name, opts);
  /** Transport mode icon, e.g. _modeIcon('plane'). */
  const _modeIcon = mode => C.CO2_FACTORS[mode] ? _icon(C.CO2_FACTORS[mode].icon) : '';
  /** Impact level as a coloured dot (red Niedrig, yellow Mittel, green Hoch). */
  const _impactIcon = level => {
    const f = C.IMPACT_FACTORS[level];
    return f ? _icon('dot', { color: f.color, cls: 'impact-dot' }) : '';
  };

  // ── Map callbacks & popups ─────────────────────────────────────────────────

  /** Mode buttons; `withCost` adds a slot for the leg's CO₂ (filled by _fillLegCosts). */
  function _modeButtons(activeMode, withCost = false) {
    return Object.entries(C.CO2_FACTORS).map(([mode, f]) => `
      <button class="mode-btn ${mode === activeMode ? 'active' : ''}" data-mode="${mode}" title="${f.label}">
        <span class="mode-icon">${_icon(f.icon)}</span>${f.short}${withCost ? '<span class="mode-cost" data-cost></span>' : ''}
      </button>`).join('');
  }

  /**
   * Compares the travel modes for one leg: writes each mode's CO₂ per person
   * (incl. the way back on round trips) into its button, marks the cleanest
   * mode with a leaf, dims modes above the baseline, and names the baseline.
   */
  function _fillLegCosts(el, distKm, vehicles, route) {
    const travellers = route.assignedMemberIds.length;
    const k          = route.roundTrip ? 2 : 1;
    const baseline   = C.baselineMode(distKm);
    const costs      = Object.fromEntries(Object.keys(C.CO2_FACTORS).map(mode =>
      [mode, k * team.legCO2(distKm, mode, C.isPerVehicle(mode) ? vehicles : null, travellers).perPerson]));
    const minKg      = Math.min(...Object.values(costs));

    Object.entries(costs).forEach(([mode, kg]) => {
      const btn       = el.querySelector(`.mode-btn[data-mode="${mode}"]`);
      const avoidable = Math.max(0, kg - costs[baseline]);
      btn.querySelector('[data-cost]').textContent = C.formatCO2Short(kg);
      btn.classList.toggle('best', kg === minKg);
      btn.classList.toggle('avoidable', avoidable > 0.05);
      btn.title = `${C.CO2_FACTORS[mode].label}: ${C.formatCO2(kg)} pro Person` +
        (avoidable > 0.05 ? ` · davon ${C.formatCO2(avoidable)} vermeidbar` : '');
    });

    const ref = C.CO2_FACTORS[baseline];
    el.querySelector('[data-leg-info]').innerHTML =
      `${Math.round(distKm).toLocaleString('de')} km${k === 2 ? ' · hin & zurück' : ''} · Vergleich: ${_icon(ref.icon)} ${ref.label}` +
      (baseline === 'plane' ? ` (über ${C.OVERLAND_MAX_KM.toLocaleString('de')} km)` : '');
  }

  function _addWaypoint(routeId, coords, name, mode, vehicles) {
    team.addWaypoint(routeId, coords, name, mode, vehicles);
    cgMap.updateRouteLayers(team.getRoute(routeId));
    renderAll();
  }

  // ── Vehicle stepper (car legs) ─────────────────────────────────────────────
  // A − [n] + control inside a collapsible row that slides open for car modes.
  // Change it with the buttons, by typing, or with the mouse wheel over it.

  const WHEEL_STEP = 60; // accumulated wheel delta per step; tames trackpads

  function _vehicleWord(n) { return n === 1 ? 'Fahrzeug' : 'Fahrzeuge'; }

  /** `extra` is markup placed under the stepper, inside the same reveal. */
  function _vehicleField(value, open, extra = '') {
    return `
      <div class="reveal ${open ? 'open' : ''}" data-vehicle-reveal>
        <div class="reveal-inner">
          <div class="vehicle-field">
            <span class="vehicle-label">
              <span class="field-label">Fahrzeuge</span>
              <span class="vehicle-hint">CO₂ pro Fahrzeug, geteilt durch alle Mitreisenden</span>
            </span>
            <div class="stepper" title="Anzahl der Fahrzeuge (Mausrad zum Ändern)">
              <button type="button" class="stepper-btn" data-step="-1" aria-label="Ein Fahrzeug weniger">−</button>
              <input type="number" class="stepper-input js-vehicles" min="1" max="${C.MAX_VEHICLES}" step="1"
                     value="${value}" inputmode="numeric" aria-label="Anzahl Fahrzeuge" />
              <button type="button" class="stepper-btn" data-step="1" aria-label="Ein Fahrzeug mehr">+</button>
            </div>
          </div>
          ${extra}
        </div>
      </div>`;
  }

  /**
   * Wires a stepper rendered by _vehicleField. `onChange(n)` runs for every
   * new valid value; `onEnter` (optional) runs when Enter is pressed in the box.
   */
  function _bindStepper(root, onChange, onEnter) {
    const stepper = root.querySelector('.stepper');
    const input   = stepper.querySelector('.js-vehicles');
    const buttons = stepper.querySelectorAll('[data-step]');
    let wheelAcc  = 0;

    const sync = n => {
      buttons[0].disabled = n <= 1;
      buttons[1].disabled = n >= C.MAX_VEHICLES;
    };

    const set = (value, dir = 0) => {
      const n = C.clampVehicles(value);
      if (n === +input.value && input.value !== '') return sync(n);
      input.value = n;
      sync(n);
      if (dir) {
        input.animate(
          [{ transform: `translateY(${dir > 0 ? 45 : -45}%)`, opacity: 0 }, { transform: 'none', opacity: 1 }],
          { duration: 170, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
      }
      onChange(n);
    };

    buttons.forEach(b => b.addEventListener('click', e => {
      e.stopPropagation();
      set(+input.value + +b.dataset.step, +b.dataset.step);
    }));

    stepper.addEventListener('wheel', e => {
      e.preventDefault();
      e.stopPropagation(); // don't zoom the map underneath a popup
      wheelAcc += e.deltaY;
      if (Math.abs(wheelAcc) < WHEEL_STEP && e.deltaMode === 0) return;
      const dir = wheelAcc < 0 ? 1 : -1;
      wheelAcc = 0;
      set(+input.value + dir, dir);
    }, { passive: false });

    input.addEventListener('input', () => {
      if (input.value === '') return;
      const n = C.clampVehicles(input.value);
      sync(n);
      onChange(n);
    });
    input.addEventListener('change', () => set(input.value));
    input.addEventListener('focus', () => input.select());
    input.addEventListener('keydown', e => {
      e.stopPropagation(); // keep map keyboard shortcuts out of the box
      if (e.key === 'Enter') {
        set(input.value);
        onEnter?.();
      }
    });

    sync(C.clampVehicles(input.value));
    // show(n): display a value chosen elsewhere, without animating or reporting it
    const show = n => { input.value = n; sync(n); };
    return { set, show, input };
  }

  function _setReveal(root, open) {
    root.querySelector('[data-vehicle-reveal]')?.classList.toggle('open', open);
  }

  /** Right-click: choose how to travel to the clicked spot (or set the start). */
  function onMapRightClick(coords) {
    const r = team.getActiveRoute();
    if (!r) return showToast('Bitte zuerst eine Route auswählen oder erstellen.');

    const el = document.createElement('div');
    el.className = 'map-popup';

    if (!r.waypoints.length) {
      el.innerHTML = `
        <div class="popup-title">Neue Route „${C.escHtml(r.label)}“</div>
        <button class="btn-primary btn-block" data-start>${_icon('map-pin')} Start hier setzen</button>`;
      el.querySelector('[data-start]').addEventListener('click', () => {
        _addWaypoint(r.id, coords, '', _currentMode, _currentVehicles);
        cgMap.closePopup();
      });
      return cgMap.openPopup(coords, el);
    }

    // Car modes first open the vehicle row and wait for "Hinzufügen";
    // every other mode adds the waypoint straight away.
    let mode = _currentMode;
    const addLabel = () => `${_modeIcon(mode)} Mit ${_currentVehicles} ${_currentVehicles === 1 ? 'Fahrzeug' : 'Fahrzeugen'} hinzufügen`;

    el.innerHTML = `
      <div class="popup-title">Weiter nach hier mit</div>
      <div class="mode-grid">${_modeButtons(mode, true)}</div>
      <div class="leg-info" data-leg-info></div>
      ${_vehicleField(_currentVehicles, C.isPerVehicle(mode),
        `<button class="btn-primary btn-block vehicle-add" data-add>${addLabel()}</button>`)}`;

    const distKm = turf.distance(r.waypoints.at(-1), coords);
    _fillLegCosts(el, distKm, _currentVehicles, r);

    const addBtn = el.querySelector('[data-add]');
    const add = () => {
      _addWaypoint(r.id, coords, '', mode, _currentVehicles);
      cgMap.closePopup();
    };

    _bindStepper(el, n => {
      _currentVehicles = n;
      addBtn.innerHTML = addLabel();
      _fillLegCosts(el, distKm, n, r);
      renderModeSwitcher();
    }, add);

    addBtn.addEventListener('click', add);

    el.querySelectorAll('.mode-btn').forEach(btn => btn.addEventListener('click', () => {
      mode = btn.dataset.mode;
      setCurrentMode(mode);
      if (!C.isPerVehicle(mode)) return add();
      el.querySelectorAll('.mode-btn').forEach(b => b.classList.toggle('active', b === btn));
      addBtn.innerHTML = addLabel();
      _setReveal(el, true);
    }));

    cgMap.openPopup(coords, el);
  }

  /** Left-click on a waypoint: change the mode of the leg arriving there, or delete it. */
  function onWaypointClick(routeId, idx) {
    if (team.getActiveRouteId() !== routeId) {
      team.setActiveRoute(routeId);
      _expandedRouteId = null;
      cgMap.refreshAllLayers();
      renderAll();
    }

    const r      = team.getRoute(routeId);
    const coords = r.waypoints[idx];
    const name   = r.waypointNames[idx] || `${coords[1].toFixed(2)}, ${coords[0].toFixed(2)}`;

    const mode = r.waypointModes[idx];
    const el   = document.createElement('div');
    el.className = 'map-popup';
    el.innerHTML = `
      <div class="popup-title">${idx + 1}. ${C.escHtml(name)}</div>
      ${idx > 0
        ? `<div class="field-label">Anreise mit</div>
           <div class="mode-grid">${_modeButtons(mode, true)}</div>
           <div class="leg-info" data-leg-info></div>
           ${_vehicleField(r.waypointVehicles[idx], C.isPerVehicle(mode))}`
        : `<div class="popup-sub">Startpunkt</div>`}
      <button class="btn-danger btn-block" data-delete>Wegpunkt löschen</button>`;

    const redraw = () => {
      cgMap.updateRouteLayers(team.getRoute(routeId));
      renderAll();
    };

    if (idx > 0) {
      const distKm = turf.distance(r.waypoints[idx - 1], coords);
      _fillLegCosts(el, distKm, r.waypointVehicles[idx], r);
      _bindStepper(el, n => {
        team.setWaypointVehicles(routeId, idx, n);
        _fillLegCosts(el, distKm, n, r);
        redraw();
      });
    }

    el.querySelectorAll('.mode-btn').forEach(btn => btn.addEventListener('click', () => {
      team.setWaypointMode(routeId, idx, btn.dataset.mode);
      el.querySelectorAll('.mode-btn').forEach(b => b.classList.toggle('active', b === btn));
      _setReveal(el, C.isPerVehicle(btn.dataset.mode));
      redraw();
    }));

    el.querySelector('[data-delete]').addEventListener('click', () => {
      team.removeWaypoint(routeId, idx);
      cgMap.closePopup();
      redraw();
    });

    cgMap.openPopup(coords, el);
  }

  function onWaypointDragEnd() {
    renderAll();
  }

  // ── Master render ──────────────────────────────────────────────────────────

  function renderAll() {
    renderMemberList();
    renderRouteList();
    renderWaypointList();
    renderModeSwitcher();
    renderDashboard();
  }

  // ── Member list (Team tab) ─────────────────────────────────────────────────

  function renderMemberList() {
    const el      = document.getElementById('member-list');
    const members = team.getMembers();
    const active  = team.getActiveMember();

    if (!members.length) {
      el.innerHTML = `<div class="empty-hint">Noch keine Mitglieder.</div>`;
      return;
    }

    el.innerHTML = members.map(m => {
      const hours = m.workingHours || C.DEFAULT_WORKING_HOURS;
      return `
        <div class="member-item ${m.id === active?.id ? 'active' : ''}"
             data-id="${m.id}">
          <div class="member-dot" style="background:${m.color}"></div>
          <div class="member-info">
            <span class="member-name js-member-name" contenteditable="true" data-id="${m.id}">${C.escHtml(m.name)}</span>
            <label class="member-hours-wrapper">
              <input type="number" class="member-hours js-member-hours" data-id="${m.id}" min="0.5" max="80" step="0.5" value="${hours.toFixed(1)}" title="Arbeitsstunden pro Woche bearbeiten" />
              <span class="member-hours-suffix">h / Woche</span>
            </label>
          </div>
          <button class="icon-btn js-del-member" data-id="${m.id}" title="Löschen">${_icon('x')}</button>
        </div>`;
    }).join('');

    el.querySelectorAll('.member-item').forEach(row => {
      row.addEventListener('click', e => {
        if (e.target.closest('.js-del-member') || e.target.closest('.js-member-name') || e.target.closest('.js-member-hours') || e.target.closest('.member-hours-wrapper')) return;
        team.setActiveMember(row.dataset.id);
        renderAll();
      });
    });

    el.querySelectorAll('.js-member-name').forEach(field => {
      field.addEventListener('blur', () => {
        const id = field.dataset.id;
        team.setMemberName(id, field.textContent);
        // Don't call renderAll() - only update dashboard
        renderDashboard();
      });
      field.addEventListener('keypress', e => {
        if (e.key === 'Enter') {
          e.preventDefault();
          field.blur();
        }
      });
    });

    el.querySelectorAll('.js-member-hours').forEach(field => {
      // Save to team data on every keystroke — team is the source of truth
      field.addEventListener('input', () => {
        const id    = field.dataset.id;
        const value = parseFloat(field.value);
        if (!isNaN(value) && value > 0) {
          team.setMemberHours(id, Math.min(value, 80));
        }
      });

      // Snap to nearest 0.5 and clamp to [0.5, 80] once the user is done editing
      field.addEventListener('blur', () => {
        const id    = field.dataset.id;
        const raw   = parseFloat(field.value);
        const value = isNaN(raw) || raw <= 0
          ? team.getMemberHours(id)
          : Math.min(Math.max(Math.round(raw * 2) / 2, 0.5), 80);
        team.setMemberHours(id, value);
        field.value = value.toFixed(1);
        // Hours change everyone's budget share, and with it the route grades
        cgMap.refreshAllLayers();
        renderRouteList();
        renderDashboard();
      });

      field.addEventListener('keypress', e => {
        if (e.key === 'Enter') {
          e.preventDefault();
          field.blur();
        }
      });
    });

    el.querySelectorAll('.js-del-member').forEach(btn => {
      btn.addEventListener('click', () => {
        team.removeMember(btn.dataset.id);
        // Refresh all route layers (grade/color may change)
        team.getRoutes().forEach(r => cgMap.updateRouteLayers(r));
        renderAll();
      });
    });
  }

  // ── Route list (Route tab) ─────────────────────────────────────────────────
  // Click a route to select it; click the selected route again to open its
  // settings card (so a double-click on a new route selects and opens it).

  function _modeIcons(modes) {
    return modes.map(_modeIcon).join('');
  }

  /** Explains a member grade: base grade from the budget share, then the impact shift. */
  function _memberGradeTitle(g) {
    const mean = g.shift.toLocaleString('de', { maximumFractionDigits: 2, signDisplay: 'exceptZero' });
    return `Note ${g.grade}: ${C.formatPercent(g.score)} des eigenen Budgets ergibt ${g.baseGrade}` +
      (g.routes ? `, Impact Ø ${mean} über ${g.routes} Route${g.routes === 1 ? '' : 'n'} → ${g.grade}` : ' (keine Reisen)');
  }

  /** Explains a route grade: how much of the travellers' (impact-weighted) budget it uses. */
  function _routeGradeTitle(g) {
    return `Note ${g.grade}: ${C.formatPercent(g.score)} des Budgets der Mitreisenden (gewichtet mit Impact, vermeidbares CO₂ doppelt)`;
  }

  function _routeTags(route) {
    const s           = team.getRouteStats(route);
    const memberCount = route.assignedMemberIds.length;
    const tags        = [];

    if (s.modes.length)
      tags.push(`<span class="tag" title="Verkehrsmittel">${_modeIcons(s.modes)}</span>`);
    if (route.roundTrip)
      tags.push(`<span class="tag" title="Hin- und Rückreise">${_icon('round-trip')}</span>`);
    // Impact is per traveller: show each level that occurs, Hoch first
    const levels = [...new Set(route.assignedMemberIds.map(mid => team.getMemberImpact(route, mid)))].sort((a, b) => b - a);
    if (levels.length) {
      tags.push(`<span class="tag" title="Impact: ${levels.map(l => C.IMPACT_FACTORS[l].label).join(', ')}">${
        levels.map(_impactIcon).join('')}</span>`);
    }
    tags.push(`<span class="tag" title="${memberCount} Person${memberCount !== 1 ? 'en' : ''}">${_icon('user')} ${memberCount}</span>`);

    const g = s.co2Kg > 0 ? team.getRouteGrade(route) : null;
    tags.push(g
      ? `<span class="tag tag-grade" style="--grade:${g.color}" title="${_routeGradeTitle(g)}">${g.grade}</span>`
      : `<span class="tag tag-muted" title="Noch keine Note">—</span>`);
    return tags.join('');
  }

  function _routeSettings(route) {
    const members    = team.getMembers();
    const sharedLvl  = team.getRouteImpact(route);   // null when travellers differ
    const travelling = route.assignedMemberIds.length > 0;
    const impactButtons = Object.entries(C.IMPACT_FACTORS).map(([key, f]) => `
      <button class="impact-btn ${+key === sharedLvl ? 'active' : ''}" ${travelling ? '' : 'disabled'}
              data-action="impact" data-impact="${key}"
              title="${f.label} für alle Mitreisenden"><span class="mode-icon">${_impactIcon(key)}</span>${f.label}</button>`).join('');

    const assignRows = members.length
      ? members.map(m => {
          const assigned = route.assignedMemberIds.includes(m.id);
          const level    = assigned ? team.getMemberImpact(route, m.id) : null;
          const picker   = assigned ? `
              <div class="impact-picker" role="group" aria-label="Impact für ${C.escHtml(m.name)}">
                ${Object.entries(C.IMPACT_FACTORS).map(([key, f]) => `
                  <button class="impact-pick ${+key === level ? 'active' : ''}"
                          data-action="member-impact" data-member-id="${m.id}" data-impact="${key}"
                          title="Impact ${f.label}" aria-pressed="${+key === level}">${_impactIcon(key)}</button>`).join('')}
              </div>` : '';
          return `
            <div class="assign-row ${assigned ? 'assigned' : ''}">
              <span class="member-dot" style="background:${m.color}"></span>
              <div class="assign-main">
                <span class="assign-name">${C.escHtml(m.name)}</span>
                ${picker}
              </div>
              <button class="assign-btn ${assigned ? 'assigned' : ''}"
                      data-action="assign" data-member-id="${m.id}"
                      title="${assigned ? 'Entfernen' : 'Hinzufügen'}">${_icon(assigned ? 'check' : 'plus')}</button>
            </div>`;
        }).join('')
      : `<div class="empty-hint flush">Erst Mitglieder im Team-Tab anlegen.</div>`;

    return `
      <div class="route-body">
        <label class="field">
          <span class="field-label">Name</span>
          <input type="text" class="js-route-name" value="${C.escHtml(route.label)}" />
        </label>
        <label class="switch-row">
          <span>Hin- und Rückreise</span>
          <input type="checkbox" class="switch js-roundtrip" ${route.roundTrip ? 'checked' : ''} />
        </label>
        <div class="field">
          <span class="field-label">Mitglieder · Impact je Person</span>
          ${assignRows}
        </div>
        ${travelling ? `
        <details class="impact-all">
          <summary>Impact für alle Mitreisenden setzen</summary>
          <div class="impact-all-body">
            <span class="impact-all-hint">Überschreibt die Einstellungen der einzelnen Personen.</span>
            <div class="impact-row">${impactButtons}</div>
          </div>
        </details>` : ''}
      </div>`;
  }

  function renderRouteList() {
    const el            = document.getElementById('route-list');
    const activeRouteId = team.getActiveRouteId();
    const routes        = team.getRoutes();

    if (!routes.length) {
      el.innerHTML = `<div class="empty-hint">Noch keine Routen — klicke "+ Route".</div>`;
      return;
    }

    el.innerHTML = routes.map(route => {
      const active   = route.id === activeRouteId;
      const expanded = active && route.id === _expandedRouteId;
      return `
        <div class="route-item ${active ? 'active' : ''} ${expanded ? 'expanded' : ''}"
             data-route-id="${route.id}">
          <div class="route-head" data-action="toggle">
            <div class="route-header">
              <span class="route-label">${C.escHtml(route.label)}</span>
              <span class="chevron" aria-hidden="true">▸</span>
              <button class="icon-btn" data-action="delete" title="Löschen">${_icon('x')}</button>
            </div>
            <div class="route-tags">${_routeTags(route)}</div>
          </div>
          ${expanded ? _routeSettings(route) : ''}
        </div>`;
    }).join('');
  }

  function _handleRouteListClick(e) {
    const item   = e.target.closest('.route-item');
    const action = e.target.closest('[data-action]')?.dataset.action;
    if (!item || !action) return;
    const id = item.dataset.routeId;

    switch (action) {
      case 'toggle':
        if (team.getActiveRouteId() === id) {
          _expandedRouteId = _expandedRouteId === id ? null : id;
        } else {
          team.setActiveRoute(id);
          _expandedRouteId = null;
          cgMap.refreshAllLayers();
        }
        break;
      case 'delete':
        cgMap.closePopup();
        cgMap.removeRouteLayers(id);
        team.removeRoute(id);
        if (_expandedRouteId === id) _expandedRouteId = null;
        cgMap.refreshAllLayers();
        break;
      case 'impact': {
        const route = team.getRoute(id);
        const level = +e.target.closest('[data-impact]').dataset.impact;
        // Travellers with different levels would lose their individual settings: ask first
        if (route.assignedMemberIds.length > 1 && team.getRouteImpact(route) === null &&
            !confirm(`Impact für alle ${route.assignedMemberIds.length} Mitreisenden auf „${C.IMPACT_FACTORS[level].label}“ setzen? Die einzelnen Einstellungen gehen verloren.`)) return;
        team.setRouteImpact(id, level);
        cgMap.updateRouteLayers(team.getRoute(id));
        break;
      }
      case 'member-impact': {
        const btn = e.target.closest('[data-impact]');
        team.setMemberImpact(id, btn.dataset.memberId, btn.dataset.impact);
        cgMap.updateRouteLayers(team.getRoute(id));
        break;
      }
      case 'assign': {
        const mid = e.target.closest('[data-member-id]').dataset.memberId;
        if (team.getRoute(id).assignedMemberIds.includes(mid)) team.unassignMember(id, mid);
        else                                                   team.assignMember(id, mid);
        cgMap.updateRouteLayers(team.getRoute(id));
        break;
      }
    }
    renderAll();
  }

  function _handleRouteListChange(e) {
    const id = e.target.closest('.route-item')?.dataset.routeId;
    if (!id) return;

    if (e.target.matches('.js-route-name')) {
      const label = e.target.value.trim();
      if (label) team.setRouteLabel(id, label);
    } else if (e.target.matches('.js-roundtrip')) {
      team.setRouteRoundTrip(id, e.target.checked);
      cgMap.updateRouteLayers(team.getRoute(id));
    }
    renderAll();
  }

  function _memberDots(memberIds) {
    return memberIds.map(id => {
      const m = team.getMember(id);
      if (!m) return '';
      return `<span class="dash-trip-chip"><span class="member-dot-sm" style="background:${m.color}"></span>${C.escHtml(m.name)}</span>`;
    }).join('');
  }

  // ── Waypoint list ──────────────────────────────────────────────────────────

  function renderWaypointList() {
    const el    = document.getElementById('waypoint-list');
    const route = team.getActiveRoute();

    document.getElementById('waypoint-count').textContent =
      route?.waypoints.length ? `(${route.waypoints.length})` : '';

    if (!route) {
      el.innerHTML = `<div class="empty-hint">Route auswählen, dann Punkte per Rechtsklick setzen.</div>`;
      return;
    }
    if (!route.waypoints.length) {
      el.innerHTML = `<div class="empty-hint">Noch keine Wegpunkte — Rechtsklick auf Karte oder Ort suchen.</div>`;
      return;
    }

    el.innerHTML = route.waypoints.map((wp, i) => {
      const name  = route.waypointNames[i] || '';
      const label = name || `${wp[0].toFixed(2)}, ${wp[1].toFixed(2)}`;
      const mode  = i > 0 ? C.CO2_FACTORS[route.waypointModes[i]] : null;
      const cars  = mode?.perVehicle ? route.waypointVehicles[i] : 0;
      return `
        <div class="wp-item" data-fidx="${i}">
          <span class="wp-num">${i + 1}</span>
          <div class="wp-info">
            <span class="wp-name">${C.escHtml(label)}</span>
            <span class="wp-coords">${mode ? `${_icon(mode.icon)} ` : 'Start · '}${cars
              ? `<span class="vehicle-chip" title="${cars} ${_vehicleWord(cars)}">×${cars}</span> ` : ''}${wp[0].toFixed(4)}, ${wp[1].toFixed(4)}</span>
          </div>
          <button class="icon-btn wp-fly" data-lng="${wp[0]}" data-lat="${wp[1]}" title="Ansehen">${_icon('focus')}</button>
          <button class="icon-btn js-wp-del" data-idx="${i}" title="Entfernen">${_icon('x')}</button>
        </div>`;
    }).join('');

    el.querySelectorAll('.wp-item').forEach(row => {
      const fIdx = +row.dataset.fidx;
      row.addEventListener('mouseenter', () => cgMap.setPointHover(route.id, fIdx, true));
      row.addEventListener('mouseleave', () => cgMap.setPointHover(route.id, fIdx, false));
    });

    el.querySelectorAll('.wp-fly').forEach(btn => {
      btn.addEventListener('click', () => cgMap.flyTo([+btn.dataset.lng, +btn.dataset.lat], 6));
    });

    el.querySelectorAll('.js-wp-del').forEach(btn => {
      btn.addEventListener('click', () => {
        const r = team.getActiveRoute();
        if (!r) return;
        team.removeWaypoint(r.id, +btn.dataset.idx);
        cgMap.closePopup();
        cgMap.updateRouteLayers(team.getRoute(r.id));
        renderAll();
      });
    });
  }

  // ── Mode switcher (Manuell) ────────────────────────────────────────────────

  function setCurrentMode(mode) {
    if (!C.CO2_FACTORS[mode]) return;
    _currentMode = mode;
    renderModeSwitcher();
  }

  function getCurrentMode() { return _currentMode; }

  function renderModeSwitcher() {
    document.querySelectorAll('#manual-modes .mode-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.mode === _currentMode);
    });
    _setReveal(document.getElementById('manual-vehicles'), C.isPerVehicle(_currentMode));
    // Keep in step with a count chosen in a map popup (without the slide animation)
    if (_manualStepper && +_manualStepper.input.value !== _currentVehicles && document.activeElement !== _manualStepper.input) {
      _manualStepper.show(_currentVehicles);
    }
  }

  // ── Dashboard ──────────────────────────────────────────────────────────────

  /**
   * Gesamt hero: colour everything in the current grade's colour and draw the
   * grade zones (TEAM_GRADE_THRESHOLDS) as a thin strip under the progress bar.
   * The bar runs to 125 % of the budget (further when over it), so the F zone stays visible.
   */
  function _renderHeroMeter(share, grade) {
    const hero  = document.getElementById('team-hero');
    const bar   = document.getElementById('team-budget-bar');
    const scale = document.getElementById('team-grade-scale');
    const end   = Math.min(Math.max(1.25, share * 1.05), 3);
    const pos   = v => `${(Math.min(v, end) / end) * 100}%`;

    if (grade) hero.style.setProperty('--grade-color', grade.color);
    else       hero.style.removeProperty('--grade-color');

    bar.style.width = pos(share);

    let from = 0;
    scale.innerHTML = C.TEAM_GRADE_THRESHOLDS.map(t => {
      const to     = Math.min(t.max, end);
      const width  = ((to - from) / end) * 100;
      const active = grade?.grade === t.grade;
      const pct    = v => `${(v * 100).toLocaleString('de')} %`;
      const range  = Number.isFinite(t.max) ? `bis ${pct(t.max)}` : `über ${pct(from)}`;
      const html = `
        <div class="hero-zone${active ? ' active' : ''}${share > from ? ' reached' : ''}"
             style="left:${(from / end) * 100}%;width:${width}%;--zone-color:${C.GRADE_COLORS[t.grade]}"
             title="Note ${t.grade}: ${range} des Budgets">
          <span>${t.grade}</span>
        </div>`;
      from = to;
      return html;
    }).join('') + `
      <div class="hero-mark" style="left:${pos(C.TEAM_GRADE_THRESHOLDS[0].max)}">Ziel</div>
      <div class="hero-mark" style="left:${pos(1)}">Budget</div>`;
  }

  function renderDashboard() {
    const members = team.getMembers();
    const routes  = team.getRoutes();
    const teamCO2 = team.getTeamCO2();
    const budget  = team.getTeamBudget();

    // ── Gesamt ──
    const usage = budget > 0 ? (teamCO2 / budget) * 100 : 0;
    document.getElementById('team-co2-total').textContent = C.formatCO2(teamCO2);
    document.getElementById('team-budget-label').textContent = budget > 0
      ? `${Math.round(usage)} % von ${C.formatCO2(budget)} Budget`
      : 'Kein Budget gesetzt';
    const avoidable = team.getTeamAvoidableCO2();
    document.getElementById('team-avoidable-label').textContent = teamCO2 > 0
      ? `davon vermeidbar: ${C.formatCO2(avoidable)}${avoidable > 0 ? ` (${Math.round((avoidable / teamCO2) * 100)} %)` : ''}`
      : '';

    const teamGrade = team.getTeamGrade();
    _renderHeroMeter(budget > 0 ? teamCO2 / budget : 0, teamGrade);

    const gradeBadge = document.getElementById('team-grade-badge');
    gradeBadge.textContent = teamGrade ? teamGrade.grade : '—';
    gradeBadge.style.color = teamGrade ? teamGrade.color : '';
    gradeBadge.title = teamGrade
      ? `${C.formatPercent(teamGrade.score)} des Budgets verbraucht (ohne Impact)`
      : 'Noch keine Emissionen';

    document.getElementById('team-impact-badge').textContent =
      Math.round(team.getTeamImpact()).toLocaleString('de');
    document.getElementById('team-route-count').textContent = routes.length;
    document.getElementById('team-traveller-count').textContent =
      `${team.getTravellingMemberCount()} / ${members.length}`;

    // ── Routen ──
    const routeContainer = document.getElementById('dashboard-routes');
    if (!routes.length) {
      routeContainer.innerHTML = `<div class="empty-hint">Noch keine Routen.</div>`;
    } else {
      routeContainer.innerHTML = routes.map(r => {
        const s      = team.getRouteStats(r);
        const g      = s.co2Kg > 0 ? team.getRouteGrade(r) : null;
        const points = r.assignedMemberIds.reduce((sum, mid) => sum + C.impactPoints(team.getMemberImpact(r, mid)), 0);
        return `
          <div class="dash-route">
            <div>
              <div class="dash-route-title">${C.escHtml(r.label)}</div>
              <div class="route-tags">${_routeTags(r)}</div>
            </div>
            <div class="stat-row">
              <div class="stat-cell">
                <div class="stat-label">Distanz</div>
                <div class="stat-value">${Math.round(s.distanceKm).toLocaleString('de')} km</div>
              </div>
              <div class="stat-cell">
                <div class="stat-label">CO₂ / Person</div>
                <div class="stat-value">${C.formatCO2(s.co2Kg)}</div>
              </div>
              <div class="stat-cell">
                <div class="stat-label">CO₂ gesamt</div>
                <div class="stat-value">${C.formatCO2(s.co2TotalKg)}</div>
              </div>
              <div class="stat-cell">
                <div class="stat-label">Reisezeit</div>
                <div class="stat-value">${C.formatTime(s.timeHours)}</div>
              </div>
              <div class="stat-cell" title="Gleiche Strecke mit Bahn (bis 1.000 km je Etappe) bzw. Flug (darüber), alle Mitreisenden">
                <div class="stat-label">Bestmöglich</div>
                <div class="stat-value">${C.formatCO2(s.bestCo2TotalKg)}</div>
              </div>
              <div class="stat-cell" title="CO₂ über dem Bestmöglichen — zählt in der Note doppelt">
                <div class="stat-label">Vermeidbar</div>
                <div class="stat-value" ${s.avoidableTotalKg > 0.05 ? 'style="color:var(--danger)"' : ''}>${C.formatCO2(s.avoidableTotalKg)}</div>
              </div>
              <div class="stat-cell" title="(Unvermeidbar + 2 × vermeidbar) ÷ Budget der Mitreisenden × Impact">
                <div class="stat-label">Budgetanteil</div>
                <div class="stat-value" ${g ? `style="color:${g.color}"` : ''}>${g ? `${C.formatPercent(g.score)} · ${g.grade}` : '—'}</div>
              </div>
              <div class="stat-cell" title="Niedrig 5 · Mittel 10 · Hoch 15 je Person">
                <div class="stat-label">Impact</div>
                <div class="stat-value">${points.toLocaleString('de')}</div>
              </div>
            </div>
            ${r.assignedMemberIds.length ? `<div class="dash-trips">${_memberDots(r.assignedMemberIds)}</div>` : ''}
          </div>`;
      }).join('');
    }

    // ── Team ──
    const memberContainer = document.getElementById('dashboard-members');
    if (!members.length) {
      memberContainer.innerHTML = `<div class="empty-hint">Noch keine Mitglieder.</div>`;
      return;
    }

    const totalFTE   = team.getTeamFTE() || 1;
    const maxCO2     = Math.max(...members.map(m => team.getMemberCO2(m.id)), 0.001);

    memberContainer.innerHTML = members.map(m => {
      const co2         = team.getMemberCO2(m.id);
      const hours       = m.workingHours || C.DEFAULT_WORKING_HOURS;
      const fte         = hours / 40;
      const budgetShare = budget > 0 ? (fte / totalFTE) * 100 : 0;
      const budgetAlloc = budget > 0 ? team.getMemberBudgetAllocation(m.id, budget) : 0;
      const usagePct    = budget > 0 ? (budgetAlloc > 0 ? (co2 / budgetAlloc) * 100 : 0) : (co2 / maxCO2) * 100;
      const barPct      = Math.min(usagePct, 100);
      const label       = budget > 0
        ? `${hours}h · ${Math.round(budgetShare)}% des Budgets · ${Math.round(usagePct)}% verbraucht`
        : `${Math.round(barPct)}% CO₂`;
      const overBudget  = budget > 0 && usagePct > 100;
      const g           = team.getMemberGrade(m.id);
      const gradeTag    = g
        ? `<span class="tag tag-grade" style="--grade:${g.color}"
                 title="${_memberGradeTitle(g)}">${g.grade}</span>`
        : '';

      const chips = routes
        .filter(route => route.assignedMemberIds.includes(m.id))
        .map(route => {
          const s      = team.getRouteStats(route);
          const icon   = _modeIcons(s.modes) || _icon('map-pin');
          const impact = C.IMPACT_FACTORS[team.getMemberImpact(route, m.id)];
          return `<span class="dash-trip-chip" title="Impact: ${impact.label}">${icon} ${C.escHtml(route.label)} · ${C.formatCO2(s.co2Kg)} ${_impactIcon(team.getMemberImpact(route, m.id))}</span>`;
        }).join('');

      return `
        <div class="dash-member">
          <div class="dash-member-header">
            <span class="member-dot" style="background:${m.color}"></span>
            <span class="dash-name">${C.escHtml(m.name)}</span>
            <span class="dash-co2">${C.formatCO2(co2)}${budget > 0 ? ` / ${C.formatCO2(budgetAlloc)}` : ''}</span>
            ${gradeTag}
          </div>
          <div class="dash-bar-track ${overBudget ? 'over-budget' : ''}">
            <div class="dash-bar" style="width:${barPct}%"></div>
            ${overBudget ? `<div class="dash-overflow" style="width:${Math.min(usagePct - 100, 100)}%"></div>` : ''}
          </div>
          <div class="dash-bar-label">${label}</div>
          ${chips ? `<div class="dash-trips">${chips}</div>` : '<div class="empty-hint tight">Keiner Route zugewiesen.</div>'}
        </div>`;
    }).join('');
  }

  // ── Search ─────────────────────────────────────────────────────────────────

  async function _handleSearch() {
    const input = document.getElementById('search-input');
    const query = input.value.trim();
    if (!query) return;

    const r = team.getActiveRoute();
    if (!r) return showToast('Bitte zuerst eine Route auswählen oder erstellen.');

    try {
      const res  = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query)}&limit=1`);
      const data = await res.json();
      if (!data.length) return showToast('Ort nicht gefunden.');
      const coords = [parseFloat(data[0].lon), parseFloat(data[0].lat)];
      const name   = data[0].display_name.split(',')[0];
      team.addWaypoint(r.id, coords, name, _currentMode, _currentVehicles);
      cgMap.updateRouteLayers(team.getRoute(r.id));
      cgMap.flyTo(coords, 5);
      input.value = '';
      renderAll();
    } catch (_) {
      showToast('Suchdienst nicht erreichbar.');
    }
  }

  // ── Save / load ────────────────────────────────────────────────────────────

  function _handleSave() {
    const json = JSON.stringify(team.serialize(), null, 2);
    const url  = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    const a    = document.createElement('a');
    a.href     = url;
    a.download = `carbonglobe-${_fileStamp(new Date())}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
    showToast('Planung gespeichert.', 'success');
  }

  /** Local date and time as YYYY-MM-DD_HH-MM, safe for file names and sortable. */
  function _fileStamp(d) {
    const p = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}`;
  }

  async function _handleLoad(file) {
    let data;
    try {
      data = JSON.parse(await file.text());
    } catch (_) {
      return showToast('Datei ist kein gültiges JSON.');
    }

    const hasData = team.getMembers().length > 0 || team.getRoutes().length > 0;
    if (hasData && !confirm('Die aktuelle Planung wird durch die Datei ersetzt. Fortfahren?')) return;

    try {
      _replaceState(data);
    } catch (err) {
      return showToast(err.message);
    }
    showToast(`„${file.name}“ geladen.`, 'success');
  }

  function _handleNew() {
    if (!confirm('Aktuelle Planung verwerfen und neu beginnen?')) return;
    _replaceState({ format: 'carbonglobe', version: 1, members: [], routes: [] });
    showToast('Neue Planung begonnen.', 'success');
  }

  /** Swaps in a serialized state and redraws map and UI. Throws if `data` is invalid. */
  function _replaceState(data) {
    const oldRouteIds = team.getRoutes().map(r => r.id);
    team.deserialize(data);

    cgMap.closePopup();
    oldRouteIds.forEach(id => cgMap.removeRouteLayers(id));
    cgMap.refreshAllLayers();
    _expandedRouteId = null;
    document.getElementById('budget-input').value = '';
    renderAll();
  }

  // ── Toast ──────────────────────────────────────────────────────────────────

  function showToast(msg, type) {
    const t = document.getElementById('toast');
    t.textContent = msg;
    t.className   = `toast show ${type ?? 'error'}`;
    clearTimeout(_toastTimeout);
    _toastTimeout = setTimeout(() => { t.className = 'toast'; }, 3200);
  }

  return {
    initUI, renderAll, showToast, setCurrentMode, getCurrentMode,
    onMapRightClick, onWaypointClick, onWaypointDragEnd,
  };
})();