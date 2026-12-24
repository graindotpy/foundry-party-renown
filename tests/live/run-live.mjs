/**
 * Live test of [Grainserver] Party Renown on a private Foundry instance managed by FoundryKeeper's fk-live tool
 * (Adam-PC: ~/Documents/FoundryKeeper/live-test). Needs no LegendKeeper access. Works on Foundry v13 and v14: it
 * tests whichever version the instance runs, and prints it.
 *
 *   node tests/live/run-live.mjs [instance=pr1]
 *
 * Creates the instance on first use (a copy of the test world, with the FoundryKeeper module removed so nothing
 * talks to LegendKeeper), links this checkout in as the party-renown module, holds the instance's test lock, runs
 * the checks in a headless Chrome as a GM and as a player (a "PR Player" user it adds and removes), then stops the
 * server again.
 *
 * Env: FK_LIVE_HOME, FOUNDRY_USER (default claude2), HEADED=1, KEEP_UP=1 (leave the server running),
 *      SHOTS (screenshot folder, default <FK_LIVE_HOME>/party-renown-shots).
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync, lstatSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const MODULE_DIR = resolve(HERE, "../..");
const HOME = resolve(process.env.FK_LIVE_HOME ?? join(homedir(), "Documents/FoundryKeeper/live-test"));
const FK = join(HOME, "repo/tools/live/fk-live.mjs");
const NAME = process.argv[2] ?? "pr1";
const INST = join(HOME, "instances", NAME);
const SHOTS = resolve(process.env.SHOTS ?? join(HOME, "party-renown-shots"));
const USER = process.env.FOUNDRY_USER ?? "claude2";
const PLAYER = "PR Player";
const MOD = "party-renown";
const win = process.platform === "win32";

const fk = (...args) => {
  const r = spawnSync(process.execPath, [FK, ...args], { stdio: "inherit", env: process.env });
  if (r.status !== 0) throw new Error(`fk-live ${args.join(" ")} failed (${r.status})`);
};
function link(target, at) {
  try { if (lstatSync(at)) rmSync(at, { recursive: false, force: true }); } catch {}
  symlinkSync(resolve(target), at, win ? "junction" : "dir");
}

// 1. Instance: create once, swap FoundryKeeper out for this module.
if (!existsSync(join(INST, "instance.json"))) fk("init", NAME);
const fkLink = join(INST, "Data/modules/foundrykeeper");
try { if (lstatSync(fkLink)) rmSync(fkLink, { recursive: false, force: true }); } catch {}
link(MODULE_DIR, join(INST, "Data/modules", MOD));
const URL_ = `http://127.0.0.1:${JSON.parse(readFileSync(join(INST, "instance.json"), "utf8")).port}`;

// 2. Lock (same format as fk-live, so `fk-live down` and the idle timer respect it).
const lockFile = join(INST, "test.lock");
const lockText = () => `party renown live test pid ${process.pid} ${new Date().toISOString()}\n`;
try { writeFileSync(lockFile, lockText(), { flag: "wx" }); }
catch (e) {
  if (e.code !== "EEXIST") throw e;
  const pid = Number(/pid (\d+)/.exec(readFileSync(lockFile, "utf8"))?.[1]);
  let alive = false; try { process.kill(pid, 0); alive = true; } catch {}
  if (alive) { console.error(`instance ${NAME} is in use: ${readFileSync(lockFile, "utf8")}`); process.exit(1); }
  writeFileSync(lockFile, lockText());
}
let cleaned = false;
const cleanUp = () => {
  if (cleaned) return; cleaned = true;
  rmSync(lockFile, { force: true });
  if (process.env.KEEP_UP) { console.log("KEEP_UP set: server left running (stop with fk-live down)"); return; }
  try { fk("stop", NAME); } catch (e) { console.error(e.message); }
  try { fk("down"); } catch (e) { console.error(e.message); }
};
process.on("exit", cleanUp);
process.on("SIGINT", () => process.exit(130));

// 3. Run.
const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok: !!ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  ${detail}` : ""}`);
};

let browser;
try {
  fk("start", NAME);
  mkdirSync(SHOTS, { recursive: true });
  const { chromium } = await import(pathToFileURL(join(HOME, "node_modules/playwright-core/index.mjs")).href);
  browser = await chromium.launch({ channel: "chrome", headless: !process.env.HEADED,
    args: ["--enable-gpu", "--ignore-gpu-blocklist"] });
  const errors = [];
  const watch = (page, who) => {
    page.on("pageerror", e => errors.push(`[${who}] ${e.stack ?? e}`));
    page.on("console", m => {
      if (/party-renown/i.test(m.text()) && (m.type() === "error" || /deprecat/i.test(m.text()))) errors.push(`[${who}] ${m.text()}`);
    });
  };
  const newPage = async who => {
    const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
    const page = await ctx.newPage();
    watch(page, who);
    return page;
  };
  const login = async (page, user) => {
    await page.goto(`${URL_}/join`);
    await page.selectOption('select[name="userid"]', { label: user });
    await page.click('button[name="join"]');
    await page.waitForFunction(() => window.game?.ready === true, null, { timeout: 120000 });
  };

  const gm = await newPage("gm");
  await login(gm, USER);
  const needsReload = await gm.evaluate(async MOD => {
    const conf = foundry.utils.deepClone(game.settings.get("core", "moduleConfiguration"));
    if (conf[MOD] === true && !conf.foundrykeeper) return false;
    await game.settings.set("core", "moduleConfiguration", { ...conf, [MOD]: true, foundrykeeper: false });
    return true;
  }, MOD);
  if (needsReload) { await gm.waitForTimeout(1000); await login(gm, USER); }

  const versions = await gm.evaluate(MOD => {
    const gl = document.createElement("canvas").getContext("webgl2");
    const info = gl?.getExtension("WEBGL_debug_renderer_info");
    return { foundry: game.version, system: `${game.system.id} ${game.system.version}`, active: game.modules.get(MOD)?.active,
      api: !!game.modules.get(MOD)?.api, title: game.modules.get(MOD)?.title, gpu: info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL) };
  }, MOD);
  console.log("versions", JSON.stringify(versions));
  check("module active with API", versions.active && versions.api);
  check("title has the [Grainserver] prefix", versions.title === "[Grainserver] Party Renown", versions.title);

  // Fixtures: no factions, a player user, and a scene so the token controls are there.
  await gm.evaluate(async ({ MOD, PLAYER }) => {
    await game.settings.set(MOD, "factions", []);
    for (const u of game.users.filter(u => u.name === PLAYER)) await u.delete();
    await User.create({ name: PLAYER, role: CONST.USER_ROLES.PLAYER });
    for (const s of game.scenes.filter(s => s.name === "Party Renown Test")) await s.delete();
    const scene = await Scene.create({ name: "Party Renown Test", width: 1000, height: 1000 });
    await scene.activate();
  }, { MOD, PLAYER });
  await gm.waitForFunction(() => canvas.ready && canvas.scene?.name === "Party Renown Test", null, { timeout: 30000 });
  const player = await newPage("player");
  await login(player, PLAYER);
  await player.waitForFunction(() => canvas.ready, null, { timeout: 30000 });

  const APP = "#party-renown";
  const scores = page => page.evaluate(MOD => game.settings.get(MOD, "factions").map(f => [f.name, f.score]), MOD);
  const waitScores = async (page, want) => {
    const ok = await page.waitForFunction(({ MOD, want }) =>
      JSON.stringify(game.settings.get(MOD, "factions").map(f => [f.name, f.score])) === want,
    { MOD, want: JSON.stringify(want) }, { timeout: 5000 }).then(() => true, () => false);
    return { ok, detail: JSON.stringify(await scores(page)) };
  };
  const visible = (page, sel) => page.waitForSelector(sel, { state: "visible", timeout: 5000 }).then(() => true, () => false);
  const close = async page => {
    await page.evaluate(() => foundry.applications.instances.get("party-renown")?.close());
    await page.waitForSelector(APP, { state: "detached", timeout: 5000 });
  };

  // Opening it: the toolbar button and /renown typed into the real chat box, as GM and as player.
  const byButton = async page => {
    await page.click('#scene-controls [data-control="tokens"]');
    await page.click(`#scene-controls [data-tool="${MOD}"]`);
    return visible(page, APP);
  };
  const byChat = async (page, text) => {
    await page.evaluate(() => { ui.sidebar.expand(); ui.sidebar.changeTab("chat", "primary"); });
    await page.waitForTimeout(600);
    await page.click("#chat-message");
    await page.keyboard.type(text);
    await page.keyboard.press("Enter");
  };
  for (const [who, page] of [["GM", gm], ["player", player]]) {
    check(`${who}: the token toolbar button opens the tracker`, await byButton(page));
    await close(page);
    const before = await page.evaluate(() => game.messages.size);
    await byChat(page, "/renown");
    const opened = await visible(page, APP);
    const after = await page.evaluate(() => ({ n: game.messages.size,
      left: (document.querySelector("#chat-message")?.value ?? document.querySelector("#chat-message")?.textContent ?? "").replace(/<[^>]*>/g, "").trim(),
      warned: [...document.querySelectorAll("#notifications .error, #notifications .warning")].map(e => e.textContent.trim()) }));
    check(`${who}: typing /renown in chat opens it, posts no message and gives no error`,
      opened && after.n === before && !after.warned.some(t => /renown|command/i.test(t)), JSON.stringify(after));
    check(`${who}: the chat box is empty again after /renown`, after.left === "", JSON.stringify(after.left));
  }
  await byChat(gm, "hello renown");
  const said = await gm.waitForFunction(() => game.messages.contents.at(-1)?.content.includes("hello renown"), null, { timeout: 5000 }).then(() => true, () => false);
  check("ordinary chat still goes through", said);
  check("GM sees the empty note and the buttons", await gm.evaluate(APP => {
    const el = document.querySelector(APP);
    return !!el.querySelector(".empty") && !!el.querySelector('[data-action="add"]') && !!el.querySelector('[data-action="show"]');
  }, APP));

  // Editing as the GM.
  await gm.click(`${APP} [data-action="add"]`);
  let r = await waitScores(gm, [["New faction", 0]]);
  check("Add faction adds one at 0", r.ok, r.detail);
  await gm.fill(`${APP} input.name`, "Ebon <b>Blade</b>");
  await gm.keyboard.press("Tab");
  r = await waitScores(gm, [["Ebon <b>Blade</b>", 0]]);
  check("renaming saves", r.ok, r.detail);
  const setScore = async v => { await gm.fill(`${APP} input.score`, String(v)); await gm.keyboard.press("Enter"); };
  await setScore(20);
  r = await waitScores(gm, [["Ebon <b>Blade</b>", 20]]);
  check("typing a score saves", r.ok, r.detail);
  await gm.click(`${APP} [data-delta="1"]`);
  r = await waitScores(gm, [["Ebon <b>Blade</b>", 21]]);
  check("+ adds one", r.ok, r.detail);
  await gm.click(`${APP} [data-delta="-1"]`);
  r = await waitScores(gm, [["Ebon <b>Blade</b>", 20]]);
  check("- takes one off", r.ok, r.detail);
  await setScore(99);
  r = await waitScores(gm, [["Ebon <b>Blade</b>", 50]]);
  check("a score over 50 is held at 50", r.ok, r.detail);
  await setScore(-5);
  r = await waitScores(gm, [["Ebon <b>Blade</b>", 0]]);
  check("a score under 0 is held at 0", r.ok, r.detail);
  await setScore(30);
  await waitScores(gm, [["Ebon <b>Blade</b>", 30]]);

  // The player's view: live, read-only, and opened by the GM.
  const view = page => page.evaluate(APP => {
    const el = document.querySelector(APP);
    return el && { text: el.querySelector(".factions")?.innerText, inputs: el.querySelectorAll("input").length,
      actions: el.querySelectorAll(".window-content [data-action]").length, bold: el.querySelectorAll(".faction b").length,
      fill: el.querySelector(".fill")?.style.width, bar: Math.round(el.querySelector(".bar")?.getBoundingClientRect().height ?? 0) };
  }, APP);
  await player.waitForFunction(APP => document.querySelector(`${APP} .fill`)?.style.width === "60%", APP, { timeout: 5000 }).catch(() => {});
  const pv = await view(player);
  check("the player's open window follows the GM's changes", pv?.fill === "60%" && /30 \/ 50/.test(pv.text), JSON.stringify(pv));
  check("the player's view has nothing to edit", pv?.inputs === 0 && pv.actions === 0, JSON.stringify(pv));
  check("HTML in a faction name is shown as text", pv?.bold === 0 && pv.text.includes("Ebon <b>Blade</b>"), pv?.text);
  await close(player);
  await gm.click(`${APP} [data-action="show"]`);
  check("Show to players opens it on the player's screen", await visible(player, APP));
  await gm.waitForTimeout(500);
  await gm.screenshot({ path: join(SHOTS, `v${versions.foundry}-gm.png`) });
  await player.screenshot({ path: join(SHOTS, `v${versions.foundry}-player.png`) });

  // Removing asks first.
  await gm.click(`${APP} [data-action="remove"]`);
  check("Remove asks first", await visible(gm, 'dialog button[data-action="no"]'));
  await gm.click('dialog button[data-action="no"]');
  await gm.waitForTimeout(500);
  check("answering No keeps the faction", (await scores(gm)).length === 1);

  // Foundry v14 can pop any window out into its own browser window.
  if (await gm.evaluate(() => typeof foundry.applications.instances.get("party-renown").detachWindow === "function")) {
    const popped = gm.context().waitForEvent("page", { timeout: 10000 });
    await gm.evaluate(() => { foundry.applications.instances.get("party-renown").detachWindow(); });
    const pop = await popped;
    watch(pop, "popout");
    check("popped out: the tracker is in its own window", await visible(pop, `${APP} .faction`));
    await pop.click(`${APP} [data-delta="1"]`);
    r = await waitScores(gm, [["Ebon <b>Blade</b>", 31]]);
    check("popped out: + still adds one", r.ok, r.detail);
    await pop.waitForFunction(APP => document.querySelector(`${APP} input.score`)?.value === "31", APP, { timeout: 5000 }).catch(() => {});
    check("popped out: the window redraws in place", await pop.evaluate(APP => document.querySelector(`${APP} input.score`)?.value === "31", APP));
    await pop.fill(`${APP} input.score`, "40");
    await pop.keyboard.press("Enter");
    r = await waitScores(gm, [["Ebon <b>Blade</b>", 40]]);
    check("popped out: typing a score saves", r.ok, r.detail);
    await pop.screenshot({ path: join(SHOTS, `v${versions.foundry}-popped-out.png`) });
    await pop.click(`${APP} [data-action="remove"]`);
    check("popped out: Remove asks in the same window", await visible(pop, 'dialog button[data-action="yes"]'));
    await pop.click('dialog button[data-action="yes"]');
  } else {
    console.log("SKIP  pop-out checks (Foundry v14 only)");
    await gm.click(`${APP} [data-action="remove"]`);
    await gm.click('dialog button[data-action="yes"]');
  }
  r = await waitScores(gm, []);
  check("answering Yes removes the faction", r.ok, r.detail);

  check("no page errors or deprecation warnings from the module", errors.length === 0, errors.join("\n"));

  await player.evaluate(() => game.logOut()).catch(() => {});
  await gm.evaluate(async ({ MOD, PLAYER }) => {
    await game.settings.set(MOD, "factions", []);
    for (const s of game.scenes.filter(s => s.name === "Party Renown Test")) await s.delete();
    for (const u of game.users.filter(u => u.name === PLAYER)) await u.delete();
    for (const m of game.messages.filter(m => m.content.includes("hello renown"))) await m.delete();
  }, { MOD, PLAYER });
  await gm.evaluate(() => game.logOut()).catch(() => {});
} catch (e) {
  console.error(e);
  check("run completed", false, e.message);
} finally {
  await browser?.close();
}

const failed = results.filter(r => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed. Screenshots: ${SHOTS}`);
process.exitCode = failed.length ? 1 : 0;
