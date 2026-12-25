import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { SUBSCRIBE_COPY } from "../lib/alerts.js";

const hero = readFileSync(new URL("../components/Hero.js", import.meta.url), "utf8");

test("the hero does not claim WhatsApp delivery that is not implemented (#175)", () => {
  assert.doesNotMatch(hero, /Delivered on WhatsApp/i);
  assert.match(hero, /WhatsApp sign-up coming soon/);
});

test("the hero's WhatsApp wording matches the subscribe form's demo disclosure (#175)", () => {
  // The only WhatsApp feature is the demo form; if it ever starts sending, the
  // "coming soon" claim has to be revisited together with this copy.
  assert.match(SUBSCRIBE_COPY.en.demo, /does not send anything yet/);
});
