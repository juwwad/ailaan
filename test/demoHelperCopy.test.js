import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { DEMO_HELPER_COPY, demoHelperText } from "../lib/alerts.js";

const LANGS = ["en", "roman", "ps"];
const KINDS = ["loading", "idle", "play", "noSpeech"];

const hero = readFileSync(new URL("../components/Hero.js", import.meta.url), "utf8");

test("the demo helper copy is translated into every UI language (#161)", () => {
  for (const kind of KINDS) {
    for (const lang of LANGS) {
      const text = demoHelperText(kind, lang);
      assert.ok(text, `${kind}/${lang} must not be empty`);
      if (lang !== "en") {
        assert.notEqual(
          text,
          DEMO_HELPER_COPY[kind].en,
          `${kind}/${lang} must differ from the English copy`,
        );
      }
    }
  }
});

test("English remains the default for an unknown language or kind", () => {
  assert.equal(demoHelperText("loading", "xx"), DEMO_HELPER_COPY.loading.en);
  assert.equal(demoHelperText("wibble", "en"), DEMO_HELPER_COPY.loading.en);
  assert.equal(demoHelperText("constructor", "en"), DEMO_HELPER_COPY.loading.en);
});

test("Hero.js renders the demo helper copy through the translation table (#161)", () => {
  assert.match(hero, /demoHelperText\("loading", lang\)/);
  assert.match(hero, /demoHelperText\("idle", lang\)/);
  assert.match(hero, /demoHelperText\("play", lang\)/);
  // The three hardcoded English strings must be gone from the component.
  assert.doesNotMatch(hero, /Reading the river/);
  assert.doesNotMatch(hero, /Pick a district above, then press play/);
  assert.doesNotMatch(hero, /Works even if you can/);
});
