import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pickVoice, speechLang, speechSupported } from "../lib/alerts.js";

test("speechLang falls back to Urdu for Pashto and English otherwise", () => {
  assert.equal(speechLang("ps"), "ur-PK");
  assert.equal(speechLang("en"), "en-US");
  assert.equal(speechLang("roman"), "en-US");
});

test("pickVoice prefers an exact locale match", () => {
  const voices = [
    { name: "A", lang: "en-GB" },
    { name: "B", lang: "en-US" },
  ];
  assert.equal(pickVoice(voices, "en-US").name, "B");
});

test("pickVoice accepts underscore locales and same-language fallback", () => {
  const voices = [{ name: "A", lang: "en_GB" }];
  assert.equal(pickVoice(voices, "en-US").name, "A");
});

test("pickVoice returns null when nothing matches", () => {
  const voices = [{ name: "A", lang: "fr-FR" }];
  assert.equal(pickVoice(voices, "ur-PK"), null);
  assert.equal(pickVoice([], "ur-PK"), null);
  assert.equal(pickVoice(undefined, "ur-PK"), null);
});

test("pickVoice matches the Urdu voice used for Pashto", () => {
  const voices = [
    { name: "Hindi", lang: "hi-IN" },
    { name: "Urdu", lang: "ur-PK" },
  ];
  assert.equal(pickVoice(voices, "ur-PK").name, "Urdu");
});

test("speechSupported only accepts a window that can actually speak", () => {
  assert.equal(speechSupported({ speechSynthesis: { speak() {} } }), true);
  // "speechSynthesis" in window is true here, but pressing play would throw:
  // the capability check must look at the method, not the property (#164).
  assert.equal(speechSupported({ speechSynthesis: {} }), false);
  assert.equal(speechSupported({}), false);
  assert.equal(speechSupported(null), false);
  assert.equal(speechSupported(undefined), false);
});

test("the play control is disabled and explained when the browser cannot speak (#164)", () => {
  const hero = readFileSync(new URL("../components/Hero.js", import.meta.url), "utf8");
  // Capability is detected on the client, not assumed from the presence of text.
  assert.match(hero, /const canSpeak = useSyncExternalStore\(/);
  assert.match(hero, /\(\) => speechSupported\(window\)/);
  assert.match(hero, /const speakable = hasSpeechText && canSpeak;/);
  // The hint beside the disabled button says why there is no audio, in the
  // selected language, and is wired to the button as its description.
  assert.match(hero, /demoHelperText\("noSpeech", lang\)/);
  assert.match(hero, /aria-describedby=\{canSpeak \? undefined : "audio-unavailable"\}/);
});
