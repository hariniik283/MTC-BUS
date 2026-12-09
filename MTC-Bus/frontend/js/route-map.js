(function () {
  const mapElement = document.querySelector("#route-map");
  const panel = document.querySelector("[data-route-map-panel]");
  const statusElement = document.querySelector("[data-route-map-status]");
  const busCountElement = document.querySelector("[data-route-map-bus-count]");
  const routeElements = {
    route: document.querySelector("[data-route-map-route]"),
    type: document.querySelector("[data-route-map-type]"),
    direction: document.querySelector("[data-route-map-direction]"),
    updated: document.querySelector("[data-route-map-updated]"),
    busesTabCount: document.querySelector("[data-route-map-buses-tab-count]"),
    stopsTabCount: document.querySelector("[data-route-map-stops-tab-count]"),
    timetableTabCount: document.querySelector("[data-route-map-timetable-tab-count]"),
    busList: document.querySelector("[data-route-map-bus-list]"),
    stopList: document.querySelector("[data-route-map-stop-list]"),
    timetableList: document.querySelector("[data-route-map-timetable-list]")
  };
  const expandButton = document.querySelector("[data-route-map-expand]");
  const favoriteButton = document.querySelector("[data-route-map-favorite]");
  const tabList = document.querySelector(".route-map-tabs");
  const sheet = document.querySelector(".route-map-sheet");
  const sheetHandle = document.querySelector("[data-route-map-sheet-handle]");
  const busColors = {
    ordinary: "#38BDF8",
    ac: "#B91C1C",
    deluxe: "#8B5CF6",
    express: "#FACC15",
    unknown: "#EEEEEE"
  };
  const categoryLabels = {
    ordinary: "ORDINARY",
    ac: "A/C",
    deluxe: "DELUXE",
    express: "EXPRESS",
    unknown: "TYPE UNKNOWN"
  };
  let map = null;
  let routeLayer = null;
  let stopLayer = null;
  let busMarkers = new Map();
  let timer = null;
  let currentRoute = null;
  let activeTab = "stops";
  let lastPanelRender = "";
  let sheetState = "half";
  let sheetDrag = null;
  let suppressHandleClick = false;
  const favoriteStorageKey = "mtc-favorite-route-ids";
  const favoriteRoutes = new Set(
    (window.localStorage.getItem(favoriteStorageKey) || "")
      .split(",")
      .filter(Boolean)
      .map(Number)
      .filter(Number.isInteger)
  );

  function setStatus(message) {
    statusElement.textContent = message;
  }

  function currentChennaiMinutes() {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Kolkata",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23"
    }).formatToParts(new Date());
    const value = function (type) {
      return Number(parts.find(function (part) { return part.type === type; }).value);
    };
    return value("hour") * 60 + value("minute") + value("second") / 60;
  }

  function formatChennaiTime(minutes) {
    const minuteOfDay = ((Math.floor(minutes) % 1440) + 1440) % 1440;
    return String(Math.floor(minuteOfDay / 60)).padStart(2, "0") + ":" +
      String(minuteOfDay % 60).padStart(2, "0");
  }

  function bearingBetween(start, end) {
    const toRadians = Math.PI / 180;
    const latitude1 = start.lat * toRadians;
    const latitude2 = end.lat * toRadians;
    const longitudeDifference = (end.lon - start.lon) * toRadians;
    const y = Math.sin(longitudeDifference) * Math.cos(latitude2);
    const x = Math.cos(latitude1) * Math.sin(latitude2) -
      Math.sin(latitude1) * Math.cos(latitude2) * Math.cos(longitudeDifference);
    return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
  }

  function createMap() {
    if (map) return;
    if (!window.L) throw new Error("The map library did not load. Check your internet connection and reload.");

    map = window.L.map(mapElement, { scrollWheelZoom: false }).setView([13.08, 80.27], 11);
    window.L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap contributors",
      className: "route-map-tiles",
      maxZoom: 19
    }).addTo(map);
    routeLayer = window.L.layerGroup().addTo(map);
    stopLayer = window.L.layerGroup().addTo(map);
  }

  function interpolatePosition(stops, elapsed) {
    if (elapsed <= stops[0].offsetMin) {
      return {
        position: [stops[0].lat, stops[0].lon],
        bearing: bearingBetween(stops[0], stops[1])
      };
    }
    for (let index = 0; index < stops.length - 1; index++) {
      const start = stops[index];
      const end = stops[index + 1];
      if (elapsed > end.offsetMin) continue;
      const span = end.offsetMin - start.offsetMin;
      const progress = span > 0 ? (elapsed - start.offsetMin) / span : 1;
      return {
        position: [
          start.lat + (end.lat - start.lat) * progress,
          start.lon + (end.lon - start.lon) * progress
        ],
        bearing: bearingBetween(start, end)
      };
    }
    const last = stops[stops.length - 1];
    return {
      position: [last.lat, last.lon],
      bearing: bearingBetween(stops[stops.length - 2], last)
    };
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, function (character) {
      return {
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
      }[character];
    });
  }

  function busSvgMarkup(color) {
    return '<svg viewBox="0 0 24 42" aria-hidden="true">' +
      '<rect x="0.5" y="8" width="4" height="7" rx="1.5" fill="#222831"/>' +
      '<rect x="19.5" y="8" width="4" height="7" rx="1.5" fill="#222831"/>' +
      '<rect x="0.5" y="27" width="4" height="7" rx="1.5" fill="#222831"/>' +
      '<rect x="19.5" y="27" width="4" height="7" rx="1.5" fill="#222831"/>' +
      '<path d="M7 1h10c3 0 5 2.5 5 6v28c0 4-2 6-5 6H7c-3 0-5-2-5-6V7c0-3.5 2-6 5-6Z" fill="' + color +
      '" stroke="#14283F" stroke-width="1.6"/>' +
      '<path d="M6 4h12l1.5 5H4.5L6 4Z" fill="#EAF4F5" stroke="#14283F" stroke-width="1"/>' +
      '<path d="M5 12h14v4H5zm0 6h14v5H5zm0 7h14v5H5z" fill="#EAF4F5" stroke="#14283F" stroke-width="0.9"/>' +
      '<path d="M7 33h10v4H7z" fill="#393E46" stroke="#14283F" stroke-width="0.8"/>' +
      '<path d="M6 2 5 5m13-3 1 3M7 39h3m4 0h3" stroke="#EAF4F5" stroke-linecap="round" stroke-width="1.2"/>' +
      '<circle cx="6.5" cy="3" r="0.8" fill="#F59E0B"/><circle cx="17.5" cy="3" r="0.8" fill="#F59E0B"/>' +
      "</svg>";
  }

  function makeBusIcon(category, bearing) {
    const color = busColors[category] || busColors.unknown;
    return window.L.divIcon({
      className: "route-map-bus-icon",
      iconSize: [22, 38],
      iconAnchor: [11, 19],
      html: '<span class="route-map-bus-marker" style="--bus-marker-color:' + color +
        ';--bus-bearing:' + bearing.toFixed(1) + 'deg" title="Scheduled bus position estimate">' +
        busSvgMarkup(color) + "</span>"
    });
  }

  function getNextStopIndex(route, bus) {
    let lastReached = 0;
    for (let index = 1; index < route.stops.length; index++) {
      if (route.stops[index].offsetMin > bus.elapsed) break;
      lastReached = index;
    }
    return Math.min(lastReached + 1, route.stops.length - 1);
  }

  function getUpcomingDepartures(route, now) {
    return route.tripStarts.map(function (start) {
      const dailyStart = ((start % 1440) + 1440) % 1440;
      const minute = dailyStart < now ? dailyStart + 1440 : dailyStart;
      return { minute: minute, start: dailyStart };
    }).filter(function (trip) {
      return trip.minute < now + 1440;
    }).sort(function (first, second) {
      return first.minute - second.minute;
    });
  }

  function renderBusList(route, buses, now) {
    if (!buses.length) {
      const upcoming = getUpcomingDepartures(route, now)[0];
      routeElements.busList.innerHTML = '<div class="route-map-empty"><strong>No buses currently in service</strong>' +
        (upcoming
          ? "Next scheduled departure: " + formatChennaiTime(upcoming.minute) + "."
          : "No departure is listed in the next 24 hours.") +
        "</div>";
      return;
    }

    routeElements.busList.innerHTML = buses.map(function (bus) {
      const nextIndex = getNextStopIndex(route, bus);
      const nextStop = route.stops[nextIndex];
      const arrivalMinutes = Math.max(0, Math.ceil(nextStop.offsetMin - bus.elapsed));
      const color = busColors[route.category] || busColors.unknown;
      return '<article class="route-map-bus-card">' +
        '<span class="route-map-bus-card-icon" style="--bus-marker-color:' + color + '">' +
        busSvgMarkup(color) + "</span>" +
        '<span class="route-map-bus-card-copy">' +
        "<span>Scheduled departure · " + escapeHtml(bus.departure) + "</span>" +
        "<strong>" + escapeHtml(route.route) + " · " + escapeHtml(nextStop.name) + "</strong>" +
        '<span class="route-map-bus-card-eta">Next stop in ' + arrivalMinutes + " min · " +
        formatChennaiTime(bus.startMinute + nextStop.offsetMin) + "</span></span>" +
        '<span class="route-map-stop-chevron" aria-hidden="true">›</span></article>';
    }).join("");
  }

  function renderStopList(route, buses, now) {
    const upcoming = getUpcomingDepartures(route, now)[0];
    const referenceBus = buses[0] || null;
    const expectedBuses = new Map();
    buses.forEach(function (bus) {
      const nextIndex = getNextStopIndex(route, bus);
      if (!expectedBuses.has(nextIndex)) expectedBuses.set(nextIndex, []);
      expectedBuses.get(nextIndex).push(bus);
    });

    const previousScroll = routeElements.stopList.scrollTop;
    routeElements.stopList.innerHTML = route.stops.map(function (stop, index) {
      const destination = index === route.stops.length - 1;
      const nextIndex = referenceBus ? getNextStopIndex(route, referenceBus) : -1;
      const passed = referenceBus && index < nextIndex;
      const isNext = index === nextIndex;
      const classes = ["route-map-stop-row"];
      if (passed) classes.push("is-passed");
      if (isNext) classes.push("is-next");
      if (destination) classes.push("is-terminal");

      const serviceTime = referenceBus
        ? formatChennaiTime(referenceBus.startMinute + stop.offsetMin)
        : (upcoming ? formatChennaiTime(upcoming.minute + stop.offsetMin) : "—");
      const stopTime = referenceBus && index < nextIndex
        ? "Passed · " + serviceTime
        : (upcoming || referenceBus ? "Scheduled · " + serviceTime : "No scheduled time");
      const arrivals = expectedBuses.get(index) || [];
      let arrivalNote = "";
      if (arrivals.length) {
        const firstBus = arrivals[0];
        const eta = Math.max(0, Math.ceil(stop.offsetMin - firstBus.elapsed));
        arrivalNote = '<span class="route-map-stop-arrivals">' +
          busSvgMarkup(busColors[route.category] || busColors.unknown) +
          arrivals.length + (arrivals.length === 1 ? " scheduled bus · " : " scheduled buses · ") +
          eta + " min</span>";
      }

      return '<div class="' + classes.join(" ") + '">' +
        '<span class="route-map-stop-marker" aria-hidden="true"></span>' +
        '<span class="route-map-stop-copy"><strong>' + escapeHtml(stop.name) + "</strong>" +
        '<span class="route-map-stop-time">' + escapeHtml(stopTime) + "</span>" +
        arrivalNote + "</span>" +
        '<span class="route-map-stop-chevron" aria-hidden="true">›</span></div>';
    }).join("");
    routeElements.stopList.scrollTop = previousScroll;
  }

  function renderTimetable(route, now) {
    const departures = getUpcomingDepartures(route, now);
    routeElements.timetableTabCount.textContent = String(departures.length);
    if (!departures.length) {
      routeElements.timetableList.innerHTML =
        '<div class="route-map-empty"><strong>No upcoming departures</strong>Check the published MTC timetable.</div>';
      return;
    }

    const duration = route.stops[route.stops.length - 1].offsetMin;
    routeElements.timetableList.innerHTML = departures.map(function (trip) {
      const day = trip.minute >= 1440 ? "Tomorrow" : "Today";
      return '<article class="route-map-timetable-row">' +
        '<span class="route-map-timetable-copy"><strong>' + formatChennaiTime(trip.minute) +
        '</strong><span>' + day + " · Scheduled departure</span></span>" +
        "<span>" + formatChennaiTime(trip.minute + duration) + " arrival · " +
        Math.ceil(duration) + " min</span></article>";
    }).join("");
  }

  function renderRoutePanels(route, buses, now) {
    const sheet = document.querySelector(".route-map-sheet");
    const sheetScroll = sheet.scrollTop;
    routeElements.busesTabCount.textContent = String(buses.length);
    routeElements.stopsTabCount.textContent = String(route.stops.length);
    renderBusList(route, buses, now);
    renderStopList(route, buses, now);
    renderTimetable(route, now);
    sheet.scrollTop = sheetScroll;
  }

  function updateBuses() {
    if (!currentRoute || !map) return;
    const route = currentRoute;
    const stops = route.stops;
    const duration = stops[stops.length - 1].offsetMin;
    const now = currentChennaiMinutes();
    const active = new Map();

    route.tripStarts.forEach(function (scheduledStart, tripIndex) {
      const start = ((scheduledStart % 1440) + 1440) % 1440;
      [-1440, 0].forEach(function (dayShift) {
        const absoluteStart = start + dayShift;
        const elapsed = now - absoluteStart;
        if (elapsed < stops[0].offsetMin || elapsed >= duration) return;
        const key = tripIndex + ":" + dayShift;
        const interpolated = interpolatePosition(stops, elapsed);
        active.set(key, {
          key: key,
          position: interpolated.position,
          bearing: interpolated.bearing,
          elapsed: elapsed,
          startMinute: absoluteStart,
          departure: String(Math.floor(start / 60)).padStart(2, "0") + ":" +
            String(Math.floor(start % 60)).padStart(2, "0")
        });
      });
    });

    const activeBuses = Array.from(active.values());
    busMarkers.forEach(function (marker, key) {
      if (!active.has(key)) {
        map.removeLayer(marker);
        busMarkers.delete(key);
      }
    });
    active.forEach(function (bus, key) {
      const marker = busMarkers.get(key);
      if (marker) {
        marker.setLatLng(bus.position);
        marker.setIcon(makeBusIcon(route.category, bus.bearing));
      } else {
        const busMarker = window.L.marker(bus.position, {
          icon: makeBusIcon(route.category, bus.bearing),
          title: route.route + " · Dep. " + bus.departure + " · scheduled estimate"
        }).addTo(map);
        busMarker.bindTooltip(route.route + " · Dep. " + bus.departure + " · scheduled estimate");
        busMarkers.set(key, busMarker);
      }
    });

    const count = active.size;
    busCountElement.textContent = count + " scheduled";
    statusElement.textContent = count
      ? count + (count === 1 ? " scheduled bus in service" : " scheduled buses in service") +
        " · GPS unavailable"
      : "No scheduled buses in service right now · See upcoming departures below";
    routeElements.updated.textContent = "Timetable estimate · " + formatChennaiTime(now) + " IST";

    const renderSignature = Array.from(active.keys()).join(",") + "|" + Math.floor(now);
    if (renderSignature !== lastPanelRender) {
      renderRoutePanels(route, activeBuses, now);
      lastPanelRender = renderSignature;
    }
  }

  function selectTab(name, shouldFocus) {
    activeTab = name;
    document.querySelectorAll("[data-route-map-tab]").forEach(function (tab) {
      const selected = tab.dataset.routeMapTab === name;
      tab.classList.toggle("is-active", selected);
      tab.setAttribute("aria-selected", String(selected));
      tab.tabIndex = selected ? 0 : -1;
      if (selected && shouldFocus) tab.focus();
    });
    document.querySelectorAll("[data-route-map-tab-panel]").forEach(function (tabPanel) {
      tabPanel.hidden = tabPanel.dataset.routeMapTabPanel !== name;
    });
  }

  function updateFavoriteButton() {
    if (!favoriteButton || !currentRoute) return;
    const selected = favoriteRoutes.has(currentRoute.routeId);
    favoriteButton.setAttribute("aria-pressed", String(selected));
    favoriteButton.setAttribute(
      "aria-label",
      selected ? "Remove route from favorites" : "Add route to favorites"
    );
  }

  function toggleFavorite() {
    if (!currentRoute || !favoriteButton) return;
    const routeId = currentRoute.routeId;
    if (favoriteRoutes.has(routeId)) {
      favoriteRoutes.delete(routeId);
      setStatus("Route removed from favorites");
    } else {
      favoriteRoutes.add(routeId);
      setStatus("Route added to favorites");
    }
    window.localStorage.setItem(favoriteStorageKey, Array.from(favoriteRoutes).join(","));
    updateFavoriteButton();
  }

  function setMapExpanded(expanded) {
    panel.classList.toggle("is-expanded", expanded);
    document.body.classList.toggle("route-map-fullscreen", expanded);
    if (expandButton) {
      expandButton.setAttribute("aria-expanded", String(expanded));
      expandButton.setAttribute(
        "aria-label",
        expanded ? "Restore map to journey details" : "Expand map to full screen"
      );
    }
    if (map) {
      window.setTimeout(function () { map.invalidateSize({ pan: false }); }, 50);
    }
  }

  function toggleMapExpanded() {
    setMapExpanded(!panel.classList.contains("is-expanded"));
  }

  function handleFullscreenKeydown(event) {
    if (event.key === "Escape" && panel.classList.contains("is-expanded")) {
      setMapExpanded(false);
    }
  }

  function handleTabKeydown(event) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    const tabs = Array.from(tabList.querySelectorAll("[data-route-map-tab]"));
    const currentIndex = tabs.findIndex(function (tab) { return tab.dataset.routeMapTab === activeTab; });
    const offset = event.key === "ArrowRight" ? 1 : -1;
    const nextIndex = (currentIndex + offset + tabs.length) % tabs.length;
    selectTab(tabs[nextIndex].dataset.routeMapTab, true);
    event.preventDefault();
  }

  function getSheetSnapHeight(state) {
    const height = window.innerHeight;
    const contentHeight = sheet.scrollHeight;
    const isMobile = window.innerWidth <= 620;
    if (state === "collapsed") return Math.min(height * 0.38, 280);
    if (state === "expanded") {
      return Math.min(contentHeight, height * 0.9, Math.max(0, height - 112));
    }
    const limit = Math.min(height * (isMobile ? 0.72 : 0.65), isMobile ? 650 : 620);
    return Math.min(contentHeight, limit);
  }

  function setSheetState(state) {
    sheetState = state;
    sheet.dataset.sheetState = state;
    sheet.style.removeProperty("height");
    sheet.style.removeProperty("max-height");
    sheet.classList.remove("is-dragging");
    sheetHandle.setAttribute("aria-expanded", String(state === "expanded"));
    sheetHandle.setAttribute(
      "aria-label",
      state === "expanded" ? "Collapse route details" : "Expand route details"
    );
    window.requestAnimationFrame(function () {
      if (map) map.invalidateSize();
    });
  }

  function handleSheetPointerDown(event) {
    if (event.button !== 0 || !currentRoute) return;
    sheetDrag = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startHeight: sheet.getBoundingClientRect().height,
      startState: sheetState,
      moved: false
    };
    sheetHandle.setPointerCapture(event.pointerId);
  }

  function handleSheetPointerMove(event) {
    if (!sheetDrag || event.pointerId !== sheetDrag.pointerId) return;
    const delta = sheetDrag.startY - event.clientY;
    if (Math.abs(delta) > 4) {
      sheetDrag.moved = true;
      sheet.classList.add("is-dragging");
    }
    const minHeight = getSheetSnapHeight("collapsed");
    const maxHeight = getSheetSnapHeight("expanded");
    const nextHeight = Math.max(minHeight, Math.min(maxHeight, sheetDrag.startHeight + delta));
    sheet.style.height = nextHeight + "px";
    sheet.style.maxHeight = nextHeight + "px";
  }

  function handleSheetPointerUp(event) {
    if (!sheetDrag || event.pointerId !== sheetDrag.pointerId) return;
    const movement = sheetDrag.startY - event.clientY;
    const startIndex = ["collapsed", "half", "expanded"].indexOf(sheetDrag.startState);
    const currentHeight = sheet.getBoundingClientRect().height;
    const states = ["collapsed", "half", "expanded"];
    let targetState = states.reduce(function (closest, state) {
      return Math.abs(getSheetSnapHeight(state) - currentHeight) <
        Math.abs(getSheetSnapHeight(closest) - currentHeight) ? state : closest;
    }, states[0]);
    let targetIndex = states.indexOf(targetState);
    if (movement > 60) targetIndex = Math.max(targetIndex, Math.min(2, startIndex + (movement > 190 ? 2 : 1)));
    if (movement < -60) targetIndex = Math.min(targetIndex, Math.max(0, startIndex - (movement < -190 ? 2 : 1)));
    targetState = states[targetIndex];

    const wasDragged = sheetDrag.moved;
    sheetDrag = null;
    setSheetState(targetState);
    if (wasDragged) {
      suppressHandleClick = true;
      window.setTimeout(function () { suppressHandleClick = false; }, 100);
    }
  }

  function handleSheetHandleClick() {
    if (suppressHandleClick) return;
    setSheetState(sheetState === "expanded" ? "half" : "expanded");
  }

  function handleSheetKeydown(event) {
    const states = ["collapsed", "half", "expanded"];
    const currentIndex = states.indexOf(sheetState);
    if (event.key === "ArrowUp" && currentIndex < states.length - 1) {
      setSheetState(states[currentIndex + 1]);
    } else if (event.key === "ArrowDown" && currentIndex > 0) {
      setSheetState(states[currentIndex - 1]);
    } else if (event.key === "Home") {
      setSheetState("collapsed");
    } else if (event.key === "End") {
      setSheetState("expanded");
    } else {
      return;
    }
    event.preventDefault();
  }

  function show(route) {
    panel.hidden = false;
    setSheetState(sheetState);
    currentRoute = route;
    try {
      routeElements.route.textContent = route.route;
      routeElements.direction.textContent = route.direction;
      routeElements.type.textContent = categoryLabels[route.category] || categoryLabels.unknown;
      routeElements.type.dataset.category = route.category || "unknown";
      routeElements.type.style.setProperty(
        "--route-type-color",
        busColors[route.category] || busColors.unknown
      );
      selectTab(activeTab, false);
      updateFavoriteButton();
      createMap();
      routeLayer.clearLayers();
      stopLayer.clearLayers();
      busMarkers.forEach(function (marker) { map.removeLayer(marker); });
      busMarkers.clear();

      const positions = route.stops.map(function (stop) {
        return [stop.lat, stop.lon];
      });
      window.L.polyline(positions, {
        color: "#F59E0B",
        weight: 4,
        opacity: 0.94,
        lineCap: "round",
        lineJoin: "round"
      }).addTo(routeLayer);
      route.stops.forEach(function (stop, index) {
        window.L.circleMarker([stop.lat, stop.lon], {
          radius: index === 0 || index === route.stops.length - 1 ? 5 : 4,
          color: "#F59E0B",
          weight: 2,
          fillColor: "#222831",
          fillOpacity: 1
        }).bindTooltip(stop.name).addTo(stopLayer);
      });
      map.fitBounds(window.L.latLngBounds(positions), {
        paddingTopLeft: panel.classList.contains("is-expanded") ? [32, 150] : [24, 24],
        paddingBottomRight: panel.classList.contains("is-expanded")
          ? [32, Math.max(240, window.innerHeight * 0.38)]
          : [24, 24],
        maxZoom: 14
      });
      window.setTimeout(function () { map.invalidateSize(); }, 50);
      if (timer) window.clearInterval(timer);
      lastPanelRender = "";
      updateBuses();
      timer = window.setInterval(updateBuses, 1500);
    } catch (error) {
      setStatus(error.message);
      busCountElement.textContent = "—";
    }
  }

  function hide() {
    setMapExpanded(false);
    panel.hidden = true;
    currentRoute = null;
    if (timer) {
      window.clearInterval(timer);
      timer = null;
    }
  }

  function loading() {
    panel.hidden = false;
    busCountElement.textContent = "…";
    setStatus("Loading route and timetable…");
  }

  function error(message) {
    panel.hidden = false;
    busCountElement.textContent = "—";
    setStatus("Route map unavailable: " + message);
  }

  if (sheetHandle) {
    sheetHandle.addEventListener("pointerdown", handleSheetPointerDown);
    sheetHandle.addEventListener("pointermove", handleSheetPointerMove);
    sheetHandle.addEventListener("pointerup", handleSheetPointerUp);
    sheetHandle.addEventListener("pointercancel", handleSheetPointerUp);
    sheetHandle.addEventListener("click", handleSheetHandleClick);
    sheetHandle.addEventListener("keydown", handleSheetKeydown);
  }
  if (favoriteButton) favoriteButton.addEventListener("click", toggleFavorite);
  if (expandButton) expandButton.addEventListener("click", toggleMapExpanded);
  document.addEventListener("keydown", handleFullscreenKeydown);
  if (tabList) {
    tabList.addEventListener("click", function (event) {
      const tab = event.target.closest("[data-route-map-tab]");
      if (tab) selectTab(tab.dataset.routeMapTab, false);
    });
    tabList.addEventListener("keydown", handleTabKeydown);
  }

  window.MTCRouteMap = { show: show, hide: hide, loading: loading, error: error };
})();
