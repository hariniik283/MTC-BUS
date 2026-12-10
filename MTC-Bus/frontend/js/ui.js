(function () {
  const elements = {
    fromInput: document.querySelector("#from-stop"),
    toInput: document.querySelector("#to-stop"),
    busInput: document.querySelector("#bus-number"),
    fromSuggestions: document.querySelector("#from-suggestions"),
    toSuggestions: document.querySelector("#to-suggestions"),
    busSuggestions: document.querySelector("#bus-suggestions"),
    journeyList: document.querySelector(".journey-list"),
    resultCount: document.querySelector(".result-count"),
    detailsEmpty: document.querySelector(".details-empty"),
    journeySummary: document.querySelector(".journey-summary"),
    fareEmpty: document.querySelector(".fare-empty"),
    journeyFareContent: document.querySelector(".journey-fare-content"),
    timeline: document.querySelector(".timeline"),
    fareNote: document.querySelector(".fare-note"),
    searchFeedback: document.querySelector(".search-feedback"),
    journeysLayout: document.querySelector(".journeys-layout")
  };
  const panelButtons = Array.from(document.querySelectorAll(".mobile-panel-nav [data-panel-target]"));
  const panels = panelButtons.map(function (button) {
    return document.getElementById(button.dataset.panelTarget);
  });

  function setActivePanel(index) {
    panelButtons.forEach(function (button, buttonIndex) {
      const active = buttonIndex === index;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", String(active));
    });
  }

  function updateActivePanel() {
    if (!panels.length) return;
    const layoutLeft = elements.journeysLayout.getBoundingClientRect().left;
    const activeIndex = panels.reduce(function (closestIndex, panel, index) {
      const closestPanel = panels[closestIndex];
      return Math.abs(panel.getBoundingClientRect().left - layoutLeft) <
        Math.abs(closestPanel.getBoundingClientRect().left - layoutLeft)
        ? index
        : closestIndex;
    }, 0);
    setActivePanel(activeIndex);
  }

  function showPanel(panelId) {
    if (!window.matchMedia("(max-width: 620px)").matches) return;
    const index = panels.findIndex(function (panel) {
      return panel && panel.id === panelId;
    });
    if (index < 0) return;
    const layoutLeft = elements.journeysLayout.getBoundingClientRect().left;
    const panelLeft = panels[index].getBoundingClientRect().left;
    elements.journeysLayout.scrollLeft += panelLeft - layoutLeft;
    setActivePanel(index);
  }

  panelButtons.forEach(function (button, index) {
    button.addEventListener("click", function () {
      showPanel(panels[index].id);
    });
  });

  elements.journeysLayout.addEventListener("scroll", updateActivePanel, { passive: true });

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

  function renderSuggestions(container, values, query, emptyMessage, recentValues, matchLabel) {
    const normalizedQuery = query.trim().toLowerCase();
    const matchingRecent = (recentValues || []).filter(function (value) {
      return value.toLowerCase().includes(normalizedQuery);
    });
    const matchingValues = values.filter(function (value) {
      return value.toLowerCase().includes(normalizedQuery) &&
        !matchingRecent.some(function (recentValue) {
          return recentValue.toLowerCase() === value.toLowerCase();
        });
    });

    const sections = [];
    if (matchingRecent.length) {
      sections.push(
        '<div class="suggestion-heading"><span>Recent searches</span>' +
        '<button class="suggestion-history-clear" type="button" data-clear-history>Clear</button></div>' +
        matchingRecent.map(function (value) {
          return '<button class="suggestion-option suggestion-option-recent" type="button" role="option" data-value="' +
            escapeHtml(value) + '"><span class="suggestion-history-icon" aria-hidden="true">↶</span>' +
            '<span>' + escapeHtml(value) + '</span></button>';
        }).join("")
      );
    }
    if (matchingValues.length) {
      sections.push(
        '<div class="suggestion-heading">' + escapeHtml(matchLabel || "Matches") + "</div>" +
        matchingValues.map(function (value) {
          return '<button class="suggestion-option" type="button" role="option" data-value="' +
            escapeHtml(value) + '">' + escapeHtml(value) + "</button>";
        }).join("")
      );
    } else if (emptyMessage && (!matchingRecent.length || normalizedQuery)) {
      sections.push('<div class="suggestion-empty">' + escapeHtml(emptyMessage) + "</div>");
    }

    container.innerHTML = sections.join("");

    container.hidden = false;
  }

  function renderJourneys(journeys, selectedJourneyId, emptyMessage) {
    elements.resultCount.textContent = String(journeys.length).padStart(2, "0");
    elements.resultCount.setAttribute("aria-label", journeys.length + " journeys");

    if (!journeys.length) {
      elements.journeyList.innerHTML =
        '<div class="empty-state"><span class="empty-illustration" aria-hidden="true">' +
        '<svg viewBox="0 0 64 64" fill="none"><path d="M13 44V20a7 7 0 0 1 7-7h24a7 7 0 0 1 7 7v24M13 31h38M20 20h24v11H20zM19 44v5m26-5v5"/>' +
        '<circle cx="22" cy="40" r="2"/><circle cx="42" cy="40" r="2"/><path d="M8 50h48"/></svg></span>' +
        '<h3>No journeys to show yet</h3><p>' + escapeHtml(emptyMessage || "Search for a route to see buses available for your trip.") + "</p></div>";
      return;
    }

    elements.journeyList.innerHTML = journeys.map(function (journey, index) {
      const selected = journey.id === selectedJourneyId;
      return '<button type="button" class="journey-card' + (selected ? " is-selected" : "") +
        '" data-journey-id="' + escapeHtml(journey.id) + '" aria-pressed="' + selected + '">' +
        '<span class="journey-number">' + String(index + 1).padStart(2, "0") + "</span>" +
        '<span class="journey-card-main"><span class="journey-card-route">' +
        escapeHtml(journey.from) + " <span aria-hidden=\"true\">→</span> " + escapeHtml(journey.to) +
        '</span><span class="journey-card-times">' + escapeHtml(journey.cardMeta ||
          ((journey.departure || "—") + " · " + (journey.arrival || "—"))) + "</span></span>" +
        '<span class="journey-card-bus">' + escapeHtml(journey.busNumber) + "</span></button>";
    }).join("");
  }

  function renderTimetable(trips, emptyMessage) {
    elements.resultCount.textContent = String(trips.length).padStart(2, "0");
    elements.resultCount.setAttribute("aria-label", trips.length + " scheduled departures");

    if (!trips.length) {
      elements.journeyList.innerHTML =
        '<div class="timetable-empty">' + escapeHtml(emptyMessage || "No direct buses are scheduled in the next 24 hours.") + "</div>";
      return;
    }

    elements.journeyList.innerHTML = trips.map(function (trip) {
      return '<article class="timetable-card">' +
        '<div class="timetable-card-heading"><div class="timetable-route-time">' +
        '<strong>' + escapeHtml(trip.route) + '</strong>' +
        '<span>' + escapeHtml(trip.day) + " · " + escapeHtml(trip.departure) + "</span></div>" +
        '<span class="journey-card-bus">' + escapeHtml(trip.durationMins + " min") + "</span></div>" +
        '<p class="timetable-stops">' + escapeHtml(trip.from) +
        ' <span aria-hidden="true">→</span> ' + escapeHtml(trip.to) + "</p>" +
        '<p class="timetable-meta">Arrives ' + escapeHtml(trip.arrival) + " · " +
        escapeHtml(trip.stops + " stops") + " · " + escapeHtml(trip.direction) + "</p>" +
        "</article>";
    }).join("");
  }

  function renderFareButtonValues(values) {
    document.querySelectorAll("[data-fare-value]").forEach(function (element) {
      element.textContent = values[element.dataset.fareValue] || "—";
    });
  }

  function renderJourneyDetails(journey, itinerary, fareInfo) {
    if (!journey) {
      elements.detailsEmpty.hidden = false;
      elements.journeySummary.hidden = true;
      elements.fareEmpty.hidden = false;
      elements.journeyFareContent.hidden = true;
      window.MTCRouteMap.hide();
      elements.fareNote.textContent = "Select a journey to see its backend fare.";
      document.querySelector("[data-stop-instruction]").hidden = true;
      elements.timeline.classList.remove("is-selectable");
      renderFareButtonValues({});
      return;
    }

    elements.detailsEmpty.hidden = true;
    elements.journeySummary.hidden = false;
    elements.fareEmpty.hidden = true;
    elements.journeyFareContent.hidden = false;
    document.querySelector('[data-detail="departure"]').textContent = journey.departure || "—";
    document.querySelector('[data-detail="arrival"]').textContent = journey.arrival || "—";
    document.querySelector('[data-detail="duration"]').textContent = journey.duration || "—";
    document.querySelector('[data-label="departure"]').textContent =
      journey.mode === "route" ? "FIRST BUS" : "DEPARTURE";
    document.querySelector('[data-label="arrival"]').textContent =
      journey.mode === "route" ? "LAST BUS" : "ARRIVAL";
    document.querySelector('[data-label="duration"]').textContent =
      journey.mode === "route" ? "ROUTE TIME" : "JOURNEY TIME";
    document.querySelector(".selected-route span").textContent =
      journey.mode === "route" ? "DIRECTION" : "BUS ROUTE";
    document.querySelector('[data-detail="routes"]').textContent =
      journey.mode === "route" ? (journey.direction || journey.busNumber || "—") : (journey.busNumber || "—");
    const selectableStops = journey.mode === "route";
    document.querySelector("[data-route-map-panel]").hidden =
      journey.mode !== "route" && journey.mode !== "journeys";
    elements.timeline.classList.toggle("is-selectable", selectableStops);
    const stopInstruction = document.querySelector("[data-stop-instruction]");
    stopInstruction.hidden = !selectableStops;
    if (selectableStops) {
      stopInstruction.textContent = journey.stopSelectionHint ||
        "Select a boarding stop, then select a later destination stop to compare fares.";
    }
    const stops = Array.isArray(itinerary) ? itinerary : [];
    elements.timeline.innerHTML = stops.map(function (stop) {
      const classes = ["timeline-stop"];
      if (stop.endpoint) classes.push("is-endpoint");
      if (stop.selection === "boarding") classes.push("is-board");
      if (stop.selection === "destination") classes.push("is-alight");
      if (stop.inRange) classes.push("is-in-range");
      const selectionAttrs = selectableStops
        ? ' type="button" data-stop-index="' + stop.index + '" aria-pressed="' +
          Boolean(stop.selection) + '" aria-label="' + escapeHtml(stop.name + (stop.selection ? ", " + stop.selection + " stop" : ", select stop")) + '"'
        : "";
      const tag = selectableStops ? "button" : "div";
      return "<" + tag + ' class="' + classes.join(" ") + '"' + selectionAttrs + ">" +
        '<span class="timeline-marker" aria-hidden="true"></span>' +
        '<span class="timeline-copy"><span class="timeline-name">' + escapeHtml(stop.name) +
        '</span><span class="timeline-meta">' + escapeHtml(stop.meta || "") + "</span></span>" +
        '<span class="timeline-time">' + escapeHtml(stop.time || stop.label || "") + "</span></" + tag + ">";
    }).join("");

    const fare = fareInfo || journey;
    elements.fareNote.textContent = fare.fareNote || "Fare supplied by the MTC journey API.";
    renderFareButtonValues(fare.fareValues || {});
  }

  function showFeedback(message) {
    elements.searchFeedback.textContent = message;
    elements.searchFeedback.hidden = false;
  }

  function hideFeedback() {
    elements.searchFeedback.hidden = true;
    elements.searchFeedback.textContent = "";
  }

  window.MTCJourneyUI = {
    elements: elements,
    renderSuggestions: renderSuggestions,
    renderJourneys: renderJourneys,
    renderTimetable: renderTimetable,
    renderJourneyDetails: renderJourneyDetails,
    renderFareButtonValues: renderFareButtonValues,
    showFeedback: showFeedback,
    hideFeedback: hideFeedback,
    showPanel: showPanel
  };
})();
