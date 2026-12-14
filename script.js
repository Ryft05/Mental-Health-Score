"use strict";

/* ============================================================
   Configuration
   ============================================================ */
const API_BASE_URL = "https://mental-health-score-cgxf.onrender.com";
const PREDICT_URL = `${API_BASE_URL}/predict`;
const REQUEST_TIMEOUT_MS = 20000;

// Scale used to draw the result ring and pick a band.
// Change these if your model's score uses a different range.
const SCORE_MAX = 10;
const BANDS = [
  { min: 7, key: "high", label: "Strong", text: "The model predicts a high mental health score for these habits." },
  { min: 5, key: "mid", label: "Moderate", text: "The model predicts a middling score. Some habits may be worth a closer look." },
  { min: -Infinity, key: "low", label: "Needs attention", text: "The model predicts a lower score for these habits." },
];

const RING_CIRCUMFERENCE = 2 * Math.PI * 52; // matches r="52" in index.html

// Form control names are Title_Case; the API (StudentData) expects snake_case
const apiKey = (name) => name.toLowerCase();
const formName = (key) => {
  const f = FIELDS.find((x) => apiKey(x.name) === key);
  return f ? f.name : key;
};

/* Field rules mirror the Pydantic StudentData model */
const FIELDS = [
  { name: "Age", label: "Age", kind: "int", min: 10, max: 100 },
  { name: "Gender", label: "Gender", kind: "choice" },
  { name: "Country", label: "Country", kind: "text" },
  { name: "Academic_Level", label: "Academic level", kind: "choice" },
  { name: "Most_Used_Platform", label: "Most used platform", kind: "choice" },
  { name: "Purpose_Of_Use", label: "Purpose of use", kind: "choice" },
  { name: "Avg_Daily_Usage_Hours", label: "Daily usage", kind: "float", min: 0, max: 24 },
  { name: "Daily_Unlocks", label: "Phone unlocks", kind: "int", min: 0 },
  { name: "Study_Hours", label: "Study hours", kind: "float", min: 0, max: 24 },
  { name: "Physical_Activity_Hours", label: "Physical activity", kind: "float", min: 0, max: 2 },
  { name: "Sleep_Hours_Per_Night", label: "Sleep per night", kind: "float", min: 0, max: 24 },
  { name: "Stress_Level", label: "Stress level", kind: "choice" },
];

const SAMPLE = {
  Age: 20,
  Gender: "Female",
  Country: "India",
  Academic_Level: "Undergraduate",
  Most_Used_Platform: "Instagram",
  Purpose_Of_Use: "Entertainment",
  Avg_Daily_Usage_Hours: 4.5,
  Daily_Unlocks: 60,
  Study_Hours: 3,
  Physical_Activity_Hours: 1,
  Sleep_Hours_Per_Night: 7,
  Stress_Level: "Medium",
};

/* ============================================================
   DOM
   ============================================================ */
const form = document.getElementById("predictForm");
const formAlert = document.getElementById("formAlert");
const submitBtn = document.getElementById("submitBtn");
const sampleBtn = document.getElementById("sampleBtn");
const resultPanel = document.getElementById("resultPanel");
const states = resultPanel.querySelectorAll("[data-state]");

const ringArc = document.getElementById("ringArc");
const scoreValue = document.getElementById("scoreValue");
const scoreMax = document.getElementById("scoreMax");
const scoreBand = document.getElementById("scoreBand");
const scoreText = document.getElementById("scoreText");
const summaryList = document.getElementById("summaryList");
const errorTitle = document.getElementById("errorTitle");
const errorText = document.getElementById("errorText");
const retryBtn = document.getElementById("retryBtn");

const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
let countFrame = null;

/* ============================================================
   UI state helpers
   ============================================================ */
function showState(name) {
  states.forEach((el) => {
    el.hidden = el.dataset.state !== name;
  });
  resultPanel.setAttribute("aria-busy", String(name === "loading"));
}

function setLoading(isLoading) {
  submitBtn.classList.toggle("is-loading", isLoading);
  submitBtn.disabled = isLoading;
  submitBtn.querySelector(".btn-label").textContent = isLoading ? "Predicting" : "Predict score";
}

function scrollToResultIfStacked() {
  // On small screens the result sits below the form
  if (window.matchMedia("(max-width: 959px)").matches) {
    resultPanel.scrollIntoView({ behavior: prefersReducedMotion ? "auto" : "smooth", block: "start" });
  }
}

function showFormAlert(message) {
  formAlert.textContent = message;
  formAlert.hidden = !message;
}

function fieldWrapper(name) {
  const msg = form.querySelector(`[data-error-for="${name}"]`);
  return msg ? msg.closest(".field") : null;
}

