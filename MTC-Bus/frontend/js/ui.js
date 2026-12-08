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
    timeline: document.querySelector(".timeline"),
    fareDisplay: document.querySelector('[data-detail="fare"]'),
    fareNote: document.querySelector(".fare-note"),
    searchFeedback: document.querySelector(".search-feedback")
  };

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

  function renderSuggestions(container, values, query, emptyMessage) {
    const matchingValues = values.filter(function (value) {
      return value.toLowerCase().includes(query.trim().toLowerCase());
    });

    container.innerHTML = matchingValues.length
      ? matchingValues.map(function (value) {
          return '<button class="suggestion-option" type="button" role="option" data-value="' +
            escapeHtml(value) + '">' + escapeHtml(value) + "</button>";
        }).join("")
      : '<div class="suggestion-empty">' + escapeHtml(emptyMessage) + "</div>";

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

  function renderFareButtonValues(values) {
    document.querySelectorAll("[data-fare-value]").forEach(function (element) {
      element.textContent = values[element.dataset.fareValue] || "—";
    });
  }

  function renderJourneyDetails(journey, itinerary, fareInfo) {
    if (!journey) {
      elements.detailsEmpty.hidden = false;
      elements.journeySummary.hidden = true;
      elements.fareDisplay.textContent = "—";
      elements.fareNote.textContent = "Select a journey to see its backend fare.";
      document.querySelector("[data-stop-instruction]").hidden = true;
      elements.timeline.classList.remove("is-selectable");
      renderFareButtonValues({});
      document.querySelectorAll(".fare-option").forEach(function (button) {
        button.disabled = false;
      });
      return;
    }

    elements.detailsEmpty.hidden = true;
    elements.journeySummary.hidden = false;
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
    elements.timeline.classList.toggle("is-selectable", selectableStops);
    const stopInstruction = document.querySelector("[data-stop-instruction]");
    stopInstruction.hidden = !selectableStops;
    if (selectableStops) {
      stopInstruction.textContent = journey.stopSelectionHint ||
        "Select a boarding stop, then select a later destination stop to compare fares.";
    }
    document.querySelectorAll(".fare-option").forEach(function (button) {
      button.disabled = selectableStops && !journey.fareCategoriesEnabled &&
        button.dataset.fareType !== "ordinary";
    });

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
    elements.fareDisplay.textContent = fare.fareLabel || "—";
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
    renderJourneyDetails: renderJourneyDetails,
    renderFareButtonValues: renderFareButtonValues,
    showFeedback: showFeedback,
    hideFeedback: hideFeedback
  };
})();
