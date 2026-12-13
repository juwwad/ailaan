import assert from "node:assert/strict";
import test from "node:test";

import { readingDetail, readingLine, trendLabel } from "../lib/alerts.js";

const LANGS = ["en", "roman", "ps"];
const TRENDS = ["RISING", "STEADY", "FALLING"];

test("the reading line follows the selected UI language (#154)", () => {
  for (const lang of LANGS) {
    for (const trend of TRENDS) {
      const label = trendLabel(trend, lang);
      assert.ok(label, `${lang}/${trend} must have a label`);
      assert.notEqual(label, trend, `${lang}/${trend} must be translated`);
    }
    if (lang !== "en") {
      assert.notEqual(
        readingDetail("notRead", lang),
        "not read yet",
        `${lang} must translate "not read yet"`,
      );
    }
  }
});

test("English remains the default so existing callers are unchanged", () => {
  assert.equal(trendLabel("RISING"), "Rising");
  assert.equal(readingDetail("notRead"), "not read yet");
  assert.equal(readingLine({ river: "Kabul River" }, {}, "stale"), "Kabul River · out of date");
});

test("an unknown trend passes through unchanged, in every language", () => {
  for (const lang of LANGS) {
    assert.equal(trendLabel("WIBBLE", lang), "WIBBLE");
    assert.equal(trendLabel("constructor", lang), "constructor");
    assert.equal(trendLabel(null, lang), null);
  }
});

test("an unknown language falls back to English rather than blank text", () => {
  assert.equal(trendLabel("RISING", "xx"), "Rising");
  assert.equal(readingDetail("stale", "xx"), "out of date");
});

test("a live reading line uses the language of the trend word", () => {
  const content = { river: "Kabul River" };
  const body = { forecastTrend: "RISING", discharge: 452000 };

  assert.equal(readingLine(content, body, "live", "en"), "Kabul River · Rising");
  assert.equal(readingLine(content, body, "live", "roman"), "Kabul River · Lwaregi");
  assert.equal(readingLine(content, body, "live", "ps"), "Kabul River · لوړېږي");
  // A live reading must never show a discharge number, in any language.
  for (const lang of LANGS) {
    assert.doesNotMatch(readingLine(content, body, "live", lang), /452,000|cusecs/);
  }
});

test("a stale reading line is translated, never English", () => {
  const content = { river: "Kabul River" };
  assert.equal(readingLine(content, {}, "stale", "roman"), "Kabul River · Zorghar");
  assert.equal(readingLine(content, {}, "stale", "ps"), "Kabul River · پخواني");
});

test("Roman-Pashto reading-line words stay pure ASCII", () => {
  for (const trend of TRENDS) {
    assert.match(trendLabel(trend, "roman"), /^[\x20-\x7E]*$/, `${trend} ASCII`);
  }
  assert.match(readingDetail("stale", "roman"), /^[\x20-\x7E]*$/);
  assert.match(readingDetail("notRead", "roman"), /^[\x20-\x7E]*$/);
});

test("Pashto reading-line words use the Perso-Arabic script", () => {
  for (const trend of TRENDS) {
    assert.match(trendLabel(trend, "ps"), /[\u0600-\u06FF]/, `${trend} Pashto script`);
  }
  assert.match(readingDetail("stale", "ps"), /[\u0600-\u06FF]/);
  assert.match(readingDetail("notRead", "ps"), /[\u0600-\u06FF]/);
});
