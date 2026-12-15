import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const hero = readFileSync(new URL("../components/Hero.js", import.meta.url), "utf8");

// `selected` updates the moment a chip is tapped, but the fetch is debounced by
// 550 ms. If the previous district's reading survives that window, the card
// renders the new district's name over the old district's alert and reading
// line — one area's warning under another area's heading (#150).
test("switching districts clears the previous reading before the debounce (#150)", () => {
  const start = hero.indexOf("const checkStatus = useCallback(");
  assert.ok(start !== -1, "expected checkStatus in Hero.js");
  const end = hero.indexOf("const speak =", start);
  assert.ok(end > start, "expected the end of checkStatus");

  const body = hero.slice(start, end);
  const clear = body.indexOf('status: "loading"');
  const debounce = body.indexOf("setTimeout(() => load(key), 550)");

  assert.ok(clear !== -1, "checkStatus must reset the reading to loading");
  assert.ok(debounce !== -1, "expected the debounced load in checkStatus");
  assert.ok(
    clear < debounce,
    "the reading must be cleared before the debounced load is scheduled",
  );
});