function setFieldError(name, message) {
  const msg = form.querySelector(`[data-error-for="${name}"]`);
  const wrap = fieldWrapper(name);
  if (!msg || !wrap) return false;
  msg.textContent = message;
  wrap.classList.add("invalid");
  return true;
}

function clearErrors() {
  form.querySelectorAll(".field-error").forEach((el) => (el.textContent = ""));
  form.querySelectorAll(".field.invalid").forEach((el) => el.classList.remove("invalid"));
  showFormAlert("");
}

function clearFieldError(name) {
  const msg = form.querySelector(`[data-error-for="${name}"]`);
  const wrap = fieldWrapper(name);
  if (msg) msg.textContent = "";
  if (wrap) wrap.classList.remove("invalid");
}

function focusField(name) {
  const el = form.elements[name];
  const target = el instanceof RadioNodeList ? el[0] : el;
  if (target) target.focus({ preventScroll: false });
}

/* ============================================================
   Validation and payload
   ============================================================ */
function readValue(name) {
  const el = form.elements[name];
  if (el instanceof RadioNodeList) return el.value; // "" when none selected
  return el ? el.value.trim() : "";
}

function buildPayload() {
  const payload = {};
  const errors = {};

  for (const field of FIELDS) {
    const raw = readValue(field.name);

    if (raw === "") {
      errors[field.name] = field.kind === "choice" ? "Choose an option." : "This field is required.";
      continue;
    }

    if (field.kind === "int" || field.kind === "float") {
      const num = Number(raw);

      if (!Number.isFinite(num)) {
        errors[field.name] = "Enter a valid number.";
        continue;
      }
      if (field.kind === "int" && !Number.isInteger(num)) {
        errors[field.name] = "Enter a whole number.";
        continue;
      }
      if (field.min !== undefined && num < field.min) {
        errors[field.name] = `${field.label} must be at least ${field.min}.`;
        continue;
      }
      if (field.max !== undefined && num > field.max) {
        errors[field.name] = `${field.label} must be ${field.max} or less.`;
        continue;
      }
      payload[apiKey(field.name)] = num;
    } else {
      payload[apiKey(field.name)] = raw;
    }
  }

  return { payload, errors };
}

/* ============================================================
   API
   ============================================================ */
class ApiError extends Error {
  constructor(message, { title, fieldErrors } = {}) {
    super(message);
    this.title = title || "Something went wrong";
    this.fieldErrors = fieldErrors || null;
  }
}

async function requestPrediction(payload) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  let response;
  try {
    response = await fetch(PREDICT_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
  } catch (err) {
    if (err.name === "AbortError") {
      throw new ApiError("The server took too long to respond. Try again in a moment.", { title: "Request timed out" });
    }
    throw new ApiError(
      `Could not reach the API at ${API_BASE_URL}. Check that the server is running (uvicorn main:app --port 8000) and try again.`,
      { title: "Server unreachable" }
    );
  } finally {
    clearTimeout(timer);
  }

  let body = null;
  try {
    body = await response.json();
  } catch {
    /* non-JSON body, handled below */
  }

  if (response.status === 422) {
    throw new ApiError("Some values were rejected by the server. Check the highlighted fields.", {
      title: "Check your inputs",
      fieldErrors: parseValidationDetail(body),
    });
  }

  if (!response.ok) {
    const detail = body && typeof body.detail === "string" ? body.detail : null;
    if (response.status >= 500) {
      throw new ApiError(
        detail || "The server hit an error while predicting. Check the terminal running Uvicorn for the traceback.",
        { title: `Server error (${response.status})` }
      );
    }
    throw new ApiError(detail || `The request failed with status ${response.status}.`, {
      title: `Request failed (${response.status})`,
    });
  }

  const score = body && Number(body.predicted_mental_health_score);
  if (body == null || body.predicted_mental_health_score == null || !Number.isFinite(score)) {
    throw new ApiError(
      "The API replied without a predicted_mental_health_score. Check that /predict returns a PredictionResponse.",
      { title: "Unexpected response" }
    );
  }

  return score;
}

// FastAPI 422 body: { detail: [{ loc: ["body", "Age"], msg: "...", type: "..." }] }
function parseValidationDetail(body) {
  const result = {};
  if (!body || !Array.isArray(body.detail)) return result;

  for (const item of body.detail) {
    const loc = Array.isArray(item.loc) ? item.loc : [];
    const name = formName(loc[loc.length - 1]);
    const msg = item.msg || "Invalid value.";
    if (typeof name === "string" && !(name in result)) {
      result[name] = msg.charAt(0).toUpperCase() + msg.slice(1);
    }
  }
  return result;
}

/* ============================================================
   Rendering results
   ============================================================ */
function bandFor(score) {
  return BANDS.find((b) => score >= b.min);
}

