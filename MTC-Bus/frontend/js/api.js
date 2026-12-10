(function () {
  const baseUrl = window.location.protocol === "file:"
    ? "http://localhost:3000"
    : window.location.origin;

  async function get(path, parameters, signal) {
    const url = new URL(path, baseUrl);
    Object.entries(parameters || {}).forEach(function (entry) {
      url.searchParams.set(entry[0], entry[1]);
    });

    const response = await fetch(url, { signal: signal });
    const data = await response.json();
    if (!response.ok || data.ok === false) {
      throw new Error(data.message || "MTC API request failed (" + response.status + ").");
    }
    return data;
  }

  window.MTCJourneyAPI = {
    getHealth: function () {
      return get("/health");
    },
    searchStops: function (query, signal) {
      return get("/api/stops", { q: query, limit: "10" }, signal);
    },
    searchRoutes: function (query, signal) {
      return get("/api/routes", { q: query }, signal);
    },
    getRouteFare: function (routeId, fromIndex, toIndex, category, signal) {
      return get("/api/route-fare", {
        routeId: routeId,
        fromIndex: fromIndex,
        toIndex: toIndex,
        category: category
      }, signal);
    },
    getRouteMap: function (routeId, signal) {
      return get("/api/route-map", { routeId: routeId }, signal);
    },
    getTimetable: function (from, to, signal) {
      return get("/api/timetable", { from: from, to: to }, signal);
    },
    findJourneys: function (from, to, time, signal) {
      const parameters = {
        from: from,
        to: to,
        limit: "10"
      };
      if (time) parameters.time = time;
      return get("/api/journey", parameters, signal);
    }
  };
})();
