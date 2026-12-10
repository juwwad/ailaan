import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const hero = readFileSync(
  new URL("../components/Hero.js", import.meta.url),
  "utf8",
);

// The <header> sits inside the page <section>, so it is not a banner landmark,
// and without a <main> the only landmark left is the <nav>. A screen-reader
// user then has no "main content" region to jump to (#147).
test("the hero exposes exactly one main landmark", () => {
  assert.equal(hero.match(/<main[\s>]/g)?.length ?? 0, 1);
  assert.equal(hero.match(/<\/main>/g)?.length ?? 0, 1);
});

test("the main landmark wraps the content, not the header or nav", () => {
  const main = hero.indexOf("<main");
  assert.ok(main > hero.indexOf("<header"), "main must follow the header");
  assert.ok(main > hero.indexOf("<nav"), "main must not contain the nav");
  assert.ok(hero.indexOf("</main>") < hero.indexOf("</section>"));
});
