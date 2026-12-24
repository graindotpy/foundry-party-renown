import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { isRenownCommand } from "../scripts/command.mjs";

const manifest = JSON.parse(readFileSync(new URL("../module.json", import.meta.url)));

test("module.json keeps the installed id and has the Grainserver title and release URLs", () => {
  // The id must stay party-renown: worlds store this module's settings under it.
  assert.equal(manifest.id, "party-renown");
  assert.equal(manifest.title, "[Grainserver] Party Renown");
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
  for (const f of [...manifest.esmodules, ...(manifest.styles ?? [])]) assert.ok(existsSync(new URL(`../${f}`, import.meta.url)), f);
  assert.equal(manifest.url, "https://github.com/graindotpy/foundry-party-renown");
  assert.equal(manifest.manifest, "https://github.com/graindotpy/foundry-party-renown/releases/latest/download/module.json");
  assert.match(manifest.download, /\/party-renown\.zip$/);
});

test("module.json allows both Foundry v13 and v14", () => {
  // Every merge is offered to v13 and v14 worlds alike, so both must stay inside the range.
  assert.equal(manifest.compatibility.minimum, "13");
  assert.equal(manifest.compatibility.maximum, "14");
});

test("/renown is recognised as plain text (v13) and as rich text (v14)", () => {
  for (const m of ["/renown", " /Renown ", "<p>/renown</p>", "<p>/renown&nbsp;</p>", "<p>/renown</p>\n"]) assert.ok(isRenownCommand(m), m);
  for (const m of ["", undefined, "renown", "/renown now", "<p>/roll 1d20</p>", "<p>We gained /renown</p>"]) assert.ok(!isRenownCommand(m), String(m));
});

test("the script loads and registers its Foundry hooks", async () => {
  const once = [], on = [], settings = [];
  globalThis.Hooks = { once: (name) => once.push(name), on: (name) => on.push(name) };
  globalThis.game = { settings: { register: (ns, key) => settings.push(`${ns}.${key}`) } };
  globalThis.foundry = { applications: { api: { ApplicationV2: class {} } }, utils: {} };
  await import("../scripts/party-renown.mjs");
  assert.deepEqual(once.sort(), ["init","ready"].sort());
  assert.deepEqual(on.sort(), ["getSceneControlButtons","chatMessage"].sort());
});