function animateNumber(target) {
  cancelAnimationFrame(countFrame);

  if (prefersReducedMotion) {
    scoreValue.textContent = target.toFixed(2);
    return;
  }

  const duration = 1100;
  const start = performance.now();

  const tick = (now) => {
    const t = Math.min((now - start) / duration, 1);
    const eased = 1 - Math.pow(1 - t, 3);
    scoreValue.textContent = (target * eased).toFixed(2);
    if (t < 1) countFrame = requestAnimationFrame(tick);
  };
  countFrame = requestAnimationFrame(tick);
}

function renderSummary(payload) {
  const rows = [
    ["Daily usage", `${payload.avg_daily_usage_hours} h`],
    ["Sleep", `${payload.sleep_hours_per_night} h`],
    ["Study", `${payload.study_hours} h`],
    ["Activity", `${payload.physical_activity_hours} h`],
    ["Stress", payload.stress_level],
    ["Platform", payload.most_used_platform],
  ];

  summaryList.replaceChildren(
    ...rows.map(([label, value]) => {
      const wrap = document.createElement("div");
      const dt = document.createElement("dt");
      const dd = document.createElement("dd");
      dt.textContent = label;
      dd.textContent = value;
      wrap.append(dt, dd);
      return wrap;
    })
  );
}

function renderSuccess(score, payload) {
  const band = bandFor(score);
  const successEl = resultPanel.querySelector('[data-state="success"]');
  successEl.dataset.band = band.key;

  scoreMax.textContent = `out of ${SCORE_MAX}`;
  scoreBand.textContent = band.label;
  scoreText.textContent = band.text;
  renderSummary(payload);

  // Reset ring, show panel, then draw the arc
  ringArc.style.transition = "none";
  ringArc.style.strokeDashoffset = RING_CIRCUMFERENCE;
  scoreValue.textContent = "0.00";
  showState("success");

  const fraction = Math.max(0, Math.min(score / SCORE_MAX, 1));
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      ringArc.style.transition = "";
      ringArc.style.strokeDashoffset = RING_CIRCUMFERENCE * (1 - fraction);
    });
  });

  animateNumber(score);
}

function renderError(title, message) {
  errorTitle.textContent = title;
  errorText.textContent = message;
  showState("error");
}

/* ============================================================
   Events
   ============================================================ */
form.addEventListener("submit", async (event) => {
  event.preventDefault();
  clearErrors();

  const { payload, errors } = buildPayload();
  const errorNames = Object.keys(errors);

  if (errorNames.length > 0) {
    errorNames.forEach((name) => setFieldError(name, errors[name]));
    showFormAlert(
      errorNames.length === 1
        ? "One field needs attention before you can predict."
        : `${errorNames.length} fields need attention before you can predict.`
    );
    focusField(errorNames[0]);
    return;
  }

  setLoading(true);
  showState("loading");
  scrollToResultIfStacked();

  try {
    const score = await requestPrediction(payload);
    renderSuccess(score, payload);
  } catch (err) {
    if (err instanceof ApiError && err.fieldErrors && Object.keys(err.fieldErrors).length) {
      // Show server validation messages next to their fields
      const unplaced = [];
      for (const [name, msg] of Object.entries(err.fieldErrors)) {
        if (!setFieldError(name, msg)) unplaced.push(`${name}: ${msg}`);
      }
      showFormAlert(err.message + (unplaced.length ? ` ${unplaced.join("; ")}` : ""));
      const first = Object.keys(err.fieldErrors).find((n) => form.elements[n]);
      if (first) focusField(first);
      showState("idle");
    } else {
      const title = err instanceof ApiError ? err.title : "Something went wrong";
      const message = err instanceof ApiError ? err.message : "An unexpected error occurred. Please try again.";
      renderError(title, message);
    }
    if (window.matchMedia("(max-width: 959px)").matches && formAlert.hidden === false) {
      formAlert.scrollIntoView({ behavior: prefersReducedMotion ? "auto" : "smooth", block: "center" });
    }
  } finally {
    setLoading(false);
  }
});

// Clear a field's error as soon as the person edits it
form.addEventListener("input", (event) => {
  const name = event.target && event.target.name;
  if (name) clearFieldError(name);
});

form.addEventListener("reset", () => {
  clearErrors();
  cancelAnimationFrame(countFrame);
  showState("idle");
});

sampleBtn.addEventListener("click", () => {
  clearErrors();
  for (const [name, value] of Object.entries(SAMPLE)) {
    const el = form.elements[name];
    if (el instanceof RadioNodeList) {
      el.value = String(value);
    } else if (el) {
      el.value = String(value);
    }
  }
});

retryBtn.addEventListener("click", () => {
  showState("idle");
  form.requestSubmit();
});
