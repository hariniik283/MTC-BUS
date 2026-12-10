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
  let mapReady = false;
  let roadLegs = null;
  let roadPathWarning = "";
  let routeRequestId = 0;
  let stopPopup = null;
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
    if (!window.maplibregl) throw new Error("The 3D map library did not load. Check your internet connection and reload.");

    map = new window.maplibregl.Map({
      container: mapElement,
      style: "https://tiles.openfreemap.org/styles/liberty",
      center: [80.27, 13.08],
      zoom: 11,
      pitch: 55,
      bearing: -12,
      maxPitch: 60,
      attributionControl: false,
      antialias: true
    });
    map.addControl(new window.maplibregl.NavigationControl({ visualizePitch: true }), "top-left");
    map.addControl(new window.maplibregl.AttributionControl({
      compact: true,
      customAttribution: "&copy; OpenStreetMap contributors &middot; OpenFreeMap"
    }), "bottom-right");
    map.on("load", function () {
      mapReady = true;
      if (map.getLayer("building-3d")) {
        map.setLayerZoomRange("building-3d", 13, 24);
        map.setPaintProperty("building-3d", "fill-extrusion-color", "#393E46");
        map.setPaintProperty("building-3d", "fill-extrusion-opacity", 0.45);
      }
      map.addSource("route-map-path", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] }
      });
      map.addLayer({
        id: "route-map-path-casing",
        type: "line",
        source: "route-map-path",
        paint: {
          "line-color": "#14283F",
          "line-width": ["interpolate", ["linear"], ["zoom"], 10, 7, 17, 15],
          "line-opacity": 0.92,
          "line-blur": 0.5
        }
      });
      map.addLayer({
        id: "route-map-path-line",
        type: "line",
        source: "route-map-path",
        layout: {
          "line-cap": "round",
          "line-join": "round"
        },
        paint: {
          "line-color": "#F59E0B",
          "line-width": ["interpolate", ["linear"], ["zoom"], 10, 3.5, 17, 7],
          "line-opacity": 1
        }
      });
      map.addSource("route-map-stops", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] }
      });
      map.addLayer({
        id: "route-map-stop-circles",
        type: "circle",
        source: "route-map-stops",
        paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 10, 2.7, 17, 5.2],
          "circle-color": "#36AFC1",
          "circle-stroke-color": "#14283F",
          "circle-stroke-width": 1.5
        }
      });
      map.addLayer({
        id: "route-map-stop-labels",
        type: "symbol",
        source: "route-map-stops",
        minzoom: 12,
        layout: {
          "text-field": ["get", "name"],
          "text-font": ["Noto Sans Regular"],
          "text-size": ["interpolate", ["linear"], ["zoom"], 12, 9, 17, 12],
          "text-offset": [0, 1.15],
          "text-anchor": "top",
          "text-padding": 3,
          "text-optional": true
        },
        paint: {
          "text-color": "#14283F",
          "text-halo-color": "#EAF4F5",
          "text-halo-width": 1.4
        }
      });
      map.on("click", "route-map-stop-circles", function (event) {
        const feature = event.features && event.features[0];
        if (feature) showStopPopup(feature.properties, feature.geometry.coordinates);
      });
      map.on("mouseenter", "route-map-stop-circles", function () {
        map.getCanvas().style.cursor = "pointer";
      });
      map.on("mouseleave", "route-map-stop-circles", function () {
        map.getCanvas().style.cursor = "";
      });
      if (currentRoute) drawRoute(currentRoute, true);
    });
  }

  function distanceBetween(first, second) {
    const radians = Math.PI / 180;
    const latitudeDelta = (second[1] - first[1]) * radians;
    const longitudeDelta = (second[0] - first[0]) * radians;
    const value = Math.sin(latitudeDelta / 2) ** 2 +
      Math.cos(first[1] * radians) * Math.cos(second[1] * radians) *
      Math.sin(longitudeDelta / 2) ** 2;
    return 6371000 * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value));
  }

  function prepareRoadLeg(coordinates) {
    const lengths = [0];
    for (let index = 1; index < coordinates.length; index++) {
      lengths.push(lengths[index - 1] + distanceBetween(coordinates[index - 1], coordinates[index]));
    }
    return { coordinates: coordinates, lengths: lengths, total: lengths[lengths.length - 1] };
  }

  function interpolatePosition(stops, elapsed, paths) {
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
      const progress = span > 0 ? Math.max(0, Math.min(1, (elapsed - start.offsetMin) / span)) : 1;
      const path = paths && paths[index];
      if (!path || path.coordinates.length < 2 || !path.total) {
        return {
          position: [
            start.lat + (end.lat - start.lat) * progress,
            start.lon + (end.lon - start.lon) * progress
          ],
          bearing: bearingBetween(start, end)
        };
      }
      const distance = path.total * progress;
      let segment = 1;
      while (segment < path.lengths.length - 1 && path.lengths[segment] < distance) segment++;
      const segmentLength = path.lengths[segment] - path.lengths[segment - 1];
      const segmentProgress = segmentLength
        ? (distance - path.lengths[segment - 1]) / segmentLength
        : 1;
      const first = path.coordinates[segment - 1];
      const second = path.coordinates[segment];
      return {
        position: [
          first[1] + (second[1] - first[1]) * segmentProgress,
          first[0] + (second[0] - first[0]) * segmentProgress
        ],
        bearing: bearingBetween(
          { lat: first[1], lon: first[0] },
          { lat: second[1], lon: second[0] }
        )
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

  function makeBusMarker(category, bearing, position, description) {
    const color = busColors[category] || busColors.unknown;
    const element = document.createElement("span");
    element.className = "route-map-bus-anchor";
    element.setAttribute("role", "img");
    element.setAttribute("aria-label", description);
    element.title = description;
    const body = document.createElement("span");
    body.className = "route-map-bus-marker";
    body.style.setProperty("--bus-marker-color", color);
    body.innerHTML = busSvgMarkup(color);
    element.appendChild(body);
    return new window.maplibregl.Marker({
      element: element,
      anchor: "center",
      rotationAlignment: "map",
      pitchAlignment: "viewport"
    }).setLngLat([position[1], position[0]]).setRotation(bearing).addTo(map);
  }

  async function fetchRoadLegs(route) {
    const coordinates = route.stops.map(function (stop) {
      return stop.lon + "," + stop.lat;
    }).join(";");
    const response = await fetch(
      "https://router.project-osrm.org/route/v1/driving/" + coordinates +
      "?overview=false&steps=true&geometries=geojson"
    );
    if (!response.ok) throw new Error("Road routing service returned HTTP " + response.status);
    const result = await response.json();
    if (result.code !== "Ok" || !result.routes || !result.routes.length) {
      throw new Error(result.message || "No road route was returned");
    }
    const legs = result.routes[0].legs;
    if (!legs || legs.length !== route.stops.length - 1) {
      throw new Error("Road routing did not return a path for every stop segment");
    }
    return legs.map(function (leg) {
      const coordinates = [];
      (leg.steps || []).forEach(function (step) {
        const points = step.geometry && step.geometry.coordinates || [];
        points.forEach(function (point) {
          const previous = coordinates[coordinates.length - 1];
          if (!previous || previous[0] !== point[0] || previous[1] !== point[1]) {
            coordinates.push(point);
          }
        });
      });
      if (coordinates.length < 2) throw new Error("A stop segment has no road geometry");
      return prepareRoadLeg(coordinates);
    });
  }

  function showStopPopup(properties, coordinates) {
    if (!map || !mapReady) return;
    if (stopPopup) stopPopup.remove();
    const content = document.createElement("div");
    content.className = "route-map-stop-popup";
    content.textContent = (Number(properties.index) + 1) + ". " + properties.name;
    stopPopup = new window.maplibregl.Popup({
      closeButton: false,
      closeOnClick: true,
      offset: 12
    }).setLngLat(coordinates).setDOMContent(content).addTo(map);
  }

  function drawRoute(route, fitBounds) {
    if (!mapReady || !route || !route.stops.length) return;
    const coordinates = [];
    route.stops.forEach(function (stop, index) {
      const leg = roadLegs && roadLegs[index];
      const points = leg ? leg.coordinates : [[stop.lon, stop.lat]];
      points.forEach(function (point) {
        const previous = coordinates[coordinates.length - 1];
        if (!previous || previous[0] !== point[0] || previous[1] !== point[1]) {
          coordinates.push(point);
        }
      });
    });
    const lineSource = map.getSource("route-map-path");
    const stopSource = map.getSource("route-map-stops");
    lineSource.setData({
      type: "Feature",
      properties: {},
      geometry: { type: "LineString", coordinates: coordinates }
    });
    stopSource.setData({
      type: "FeatureCollection",
      features: route.stops.map(function (stop, index) {
        return {
          type: "Feature",
          properties: { name: stop.name, index: index },
          geometry: { type: "Point", coordinates: [stop.lon, stop.lat] }
        };
      })
    });
    if (fitBounds) {
      const bounds = new window.maplibregl.LngLatBounds();
      coordinates.forEach(function (point) { bounds.extend(point); });
      map.fitBounds(bounds, {
        padding: {
          top: 96,
          right: 40,
          bottom: panel.classList.contains("is-expanded")
            ? Math.min(window.innerHeight * 0.7, Math.max(190, sheet.getBoundingClientRect().height + 24))
            : 28,
          left: 40
        },
        maxZoom: 15,
        pitch: 55,
        bearing: -12,
        duration: 900
      });
    }
    updateBuses();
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

      return '<div class="' + classes.join(" ") + '" data-stop-index="' + index + '">' +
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
    if (!currentRoute || !map || !mapReady) return;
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
        const interpolated = interpolatePosition(stops, elapsed, roadLegs);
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
        marker.remove();
        busMarkers.delete(key);
      }
    });
    active.forEach(function (bus, key) {
      const marker = busMarkers.get(key);
      if (marker) {
        marker.setLngLat([bus.position[1], bus.position[0]]);
        marker.setRotation(bus.bearing);
      } else {
        busMarkers.set(key, makeBusMarker(
          route.category,
          bus.bearing,
          bus.position,
          route.route + " · Dep. " + bus.departure + " · scheduled estimate"
        ));
      }
    });

    const count = active.size;
    busCountElement.textContent = count + " scheduled";
    const busStatus = count
      ? count + (count === 1 ? " scheduled bus in service" : " scheduled buses in service") +
        " · GPS unavailable"
      : "No scheduled buses in service right now · See upcoming departures below";
    statusElement.textContent = roadPathWarning
      ? busStatus + " · " + roadPathWarning
      : busStatus;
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
      window.setTimeout(function () {
        map.resize();
        if (mapReady && currentRoute) drawRoute(currentRoute, true);
      }, 50);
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
      if (map) map.resize();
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
      routeRequestId += 1;
      roadLegs = null;
      roadPathWarning = "Loading road-level route…";
      if (stopPopup) {
        stopPopup.remove();
        stopPopup = null;
      }
      busMarkers.forEach(function (marker) { marker.remove(); });
      busMarkers.clear();
      createMap();
      if (mapReady) drawRoute(route, true);
      window.requestAnimationFrame(function () {
        window.requestAnimationFrame(function () {
          if (currentRoute === route && mapReady) {
            map.resize();
            drawRoute(route, true);
          }
        });
      });
      const requestId = routeRequestId;
      fetchRoadLegs(route).then(function (paths) {
        if (requestId !== routeRequestId || currentRoute !== route) return;
        roadLegs = paths;
        roadPathWarning = "";
        drawRoute(route, true);
      }).catch(function (error) {
        if (requestId !== routeRequestId || currentRoute !== route) return;
        roadPathWarning = "Road path unavailable (" + error.message + "); showing stop connections";
        drawRoute(route, false);
      });
      if (timer) window.clearInterval(timer);
      lastPanelRender = "";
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
    routeRequestId += 1;
    roadLegs = null;
    roadPathWarning = "";
    if (stopPopup) {
      stopPopup.remove();
      stopPopup = null;
    }
    busMarkers.forEach(function (marker) { marker.remove(); });
    busMarkers.clear();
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
  if (routeElements.stopList) {
    routeElements.stopList.addEventListener("click", function (event) {
      const row = event.target.closest("[data-stop-index]");
      if (!row || !currentRoute || !mapReady) return;
      const index = Number(row.dataset.stopIndex);
      const stop = currentRoute.stops[index];
      if (!stop) return;
      const coordinates = [stop.lon, stop.lat];
      map.easeTo({
        center: coordinates,
        zoom: Math.max(map.getZoom(), 16),
        pitch: 55,
        duration: 700
      });
      showStopPopup({ name: stop.name, index: index }, coordinates);
    });
  }
  window.addEventListener("resize", function () {
    if (map && mapReady) map.resize();
  });

  window.MTCRouteMap = { show: show, hide: hide, loading: loading, error: error };
})();
