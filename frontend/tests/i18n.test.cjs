const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const test = require("node:test");
const path = require("node:path");

const { MESSAGE_CATALOGS, MESSAGE_IDS, apiErrorMessage, localizedSystemText, normalizeLocale, plural, readStoredLocale, resolveLocale, storeLocale, translate } = require(process.env.I18N_TEST_BUILD);
const { formatBytes, formatDateTime } = require(path.join(path.dirname(process.env.I18N_TEST_BUILD), "format.js"));
const english = JSON.parse(readFileSync(require.resolve("../src/lib/messages/en.json"), "utf8"));
const spanish = JSON.parse(readFileSync(require.resolve("../src/lib/messages/es.json"), "utf8"));

test("supports English and Spanish and normalizes regional language tags", () => {
  assert.equal(normalizeLocale("es-MX"), "es");
  assert.equal(normalizeLocale("EN_gb"), "en");
  assert.equal(normalizeLocale("fr-FR"), null);
});

test("resolves user, stored, browser, then English preference in order", () => {
  assert.equal(resolveLocale({ user: "es", stored: "en", navigator: "en-US" }), "es");
  assert.equal(resolveLocale({ user: null, stored: "es", navigator: "en-US" }), "es");
  assert.equal(resolveLocale({ user: "fr", stored: "fr", navigator: "es-AR" }), "es");
  assert.equal(resolveLocale({ user: "fr", stored: "fr", navigator: "fr-FR" }), "en");
});

test("interpolates values and applies locale-aware plural selection", () => {
  assert.equal(translate("es", "{count} destinations", { count: 4 }), "4 destinos");
  assert.equal(plural("en", 1, "{count} destination", "{count} destinations"), "1 destination");
  assert.equal(plural("es", 2, "{count} destination", "{count} destinations"), "2 destinos");
});

test("storage preference tolerates unavailable storage and persists supported locales", () => {
  const values = new Map();
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
  storeLocale(storage, "es");
  assert.equal(readStoredLocale(storage), "es");
  assert.equal(readStoredLocale(null), null);
  assert.doesNotThrow(() => storeLocale(null, "en"));
});

test("catalogs cover every English message and Spanish overrides are valid", () => {
  assert.deepEqual(Object.keys(MESSAGE_CATALOGS.en).sort(), MESSAGE_IDS.slice().sort());
  assert.deepEqual(Object.keys(MESSAGE_CATALOGS.es).sort(), MESSAGE_IDS.slice().sort());
  assert.deepEqual(Object.keys(english).sort(), MESSAGE_IDS.slice().sort());
  assert.deepEqual(Object.keys(spanish).sort(), Object.keys(english).sort());
  for (const [id, message] of Object.entries(spanish)) {
    assert.equal(typeof message, "string", `${id} must be a string`);
    assert.ok(id in english, `${id} must exist in English`);
  }
  assert.equal(translate("es", "Settings"), "Configuración");
});

test("catalogs do not repeat JSON keys", () => {
  for (const locale of ["en", "es"]) {
    const source = readFileSync(require.resolve(`../src/lib/messages/${locale}.json`), "utf8");
    const keys = [...source.matchAll(/^\s*"((?:\\.|[^"\\])*)"\s*:/gm)].map(([, raw]) =>
      JSON.parse(`"${raw}"`)
    );
    const seen = new Set();
    const duplicates = keys.filter((key) => {
      if (seen.has(key)) return true;
      seen.add(key);
      return false;
    });
    assert.deepEqual(duplicates, [], `${locale} catalog has duplicate keys`);
  }
});

test("maps stable backend error codes and HTTP fallbacks to the selected locale", () => {
  assert.equal(apiErrorMessage("es", "authentication_error", 401), "No tienes autorización. Vuelve a iniciar sesión.");
  assert.equal(apiErrorMessage("es", "invalid_credentials", 401), "El correo o la contraseña no son válidos");
  assert.equal(apiErrorMessage("es", undefined, 422), "Algunos valores no son válidos. Revisa el formulario e intenta de nuevo.");
  assert.equal(apiErrorMessage("en", undefined, 500), "An unexpected server error occurred. Try again later.");
});

test("localizes known system labels but preserves user-authored text", () => {
  assert.equal(localizedSystemText("es", "Campaign · scheduled"), "Campaña · programado");
  const authored = "Un mensaje escrito por una persona";
  assert.equal(localizedSystemText("es", authored), authored);
});

test("formats dates, times, and byte sizes with the selected locale", () => {
  const timestamp = "2025-01-02T03:04:00.000Z";
  const englishDate = formatDateTime(timestamp, "UTC", "en");
  const spanishDate = formatDateTime(timestamp, "UTC", "es");
  assert.notEqual(englishDate, spanishDate);
  assert.match(englishDate, /2025/);
  assert.match(spanishDate, /2025/);
  assert.equal(formatBytes(1536, "en"), "1.5 KB");
  assert.equal(formatBytes(1536, "es"), "1,5 KB");
});
