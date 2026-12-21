import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  LANGUAGE_STORAGE_KEY,
  LANGUAGES,
  resolveLanguage,
} from "../lib/alerts.js";

const hero = readFileSync(
  new URL("../components/Hero.js", import.meta.url),
  "utf8",
);

test("a stored language is restored as-is", () => {
  for (const { key } of LANGUAGES) {
    assert.equal(resolveLanguage(key), key);
  }
});

test("an unusable stored value falls back to English", () => {
  // A corrupted entry, a language that no longer exists, and the inherited
  // Object.prototype keys that plain property reads would resolve must all
  // degrade to English instead of rendering a card with no labels.
  for (const stored of [
    null,
    undefined,
    "",
    "fr",
    "EN",
    "constructor",
    "toString",
    "hasOwnProperty",
    '{"key":"ps"}',
  ]) {
    assert.equal(resolveLanguage(stored), "en", `stored ${JSON.stringify(stored)}`);
  }
});

test("the storage key is a stable, namespaced string", () => {
  assert.equal(LANGUAGE_STORAGE_KEY, "ailaan.lang");
});

// The preference is only useful if the card both reads it back and writes it.
test("the hero restores the stored language and remembers the chosen one", () => {
  assert.match(hero, /localStorage\.getItem\(LANGUAGE_STORAGE_KEY\)/);
  assert.match(hero, /localStorage\.setItem\(LANGUAGE_STORAGE_KEY,\s*key\)/);
});

// Restoring in the useState initialiser would render Pashto on the client and
// English in the server HTML — a hydration mismatch. The read belongs in an
// effect, which only runs in the browser.
test("the hero does not read storage while rendering (#168)", () => {
  assert.doesNotMatch(hero, /useState\(\s*\(\)\s*=>\s*resolveLanguage/);
});

// The restore path is the `useSyncExternalStore` snapshot; a leftover effect
// called an undeclared `setLang` and threw a ReferenceError that a broad catch
// swallowed (#171).
test("the hero restores the stored language without an undeclared setter (#171)", () => {
  assert.match(hero, /useSyncExternalStore\(/);
  assert.doesNotMatch(hero, /\bsetLang\s*\(/);
});
