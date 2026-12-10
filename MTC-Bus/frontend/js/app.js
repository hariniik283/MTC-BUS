(function () {
  const ui = window.MTCJourneyUI;
  const api = window.MTCJourneyAPI;
  const state = {
    journeys: [],
    visibleJourneys: [],
    selectedJourneyId: null,
    mode: "empty",
    resultsView: "journeys",
    lastSearch: null,
    searchRequestId: 0,
    timetableRequestId: 0,
    timetableTrips: [],
    timetableLoading: false,
    timetableError: "",
    detailRequestId: 0,
    routeCache: new Map(),
    routeMapCache: new Map(),
    routeMapRequestId: 0,
    selectedStopRange: null,
    segmentFareResults: {},
    segmentFareRequestId: 0,
    segmentFareController: null
  };

  const searchButton = document.querySelector(".search-button");
  const clearButton = document.querySelector(".clear-button");
  const swapButton = document.querySelector(".swap-button");
  const themeToggle = document.querySelector(".theme-toggle");
  const themeColor = document.querySelector('meta[name="theme-color"]');
  const dataMeta = document.querySelector("[data-api-meta]");
  const resultsViewButtons = Array.from(document.querySelectorAll(".results-view-button"));
  const themeStorageKey = "mtc-bus-theme-v3";
  const recentSearchStorageKey = "mtc-bus-recent-searches-v1";
  const recentSearchLimit = 8;
  const recentSearchTypes = ["from", "to", "bus"];
  const categoryLabels = {
    ordinary: "Ordinary",
    ac: "A/C",
    deluxe: "Deluxe",
    express: "Express"
  };

  function readRecentSearches() {
    const recent = { from: [], to: [], bus: [] };
    const saved = window.localStorage.getItem(recentSearchStorageKey);
    if (!saved) return recent;

    let parsed;
    try {
      parsed = JSON.parse(saved);
    } catch (error) {
      return recent;
    }
    recentSearchTypes.forEach(function (type) {
      if (!parsed || !Array.isArray(parsed[type])) return;
      recent[type] = parsed[type].filter(function (value, index, values) {
        return typeof value === "string" && value.trim() &&
          values.findIndex(function (candidate) {
            return typeof candidate === "string" &&
              candidate.trim().toLocaleLowerCase() === value.trim().toLocaleLowerCase();
          }) === index;
      }).map(function (value) {
        return value.trim();
      }).slice(0, recentSearchLimit);
    });
    return recent;
  }

  const recentSearches = readRecentSearches();

  function saveRecentSearch(type, value) {
    const normalizedValue = value.trim();
    if (!normalizedValue) return;
    recentSearches[type] = [normalizedValue].concat(recentSearches[type].filter(function (recentValue) {
      return recentValue.toLocaleLowerCase() !== normalizedValue.toLocaleLowerCase();
    })).slice(0, recentSearchLimit);
    window.localStorage.setItem(recentSearchStorageKey, JSON.stringify(recentSearches));
  }

  function clearRecentSearches(type) {
    recentSearches[type] = [];
    window.localStorage.setItem(recentSearchStorageKey, JSON.stringify(recentSearches));
  }

  function recentSearchType(input) {
    return input === ui.elements.fromInput ? "from" :
      (input === ui.elements.toInput ? "to" : "bus");
  }

  function applyTheme(theme, persist) {
    const isDark = theme === "dark";
    const label = isDark ? "Switch to light mode" : "Switch to dark mode";
    document.documentElement.dataset.theme = isDark ? "dark" : "light";
    themeToggle.setAttribute("aria-label", label);
    themeToggle.setAttribute("aria-pressed", String(isDark));
    themeToggle.title = label;
    themeColor.content = isDark ? "#222831" : "#EEEEEE";
    if (persist) window.localStorage.setItem(themeStorageKey, theme);
  }

  const savedTheme = window.localStorage.getItem(themeStorageKey);
  applyTheme(savedTheme === "light" ? "light" : "dark", false);
  themeToggle.addEventListener("click", function () {
    const nextTheme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    applyTheme(nextTheme, true);
  });

  function closeSuggestions(input, container) {
    container.hidden = true;
    input.setAttribute("aria-expanded", "false");
    const toggle = input.closest(".input-shell").querySelector(".dropdown-toggle");
    if (toggle) toggle.setAttribute("aria-expanded", "false");
  }

  function showSuggestions(input, container, values, emptyMessage) {
    const isBusInput = input === ui.elements.busInput;
    ui.renderSuggestions(
      container,
      values,
      input.value,
      emptyMessage,
      recentSearches[recentSearchType(input)],
      isBusInput ? "MTC routes" : "MTC stops"
    );
    input.setAttribute("aria-expanded", "true");
    const toggle = input.closest(".input-shell").querySelector(".dropdown-toggle");
    if (toggle) toggle.setAttribute("aria-expanded", "true");
  }

  function formatFare(value) {
    return value === undefined || value === null ? "—" : "₹" + value;
  }

  function mapOption(option, index, response) {
    const busLegs = (option.legs || []).filter(function (leg) {
      return leg.type === "bus";
    });
    const busNumbers = busLegs.map(function (leg) {
      return leg.route;
    });
    const from = busLegs.length ? busLegs[0].board : response.from.name;
    const to = busLegs.length ? busLegs[busLegs.length - 1].alight : response.to.name;
    const fareRange = option.fareRange;
    const rangeText = fareRange && fareRange.max > fareRange.min
      ? " Fare range across bus types: " + formatFare(fareRange.min) + "–" + formatFare(fareRange.max) + "."
      : "";
    const fareDetail = busLegs.map(function (leg) {
      return leg.fareNote;
    }).filter(Boolean).join(" ");

    return {
      id: String(option.id === undefined ? index : option.id),
      from: from,
      to: to,
      busNumber: busNumbers.length ? busNumbers.join(" · ") : "No bus leg",
      busLegs: busLegs,
      departure: option.departs || response.leaveAt || "—",
      arrival: option.arrives || "—",
      duration: option.totalMins + " min",
      cardMeta: (option.departs || response.leaveAt || "—") + " · " + (option.arrives || "—"),
      fare: option.fare,
      fareLabel: formatFare(option.fare),
      fareValues: Object.keys(categoryLabels).reduce(function (values, category) {
        const valid = busLegs.length && busLegs.every(function (leg) {
          return leg.fareByType && typeof leg.fareByType[category] === "number";
        });
        values[category] = valid
          ? formatFare(busLegs.reduce(function (total, leg) {
            return total + leg.fareByType[category];
          }, 0))
          : "—";
        return values;
      }, {}),
      fareExact: option.fareExact === true,
      fareNote: (option.fareExact
        ? "Official MTC stage-table fare."
        : "Estimated using the official MTC stage table.") +
        (fareDetail ? " " + fareDetail : "") + rangeText +
        (response.fareSource ? " Source: " + response.fareSource : ""),
      option: option
    };
  }

  function mapRouteVariant(route, variant, index) {
    const stops = Array.isArray(variant.stopNames) ? variant.stopNames : [];
    return {
      id: "route:" + route.route + ":" + index,
      mode: "route",
      from: variant.from,
      to: variant.to,
      busNumber: route.route,
      routeId: variant.routeId,
      direction: variant.direction,
      departure: variant.firstBus || "—",
      arrival: variant.lastBus || "—",
      duration: variant.durationMins + " min",
      cardMeta: (variant.firstBus || "—") + "–" + (variant.lastBus || "—") +
        " · " + variant.durationMins + " min · " + variant.stops + " stops · " +
        variant.tripsPerDay + " trips/day · " + variant.category + " " + formatFare(variant.endToEndFare),
      fare: variant.endToEndFare,
      fareLabel: formatFare(variant.endToEndFare),
      fareValues: Object.keys(categoryLabels).reduce(function (values, category) {
        values[category] = formatFare(variant.fareByType && variant.fareByType[category]);
        return values;
      }, {}),
      fareNote: (variant.category || "Ordinary") +
        " full-route fare reported by the route API. Select a boarding stop and a later destination to compare fares.",
      stops: stops,
      routeVariant: variant
    };
  }

  function updateVisibleJourneys() {
    const busQuery = ui.elements.busInput.value.trim().toLowerCase();
    state.visibleJourneys = state.journeys.filter(function (journey) {
      if (!busQuery) return true;
      if (journey.mode === "route") return journey.busNumber.toLowerCase().startsWith(busQuery);
      return journey.busLegs.some(function (leg) {
        return leg.route.toLowerCase().includes(busQuery);
      });
    });
    if (!state.visibleJourneys.some(function (journey) {
      return journey.id === state.selectedJourneyId;
    })) {
      if (state.selectedJourneyId && state.mode === "routes") clearSegmentFareState();
      state.selectedJourneyId = null;
    }
    renderResults();
  }

  function renderResults() {
    resultsViewButtons.forEach(function (button) {
      const selected = button.dataset.resultsView === state.resultsView;
      button.classList.toggle("is-active", selected);
      button.setAttribute("aria-pressed", String(selected));
      button.disabled = button.dataset.resultsView === "timetable" &&
        (state.mode !== "journeys" || !state.lastSearch);
    });

    if (state.resultsView === "timetable" && state.mode === "journeys") {
      const busQuery = ui.elements.busInput.value.trim().toLowerCase();
      const trips = state.timetableTrips.filter(function (trip) {
        return !busQuery || trip.route.toLowerCase().startsWith(busQuery);
      });
      ui.renderTimetable(
        trips,
        state.timetableLoading
          ? "Loading direct bus departures for the next 24 hours…"
          : (state.timetableError || "No direct buses are scheduled in the next 24 hours.")
      );
      return;
    }

    ui.renderJourneys(
      state.visibleJourneys,
      state.selectedJourneyId,
      ui.elements.busInput.value.trim()
        ? "No returned journey uses that bus number. Try another bus or clear the filter."
        : "No journeys are available for this search."
    );
    const selected = state.visibleJourneys.find(function (journey) {
      return journey.id === state.selectedJourneyId;
    });
    if (!selected) {
      state.detailRequestId += 1;
      state.routeMapRequestId += 1;
      window.MTCRouteMap.hide();
      ui.renderJourneyDetails(null, []);
      return;
    }
    showJourneyDetails(selected);
  }

  async function showTimetable() {
    if (state.mode !== "journeys" || !state.lastSearch) return;
    const requestId = ++state.timetableRequestId;
    state.resultsView = "timetable";
    state.timetableTrips = [];
    state.timetableLoading = true;
    state.timetableError = "";
    renderResults();
    try {
      const response = await api.getTimetable(state.lastSearch.from, state.lastSearch.to);
      if (requestId !== state.timetableRequestId) return;
      if (!Array.isArray(response.trips)) {
        throw new Error("The MTC timetable API returned an unexpected response.");
      }
      state.timetableTrips = response.trips;
    } catch (error) {
      if (requestId !== state.timetableRequestId) return;
      state.timetableError = error.message;
      ui.showFeedback("The next 24-hour timetable could not be loaded: " + error.message);
    } finally {
      if (requestId === state.timetableRequestId) {
        state.timetableLoading = false;
        renderResults();
      }
    }
  }

  function setLoading(isLoading) {
    searchButton.disabled = isLoading;
    searchButton.querySelector("svg").hidden = isLoading;
    const label = searchButton.querySelector("span:not(.loading-indicator)");
    label.textContent = isLoading ? "Searching" : "Search buses";
    let spinner = searchButton.querySelector(".loading-indicator");
    if (isLoading && !spinner) {
      spinner = document.createElement("span");
      spinner.className = "loading-indicator";
      spinner.setAttribute("aria-hidden", "true");
      searchButton.insertBefore(spinner, label);
    }
    if (!isLoading && spinner) spinner.remove();
  }

  function clearSegmentFareState() {
    state.segmentFareRequestId += 1;
    if (state.segmentFareController) {
      state.segmentFareController.abort();
      state.segmentFareController = null;
    }
    state.selectedStopRange = null;
    state.segmentFareResults = {};
  }

  function getRouteFareInfo(journey) {
    const hasSegment = Boolean(state.selectedStopRange &&
      state.selectedStopRange.destinationIndex !== null);
    if (!hasSegment) {
      return {
        fareNote: journey.fareNote,
        fareValues: journey.fareValues
      };
    }
    const values = {};
    Object.keys(categoryLabels).forEach(function (category) {
      const result = state.segmentFareResults[category];
      values[category] = result && result.fareLabel
        ? result.fareLabel
        : (result && result.loading ? "…" : "—");
    });
    const fareErrors = Object.keys(state.segmentFareResults).filter(function (category) {
      return state.segmentFareResults[category].error;
    });
    return {
      fareNote: fareErrors.length
        ? "Some fare quotes are unavailable: " + fareErrors.map(function (category) {
          return categoryLabels[category];
        }).join(", ") + "."
        : "Fares for the selected bus route segment.",
      fareValues: values
    };
  }

  async function fetchSegmentFares(journey, categories) {
    const boardIndex = state.selectedStopRange.boardingIndex;
    const alightIndex = state.selectedStopRange.destinationIndex;
    const requestId = ++state.segmentFareRequestId;
    if (state.segmentFareController) state.segmentFareController.abort();
    const controller = new AbortController();
    state.segmentFareController = controller;
    categories.forEach(function (category) {
      state.segmentFareResults[category] = { loading: true };
    });
    showJourneyDetails(journey);

    const results = await Promise.all(categories.map(async function (category) {
      try {
        const response = await api.getRouteFare(
          journey.routeId,
          boardIndex,
          alightIndex,
          category,
          controller.signal
        );
        if (response.fareRs === undefined || response.fareRs === null) {
          throw new Error("The route fare API did not return a fare.");
        }
        const fareQuality = response.fareExact === true
          ? "Official MTC fare."
          : "Estimated using MTC fare data.";
        return {
          category: category,
          fareLabel: formatFare(response.fareRs),
          fareNote: fareQuality + " Selected route: " + response.route + " (" + response.direction + "). " +
            response.stageSource + ". " +
            (response.fareSource ? " Source: " + response.fareSource : "")
        };
      } catch (error) {
        return { category: category, error: error };
      }
    }));

    if (requestId !== state.segmentFareRequestId) return;
    results.forEach(function (result) {
      state.segmentFareResults[result.category] = result.error
        ? { error: result.error.message }
        : result;
    });
    state.segmentFareController = null;
    showJourneyDetails(journey);
    const failures = results.filter(function (result) { return result.error; });
    if (failures.length) {
      ui.showFeedback("Some fare categories could not be loaded: " + failures.map(function (result) {
        return categoryLabels[result.category];
      }).join(", ") + ". " + failures[0].error.message);
    } else {
      ui.hideFeedback();
    }
  }

  function selectRouteStop(journey, index) {
    const current = state.selectedStopRange;
    if ((!current || current.destinationIndex !== null) &&
        index >= journey.stops.length - 1) {
      ui.showFeedback("Choose a boarding stop that has at least one later stop.");
      return;
    }
    if (!current || current.destinationIndex !== null || index <= current.boardingIndex) {
      clearSegmentFareState();
      state.selectedStopRange = { boardingIndex: index, destinationIndex: null };
    } else {
      current.destinationIndex = index;
      state.segmentFareResults = {};
    }
    showJourneyDetails(journey);
    if (state.selectedStopRange.destinationIndex !== null) {
      const categories = Object.keys(categoryLabels);
      ui.showFeedback("Loading Ordinary, A/C, Deluxe, and Express fares for the selected stops…");
      fetchSegmentFares(journey, categories);
    }
  }

  async function searchJourneys(preserveSelection) {
    ui.hideFeedback();
    const from = ui.elements.fromInput.value.trim();
    const to = ui.elements.toInput.value.trim();
    const busNumber = ui.elements.busInput.value.trim();
    if (!from && !to && busNumber) {
      return searchBusRoutes(busNumber);
    }
    if (!from || !to) {
      ui.showFeedback("Enter both stops for a journey search, or leave them blank to look up a bus number.");
      return;
    }

    saveRecentSearch("from", from);
    saveRecentSearch("to", to);

    if (!preserveSelection) {
      clearSegmentFareState();
      state.resultsView = "journeys";
      state.timetableRequestId += 1;
      state.timetableTrips = [];
      state.timetableLoading = false;
      state.timetableError = "";
    }
    const requestId = ++state.searchRequestId;
    const fixedTime = preserveSelection && state.lastSearch ? state.lastSearch.time : undefined;
    const previousSelection = preserveSelection
      ? state.visibleJourneys.findIndex(function (journey) {
          return journey.id === state.selectedJourneyId;
        })
      : -1;
    const previousSelectionId = preserveSelection ? state.selectedJourneyId : null;
    const previousBusNumber = preserveSelection && previousSelection >= 0
      ? state.visibleJourneys[previousSelection].busNumber
      : null;
    state.lastSearch = { from: from, to: to, time: fixedTime };
    setLoading(true);
    try {
      const response = await api.findJourneys(from, to, fixedTime);
      if (requestId !== state.searchRequestId) return;
      if (!Array.isArray(response.options) || !response.from || !response.to) {
        throw new Error("The MTC API returned an unexpected journey response.");
      }
      state.journeys = response.options.map(function (option, index) {
        return mapOption(option, index, response);
      });
      state.mode = "journeys";
      state.visibleJourneys = state.journeys.slice();
      state.lastSearch.time = response.leaveAt || fixedTime;
      state.selectedJourneyId = state.journeys.some(function (journey) {
        return journey.id === previousSelectionId;
      })
        ? previousSelectionId
        : ((state.journeys.find(function (journey) {
            return journey.busNumber === previousBusNumber;
          }) || (previousSelection >= 0 ? state.journeys[previousSelection] : null) || {}).id || null);
      updateVisibleJourneys();
      if (!state.visibleJourneys.length) {
        ui.showFeedback("The API returned no bus journeys for this route.");
      } else {
        ui.showFeedback(state.visibleJourneys.length + " journey" +
          (state.visibleJourneys.length === 1 ? "" : "s") + " found.");
      }
      if (response.dataVersion) {
        dataMeta.textContent = "Timetable " + response.dataVersion +
          " · Scheduled bus times, not live GPS.";
      }
    } catch (error) {
      if (requestId !== state.searchRequestId) return;
      state.journeys = [];
      state.visibleJourneys = [];
      state.selectedJourneyId = null;
      state.mode = "journeys";
      renderResults();
      ui.showFeedback(error.message);
    } finally {
      if (requestId === state.searchRequestId) setLoading(false);
    }
  }

  async function searchBusRoutes(query) {
    ui.hideFeedback();
    saveRecentSearch("bus", query);
    clearSegmentFareState();
    const requestId = ++state.searchRequestId;
    state.lastSearch = null;
    state.mode = "routes";
    state.resultsView = "journeys";
    state.timetableRequestId += 1;
    state.timetableTrips = [];
    state.timetableLoading = false;
    state.timetableError = "";
    setLoading(true);
    try {
      const response = await api.searchRoutes(query);
      if (requestId !== state.searchRequestId) return;
      const normalizedQuery = query.toLocaleLowerCase();
      const exactRouteExists = response.routes.some(function (route) {
        return route.route.toLocaleLowerCase() === normalizedQuery;
      });
      const routes = exactRouteExists
        ? response.routes.filter(function (route) {
            const name = route.route.toLocaleLowerCase();
            return name === normalizedQuery || name.startsWith(normalizedQuery + " ");
          })
        : response.routes;
      state.journeys = routes.flatMap(function (route) {
        return route.variants.map(function (variant, index) {
          return mapRouteVariant(route, variant, index);
        });
      });
      state.visibleJourneys = state.journeys.slice();
      state.selectedJourneyId = null;
      renderResults();
      ui.showFeedback(state.visibleJourneys.length
        ? state.visibleJourneys.length + " route direction" +
          (state.visibleJourneys.length === 1 ? "" : "s") + " found for " + query + "."
        : "No MTC routes found for " + query + ".");
    } catch (error) {
      if (requestId !== state.searchRequestId) return;
      state.journeys = [];
      state.visibleJourneys = [];
      state.selectedJourneyId = null;
      renderResults();
      ui.showFeedback(error.message);
    } finally {
      if (requestId === state.searchRequestId) setLoading(false);
    }
  }

  function findRouteMatch(variants, board, alight) {
    const normalize = function (value) {
      return String(value).trim().toLocaleLowerCase();
    };
    for (const variant of variants) {
      const stops = variant.stopNames || [];
      const starts = [];
      const ends = [];
      stops.forEach(function (stop, index) {
        if (normalize(stop) === normalize(board)) starts.push(index);
        if (normalize(stop) === normalize(alight)) ends.push(index);
      });
      for (const start of starts) {
        const end = ends.find(function (candidate) {
          return candidate > start;
        });
        if (end !== undefined) return { variant: variant, start: start, end: end };
      }
    }
    return null;
  }

  function getRouteMatch(leg) {
    let routeRequest = state.routeCache.get(leg.route);
    if (!routeRequest) {
      routeRequest = api.searchRoutes(leg.route).catch(function (error) {
        state.routeCache.delete(leg.route);
        throw error;
      });
      state.routeCache.set(leg.route, routeRequest);
    }
    return routeRequest.then(function (response) {
      const routes = response.routes || [];
      const route = routes.find(function (candidate) {
        return candidate.route.toLocaleLowerCase() === leg.route.toLocaleLowerCase();
      }) || routes[0];
      return route ? findRouteMatch(route.variants || [], leg.board, leg.alight) : null;
    });
  }

  async function getRouteStops(leg) {
    const match = await getRouteMatch(leg);
    return match
      ? match.variant.stopNames.slice(match.start, match.end + 1)
      : [leg.board, leg.alight];
  }

  async function getRouteVariantForLeg(leg) {
    const match = await getRouteMatch(leg);
    if (!match) {
      throw new Error("Could not match bus " + leg.route + " between " + leg.board + " and " + leg.alight + ".");
    }
    return match.variant;
  }

  function createBasicItinerary(option) {
    const itinerary = [];
    (option.legs || []).forEach(function (leg) {
      if (leg.type === "wait") {
        itinerary.push({
          name: leg.at,
          time: leg.from,
          meta: "Wait · " + leg.mins + " min"
        });
      } else if (leg.type === "walk") {
        itinerary.push({
          name: leg.from,
          meta: "Walk · " + leg.metres + " m · about " + leg.mins + " min"
        });
        itinerary.push({ name: leg.to, meta: "Continue to bus stop" });
      } else if (leg.type === "bus") {
        itinerary.push({
          name: leg.board,
          time: leg.departs,
          meta: "BOARD · Bus " + leg.route,
          endpoint: true
        });
        itinerary.push({
          name: leg.alight,
          time: leg.arrives,
          meta: "ALIGHT · Bus " + leg.route,
          endpoint: true
        });
      }
    });
    return itinerary;
  }

  function loadRouteMap(journey, routeId) {
    const requestId = ++state.routeMapRequestId;
    window.MTCRouteMap.loading();
    Promise.resolve(routeId).then(function (resolvedRouteId) {
      if (!Number.isInteger(resolvedRouteId)) {
        throw new Error("The selected bus route has no map data.");
      }
      let routeRequest = state.routeMapCache.get(resolvedRouteId);
      if (!routeRequest) {
        routeRequest = api.getRouteMap(resolvedRouteId).catch(function (error) {
          state.routeMapCache.delete(resolvedRouteId);
          throw error;
        });
        state.routeMapCache.set(resolvedRouteId, routeRequest);
      }
      return routeRequest;
    }).then(function (routeData) {
      if (requestId !== state.routeMapRequestId || state.selectedJourneyId !== journey.id) return;
      window.MTCRouteMap.show(routeData);
    }).catch(function (error) {
      if (requestId !== state.routeMapRequestId || state.selectedJourneyId !== journey.id) return;
      window.MTCRouteMap.error(error.message);
    });
  }

  async function showJourneyDetails(journey) {
    const requestId = ++state.detailRequestId;
    if (journey.mode === "route") {
      const selectedStops = state.selectedStopRange;
      const hasSegment = Boolean(selectedStops && selectedStops.destinationIndex !== null);
      const boardingName = hasSegment || selectedStops
        ? journey.stops[selectedStops.boardingIndex]
        : "";
      const destinationName = hasSegment ? journey.stops[selectedStops.destinationIndex] : "";
      const itinerary = journey.stops.map(function (stop, index) {
        const first = index === 0;
        const last = index === journey.stops.length - 1;
        const selection = selectedStops && index === selectedStops.boardingIndex
          ? "boarding"
          : (hasSegment && index === selectedStops.destinationIndex ? "destination" : "");
        return {
          name: stop,
          index: index,
          time: first ? journey.departure : (last ? journey.arrival : ""),
          meta: selection === "boarding"
            ? "BOARDING STOP"
            : (selection === "destination"
              ? "DESTINATION STOP"
              : (first ? "START OF ROUTE" : (last ? "END OF ROUTE" : ""))),
          endpoint: first || last,
          selection: selection,
          inRange: hasSegment && index > selectedStops.boardingIndex &&
            index < selectedStops.destinationIndex
        };
      });
      journey.stopSelectionHint = !selectedStops
        ? "Select a boarding stop, then select a later destination stop to compare fares."
        : (!hasSegment
          ? "Boarding at " + boardingName + ". Now select a later destination stop."
          : "Fares for " + boardingName + " → " + destinationName +
            " on bus " + journey.busNumber + ".");
      ui.renderJourneyDetails(journey, itinerary, getRouteFareInfo(journey));
      loadRouteMap(journey, journey.routeId);
      return;
    }
    const option = journey.option;
    const firstBusLeg = journey.busLegs[0];
    if (firstBusLeg) {
      loadRouteMap(journey, getRouteVariantForLeg(firstBusLeg).then(function (variant) {
        return variant.routeId;
      }));
    } else {
      state.routeMapRequestId += 1;
      window.MTCRouteMap.hide();
    }
    ui.renderJourneyDetails(journey, createBasicItinerary(option));
    try {
      const routeStops = await Promise.all(journey.busLegs.map(getRouteStops));
      if (requestId !== state.detailRequestId || state.selectedJourneyId !== journey.id) return;

      const itinerary = [];
      let busIndex = 0;
      (option.legs || []).forEach(function (leg) {
        if (leg.type === "wait") {
          itinerary.push({ name: leg.at, time: leg.from, meta: "Wait · " + leg.mins + " min" });
        } else if (leg.type === "walk") {
          itinerary.push({
            name: leg.from,
            meta: "Walk · " + leg.metres + " m · about " + leg.mins + " min"
          });
          itinerary.push({ name: leg.to, meta: "Continue to bus stop" });
        } else if (leg.type === "bus") {
          const stops = routeStops[busIndex] || [leg.board, leg.alight];
          busIndex += 1;
          stops.forEach(function (stop, index) {
            const first = index === 0;
            const last = index === stops.length - 1;
            itinerary.push({
              name: stop,
              time: first ? leg.departs : (last ? leg.arrives : ""),
              meta: first ? "BOARD · Bus " + leg.route : (last ? "ALIGHT · Bus " + leg.route : ""),
              endpoint: first || last
            });
          });
        }
      });
      ui.renderJourneyDetails(journey, itinerary);
    } catch (error) {
      if (requestId !== state.detailRequestId) return;
      ui.showFeedback("Journey loaded, but intermediate stops could not be fetched: " + error.message);
    }
  }

  function showLocationSuggestions(input, container) {
    let timer;
    let controller;
    input.addEventListener("input", function () {
      window.clearTimeout(timer);
      if (controller) controller.abort();
      const query = input.value.trim();
      if (!query) {
        showSuggestions(input, container, [], "Start typing a bus stop.");
        return;
      }
      showSuggestions(input, container, [], "Searching MTC stops…");
      controller = new AbortController();
      timer = window.setTimeout(async function () {
        try {
          const response = await api.searchStops(query, controller.signal);
          if (input.value.trim() !== query) return;
          const names = response.stops.map(function (stop) {
            return stop.name;
          });
          showSuggestions(input, container, names, "No matching stops found in MTC data.");
        } catch (error) {
          if (error.name !== "AbortError") ui.showFeedback(error.message);
        }
      }, 220);

      invalidateJourneyResults();
    });
  }

  let busSuggestionTimer;
  let busSuggestionController;
  function searchBusSuggestions() {
    window.clearTimeout(busSuggestionTimer);
    if (busSuggestionController) busSuggestionController.abort();
    const query = ui.elements.busInput.value.trim();
    if (!query) {
      showSuggestions(ui.elements.busInput, ui.elements.busSuggestions, [], "Type a bus number to search.");
      return;
    }
    showSuggestions(ui.elements.busInput, ui.elements.busSuggestions, [], "Searching MTC routes…");
    busSuggestionController = new AbortController();
    busSuggestionTimer = window.setTimeout(async function () {
      try {
        const response = await api.searchRoutes(query, busSuggestionController.signal);
        if (ui.elements.busInput.value.trim() !== query) return;
        const routeNumbers = response.routes.map(function (route) {
          return route.route;
        });
        showSuggestions(ui.elements.busInput, ui.elements.busSuggestions, routeNumbers, "No matching MTC routes found.");
      } catch (error) {
        if (error.name !== "AbortError") ui.showFeedback(error.message);
      }
    }, 220);
  }

  function invalidateJourneyResults() {
    clearSegmentFareState();
    state.lastSearch = null;
    state.searchRequestId += 1;
    state.journeys = [];
    state.visibleJourneys = [];
    state.selectedJourneyId = null;
    state.mode = "empty";
    state.resultsView = "journeys";
    state.timetableRequestId += 1;
    state.timetableTrips = [];
    state.timetableLoading = false;
    state.timetableError = "";
    setLoading(false);
    renderResults();
  }

  showLocationSuggestions(ui.elements.fromInput, ui.elements.fromSuggestions);
  showLocationSuggestions(ui.elements.toInput, ui.elements.toSuggestions);
  [ui.elements.fromInput, ui.elements.toInput].forEach(function (input) {
    input.addEventListener("focus", function () {
      if (input.value.trim()) {
        input.dispatchEvent(new Event("input", { bubbles: true }));
      } else {
        showSuggestions(input, document.getElementById(input.getAttribute("aria-controls")), [], "Start typing a bus stop.");
      }
    });
  });

  ui.elements.busInput.addEventListener("input", function () {
    searchBusSuggestions();
    updateVisibleJourneys();
  });
  ui.elements.busInput.addEventListener("focus", function () {
    if (ui.elements.busInput.value.trim()) searchBusSuggestions();
    else showSuggestions(ui.elements.busInput, ui.elements.busSuggestions, [], "Type a bus number to search.");
  });

  document.querySelectorAll(".dropdown-toggle").forEach(function (button) {
    button.addEventListener("click", function () {
      const input = button.closest(".input-shell").querySelector("input");
      const container = document.getElementById(input.getAttribute("aria-controls"));
      if (!container.hidden) {
        closeSuggestions(input, container);
      } else if (input.value.trim()) {
        input.dispatchEvent(new Event("input", { bubbles: true }));
      } else {
        showSuggestions(input, container, [], "Start typing a bus stop.");
      }
      input.focus();
    });
  });

  document.addEventListener("click", function (event) {
    document.querySelectorAll(".input-shell").forEach(function (shell) {
      if (!shell.contains(event.target)) {
        const input = shell.querySelector("input");
        const container = shell.querySelector(".suggestions");
        closeSuggestions(input, container);
      }
    });
  });

  document.querySelectorAll(".suggestions").forEach(function (container) {
    container.addEventListener("click", function (event) {
      const clearHistoryButton = event.target.closest("[data-clear-history]");
      if (clearHistoryButton) {
        const input = container.closest(".input-shell").querySelector("input");
        clearRecentSearches(recentSearchType(input));
        clearHistoryButton.closest(".suggestion-heading").remove();
        container.querySelectorAll(".suggestion-option-recent").forEach(function (option) {
          option.remove();
        });
        if (!container.querySelector(".suggestion-option")) {
          const empty = document.createElement("div");
          empty.className = "suggestion-empty";
          empty.textContent = input.value.trim()
            ? (input === ui.elements.busInput ? "Searching MTC routes…" : "Searching MTC stops…")
            : (input === ui.elements.busInput ? "Type a bus number to search." : "Start typing a bus stop.");
          container.appendChild(empty);
        }
        return;
      }
      const option = event.target.closest(".suggestion-option");
      if (!option) return;
      const input = container.closest(".input-shell").querySelector("input");
      input.value = option.dataset.value;
      closeSuggestions(input, container);
      if (input === ui.elements.busInput) {
        updateVisibleJourneys();
        if (!ui.elements.fromInput.value.trim() && !ui.elements.toInput.value.trim()) {
          searchBusRoutes(input.value);
        }
      }
    });
  });

  [ui.elements.fromInput, ui.elements.toInput].forEach(function (input) {
    input.addEventListener("keydown", function (event) {
      if (event.key === "Escape") closeSuggestions(input, document.getElementById(input.getAttribute("aria-controls")));
      if (event.key === "Enter") {
        event.preventDefault();
        searchJourneys();
      }
    });
  });

  ui.elements.busInput.addEventListener("keydown", function (event) {
    if (event.key === "Escape") closeSuggestions(ui.elements.busInput, ui.elements.busSuggestions);
    if (event.key === "Enter") {
      event.preventDefault();
      searchJourneys();
      closeSuggestions(ui.elements.busInput, ui.elements.busSuggestions);
    }
  });

  swapButton.addEventListener("click", function () {
    const from = ui.elements.fromInput.value;
    ui.elements.fromInput.value = ui.elements.toInput.value;
    ui.elements.toInput.value = from;
    invalidateJourneyResults();
    ui.hideFeedback();
  });

  searchButton.addEventListener("click", function () {
    searchJourneys(false);
  });
  clearButton.addEventListener("click", function () {
    [ui.elements.fromInput, ui.elements.toInput, ui.elements.busInput].forEach(function (input) {
      input.value = "";
      input.setAttribute("aria-expanded", "false");
    });
    [ui.elements.fromSuggestions, ui.elements.toSuggestions, ui.elements.busSuggestions].forEach(function (container) {
      container.hidden = true;
    });
    invalidateJourneyResults();
    ui.hideFeedback();
  });

  ui.elements.journeyList.addEventListener("click", function (event) {
    const card = event.target.closest(".journey-card");
    if (!card) return;
    if (state.mode === "routes" && card.dataset.journeyId !== state.selectedJourneyId) {
      clearSegmentFareState();
    }
    state.selectedJourneyId = card.dataset.journeyId;
    ui.showPanel("journeys-panel-details");
    renderResults();
  });

  document.querySelector(".results-view-switch").addEventListener("click", function (event) {
    const button = event.target.closest(".results-view-button");
    if (!button || button.disabled) return;
    if (button.dataset.resultsView === "timetable") {
      showTimetable();
    } else {
      state.timetableRequestId += 1;
      state.timetableLoading = false;
      state.resultsView = "journeys";
      renderResults();
    }
  });

  ui.elements.timeline.addEventListener("click", function (event) {
    const stop = event.target.closest("[data-stop-index]");
    if (!stop || state.mode !== "routes") return;
    const journey = state.visibleJourneys.find(function (item) {
      return item.id === state.selectedJourneyId;
    });
    if (journey) selectRouteStop(journey, Number(stop.dataset.stopIndex));
  });

  ui.renderJourneys([], null);
  ui.renderJourneyDetails(null, []);
  api.getHealth().then(function (health) {
    dataMeta.textContent = "MTC data " + health.dataVersion + " · " +
      Number(health.stops).toLocaleString() + " stops · Scheduled times, not live GPS.";
  }).catch(function (error) {
    ui.showFeedback("MTC API unavailable: " + error.message + " Start the project server to search journeys.");
  });

  window.MTCJourneyFinder = {
    refresh: searchJourneys,
    categories: categoryLabels
  };
})();
