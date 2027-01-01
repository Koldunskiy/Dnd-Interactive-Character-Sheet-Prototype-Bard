import http from "k6/http";
import { check, fail, sleep } from "k6";
import exec from "k6/execution";

const BASE_URL = __ENV.BASE_URL || "http://host.docker.internal:8080";
const READ_VUS = Number(__ENV.READ_VUS || 10);
const PULL_VUS = Number(__ENV.PULL_VUS || 3);
const PUSH_VUS = Number(__ENV.PUSH_VUS || 5);
const DURATION = __ENV.DURATION || "60s";
const THINK_SECONDS = Number(__ENV.THINK_SECONDS || 0.2);
const SHEET_KB = Number(__ENV.SHEET_KB || 20);
const TOTAL_VUS = READ_VUS + PULL_VUS + PUSH_VUS;
const DEVICE_ID = "6f0f4a52-1c34-4d8e-9d83-1f2e5b6a7c01";
const JSON_HEADERS = { "Content-Type": "application/json" };

export const options = {
  scenarios: {
    read: { executor: "constant-vus", exec: "readCharacter", vus: READ_VUS, duration: DURATION },
    pull: { executor: "constant-vus", exec: "pullAll", vus: PULL_VUS, duration: DURATION },
    push: { executor: "constant-vus", exec: "pushChange", vus: PUSH_VUS, duration: DURATION }
  },
  thresholds: {
    "http_req_duration{scenario:read}": ["p(95)<200"],
    http_req_failed: ["rate<0.01"],
    checks: ["rate>0.99"]
  },
  summaryTrendStats: ["avg", "med", "p(90)", "p(95)", "max"]
};

function uuid4() {
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (symbol) => {
    const random = (Math.random() * 16) | 0;
    return (symbol === "x" ? random : (random & 3) | 8).toString(16);
  });
}

function sheet() {
  return {
    profile: { id: "perf-hero", level: 3 },
    combat: { hp: { current: 20, max: 20 } },
    notes: { text: "x".repeat(SHEET_KB * 1024) }
  };
}

function ownCharacter(data) {
  return data.characters[exec.vu.idInTest - 1];
}

export function setup() {
  const username = `perf_${Date.now()}`;
  const password = `perf-${Date.now()}-password`;
  const credentials = JSON.stringify({ username, password });
  const registered = http.post(`${BASE_URL}/api/v1/auth/register`, credentials, {
    headers: JSON_HEADERS
  });
  if (registered.status !== 201) fail(`register failed: ${registered.status} ${registered.body}`);
  const login = http.post(`${BASE_URL}/api/v1/auth/login`, credentials, { headers: JSON_HEADERS });
  if (login.status !== 200) fail(`login failed: ${login.status} ${login.body}`);
  const headers = Object.assign({}, JSON_HEADERS, {
    Authorization: `Bearer ${login.json("access_token")}`
  });
  const characters = [];
  for (let index = 0; index < TOTAL_VUS; index += 1) {
    const created = http.post(
      `${BASE_URL}/api/v1/characters`,
      JSON.stringify({ name: `Perf ${index + 1}`, data: sheet() }),
      { headers }
    );
    if (created.status !== 201) fail(`create failed: ${created.status} ${created.body}`);
    characters.push({ id: created.json("id"), version: created.json("version") });
  }
  return { headers, characters };
}

export function readCharacter(data) {
  const mine = ownCharacter(data);
  const response = http.get(`${BASE_URL}/api/v1/characters/${mine.id}`, {
    headers: data.headers,
    tags: { name: "read_character" }
  });
  check(response, { "read is 200": (result) => result.status === 200 });
  sleep(THINK_SECONDS);
}

export function pullAll(data) {
  const response = http.get(`${BASE_URL}/api/v1/sync/pull?cursor=0&limit=200`, {
    headers: data.headers,
    tags: { name: "pull_full" }
  });
  check(response, {
    "pull is 200": (result) => result.status === 200,
    "pull returns the seeded characters": (result) =>
      result.status === 200 && result.json("items").length > 0
  });
  sleep(THINK_SECONDS);
}

let knownVersion = null;

export function pushChange(data) {
  const mine = ownCharacter(data);
  if (knownVersion === null) knownVersion = mine.version;
  const body = JSON.stringify({
    device_id: DEVICE_ID,
    changes: [
      {
        op_id: uuid4(),
        character_id: mine.id,
        base_version: knownVersion,
        patch: [
          {
            op: "replace",
            path: "/notes/text",
            value: `note ${exec.scenario.iterationInTest}`
          }
        ]
      }
    ]
  });
  const headers = Object.assign({}, data.headers, { "Idempotency-Key": uuid4() });
  const response = http.post(`${BASE_URL}/api/v1/sync/push`, body, {
    headers,
    tags: { name: "push" }
  });
  const accepted = check(response, {
    "push is 200": (result) => result.status === 200,
    "push is applied": (result) =>
      result.status === 200 && result.json("results.0.status") === "applied"
  });
  if (accepted) {
    knownVersion = response.json("results.0.version");
  } else {
    const fresh = http.get(`${BASE_URL}/api/v1/characters/${mine.id}`, {
      headers: data.headers,
      tags: { name: "resync" }
    });
    knownVersion = fresh.status === 200 ? fresh.json("version") : null;
  }
  sleep(THINK_SECONDS);
}
