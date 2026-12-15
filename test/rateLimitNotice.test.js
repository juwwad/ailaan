import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

import {
  RATE_LIMIT_NOTICE,
  RETRY_COPY,
  UNAVAILABLE_NOTICE,
  alertSpeech,
  retryLabel,
} from "../lib/alerts.js";

const LANGS = ["en", "roman", "ps"];

test("a throttled request does not borrow the outage copy (#120)", () => {
  for (const lang of LANGS) {
    const spoken = alertSpeech("rate-limited", null, lang);
    assert.equal(spoken, RATE_LIMIT_NOTICE[lang]);
    assert.notEqual(spoken, UNAVAILABLE_NOTICE[lang]);
    assert.doesNotMatch(spoken, /could not reach|reach the warning service/i);
  }
});

test("every UI language defines a rate-limit notice", () => {
  for (const lang of LANGS) {
    assert.ok(RATE_LIMIT_NOTICE[lang], `missing ${lang}`);
    assert.ok(RATE_LIMIT_NOTICE[lang].trim().length > 0, `empty ${lang}`);
  }
});

test("the rate-limit notice still refuses to read as an all-clear", () => {
  assert.match(RATE_LIMIT_NOTICE.en, /not an all-clear/i);
  assert.match(RATE_LIMIT_NOTICE.roman, /aaram nishana na da/i);
  assert.match(RATE_LIMIT_NOTICE.ps, /آرامۍ/);
});

test("Roman Pashto stays ASCII", () => {
  // The Roman voice is an English voice, so non-ASCII characters are either
  // skipped or mispronounced as nothing.
  assert.match(RATE_LIMIT_NOTICE.roman, /^[\x20-\x7E]*$/);
});

test("an unknown language falls back to English rather than silence", () => {
  assert.equal(alertSpeech("rate-limited", null, "xx"), RATE_LIMIT_NOTICE.en);
});

test("idle state stays silent so the play button is not enabled early", () => {
  assert.equal(alertSpeech("idle", null, "en"), null);
  assert.equal(alertSpeech("loading", null, "en"), null);
});

// The spoken notice was translated but the on-screen one was hardcoded English,
// so a Pashto reader got the sentence that says nothing was read in English
// while the rest of the card was in their language (#146).
test("the on-screen throttle message renders the translated notice", () => {
  const hero = readFileSync(
    new URL("../components/Hero.js", import.meta.url),
    "utf8",
  );
  assert.match(hero, /RATE_LIMIT_NOTICE\[lang\]/);
  assert.doesNotMatch(hero, /Too many checks in a short time/);
});

test("every UI language defines a retry label, and it is used on both buttons", () => {
  for (const lang of LANGS) {
    assert.ok(retryLabel(lang)?.trim(), `missing ${lang}`);
  }
  assert.equal(retryLabel("xx"), RETRY_COPY.en);
  assert.match(RETRY_COPY.roman, /^[\x20-\x7E]*$/);

  const hero = readFileSync(
    new URL("../components/Hero.js", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(
    hero,
    /<RefreshCw size=\{12\} \/> (?:Retry|Try again)/,
    "both retry buttons must use the translated label",
  );
  assert.equal(hero.match(/\{retryLabel\(lang\)\}/g)?.length, 2);
});
