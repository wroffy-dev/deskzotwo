"use strict";

/**
 * Talking to a Deskzo workspace: its address, the API key on every request, and Deskzo's errors put
 * into words Zapier shows the person whose Zap it is.
 *
 * Each company has its own Deskzo address (acme.deskzo.com, or a domain of their own), so the
 * connection asks for it beside the key. Only https: a key never goes over plain http.
 */

/** "acme.deskzo.com", "https://acme.deskzo.com/leads" → "https://acme.deskzo.com". */
function workspaceOrigin(raw) {
  let text = String(raw == null ? "" : raw).trim();
  if (!text) throw new Error("Enter your Deskzo address, like https://acme.deskzo.com.");
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) text = `https://${text}`;
  let url;
  try {
    url = new URL(text);
  } catch {
    throw new Error(`"${raw}" isn't a web address. Enter the address you sign in to Deskzo at, like https://acme.deskzo.com.`);
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("Your Deskzo address starts with https://.");
  // The key is never sent over plain http: an http address is taken as its https one.
  return `https://${url.host}`;
}

/** The full address of a public API path, like "/leads", for this connection's workspace. */
function apiUrl(bundle, path) {
  return `${workspaceOrigin(bundle.authData && bundle.authData.workspace_url)}/api/v1${path}`;
}

/** Before every request: the key, as Deskzo's API takes it. */
function addApiKey(request, z, bundle) {
  const key = bundle.authData && bundle.authData.api_key;
  if (key) request.headers = { ...request.headers, Authorization: `Bearer ${String(key).trim()}` };
  request.headers = { Accept: "application/json", ...request.headers };
  return request;
}

/** Deskzo's error, from a response: `{ error: { code, message, fields } }`. */
function deskzoError(response) {
  let body = response.data;
  if (body === undefined) {
    try {
      body = JSON.parse(response.content);
    } catch {
      body = null;
    }
  }
  return body && typeof body === "object" && body.error && typeof body.error === "object" ? body.error : null;
}

/** An error response as Zapier shows it: Deskzo's own words, and which field was wrong. */
function throwFor(response, z) {
  const error = deskzoError(response);
  const status = response.status;
  let message = (error && error.message) || `Deskzo answered ${status}.`;
  if (error && error.fields && typeof error.fields === "object") {
    const fields = Object.entries(error.fields)
      .map(([field, problem]) => `${field}: ${problem}`)
      .join("; ");
    if (fields) message = `${message} (${fields})`;
  }
  if (status === 401) {
    throw new z.errors.Error(`${message} Reconnect Deskzo with a working key — make one in Settings › Developers & API.`, "AuthenticationError", status);
  }
  throw new z.errors.Error(message, (error && error.code) || "DeskzoError", status);
}

/** After every response: an error is thrown in Deskzo's words, unless the request asked to look at it itself. */
function handleErrors(response, z) {
  if (response.status >= 400 && !response.skipThrowForStatus) throwFor(response, z);
  return response;
}

/** A date Zapier gives ("2026-11-15T00:00:00+05:30", or a plain day) as the day Deskzo takes: "2026-11-15". */
function dayOf(value) {
  if (value === undefined || value === null || value === "") return undefined;
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(String(value).trim());
  if (!match) throw new Error(`"${value}" isn't a date Deskzo can take — give it as yyyy-mm-dd.`);
  return match[1];
}

/** The fields filled in, without the empty ones: Deskzo changes only what it is sent. */
function filled(values) {
  const out = {};
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined || value === null) continue;
    if (typeof value === "string" && value.trim() === "") continue;
    if (Array.isArray(value) && value.length === 0) continue;
    out[key] = typeof value === "string" ? value.trim() : value;
  }
  return out;
}

/** A number field Zapier may hand over as text: "1,50,000" or "150000.50". */
function numberOf(value, label) {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value === "number") return value;
  const n = Number(String(value).replace(/[,\s₹]/g, ""));
  if (!Number.isFinite(n)) throw new Error(`${label} must be a number — "${value}" isn't one.`);
  return n;
}

module.exports = { workspaceOrigin, apiUrl, addApiKey, handleErrors, throwFor, dayOf, filled, numberOf };
