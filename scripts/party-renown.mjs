/**
 * Party Renown (Foundry v13 and v14)
 * Tracks the party's Renown with each faction, from 0 to 50, in a small window.
 * - Open it from the "Party Renown" button in the token controls (left toolbar), or type /renown in chat.
 * - The GM can add factions, rename them, change scores and remove them. Players see a read-only view.
 * - "Show to players" pops the window open on every connected player's screen.
 * Data is a single world setting; nothing else in the world is changed.
 */
import { isRenownCommand } from "./command.mjs";

const MOD = "party-renown";
const MAX = 50;
const SOCKET = `module.${MOD}`;
const { ApplicationV2 } = foundry.applications.api;

const clamp = (n) => Math.max(0, Math.min(MAX, Math.round(Number(n) || 0)));
const esc = (s) => foundry.utils.escapeHTML(String(s ?? ""));
const getFactions = () => foundry.utils.deepClone(game.settings.get(MOD, "factions") ?? []);
async function saveFactions(list) {
  if (!game.user.isGM) return;
  await game.settings.set(MOD, "factions", list.map((f) => ({ id: f.id, name: String(f.name ?? "").trim() || "Unnamed faction", score: clamp(f.score) })));
}

class RenownTracker extends ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: "party-renown",
    classes: ["party-renown"],
    window: { title: "Party Renown", icon: "fa-solid fa-flag", resizable: true },
    position: { width: 420, height: "auto" },
    actions: {
      add: RenownTracker.#onAdd,
      remove: RenownTracker.#onRemove,
      step: RenownTracker.#onStep,
      show: RenownTracker.#onShow,
    },
  };

  async _renderHTML() {
    const gm = game.user.isGM;
    const factions = getFactions();
    const rows = factions.map((f) => {
      const pct = (clamp(f.score) / MAX) * 100;
      const ticks = [10, 20, 30, 40].map((t) => `<span class="tick" style="left:${(t / MAX) * 100}%"></span>`).join("");
      const name = gm
        ? `<input type="text" class="name" data-id="${f.id}" value="${esc(f.name)}" placeholder="Faction name">`
        : `<span class="name">${esc(f.name)}</span>`;
      const score = gm
        ? `<button type="button" data-action="step" data-id="${f.id}" data-delta="-1" title="-1">&minus;</button>
           <input type="number" class="score" data-id="${f.id}" min="0" max="${MAX}" value="${clamp(f.score)}">
           <button type="button" data-action="step" data-id="${f.id}" data-delta="1" title="+1">+</button>
           <button type="button" class="remove" data-action="remove" data-id="${f.id}" title="Remove faction"><i class="fa-solid fa-trash"></i></button>`
        : `<span class="score-text">${clamp(f.score)} / ${MAX}</span>`;
      return `<li class="faction">
        <div class="head">${name}<div class="controls">${score}</div></div>
        <div class="bar" title="${clamp(f.score)} / ${MAX}"><div class="fill" style="width:${pct}%"></div>${ticks}
          <span class="label">${clamp(f.score)} / ${MAX}</span></div>
      </li>`;
    }).join("");
    const empty = factions.length ? "" : `<p class="empty">${gm ? "No factions yet. Add one below." : "No factions are being tracked yet."}</p>`;
    const footer = gm
      ? `<footer><button type="button" data-action="add"><i class="fa-solid fa-plus"></i> Add faction</button>
         <button type="button" data-action="show"><i class="fa-solid fa-eye"></i> Show to players</button></footer>`
      : "";
    const div = document.createElement("div");
    div.innerHTML = `${empty}<ul class="factions">${rows}</ul>${footer}`;
    return div;
  }

  _replaceHTML(result, content) {
    content.replaceChildren(result);
    if (!game.user.isGM) return;
    // Save name and score edits when a field loses focus or Enter is pressed.
    content.querySelectorAll("input.name, input.score").forEach((input) => {
      input.addEventListener("change", async (ev) => {
        const list = getFactions();
        const f = list.find((x) => x.id === ev.currentTarget.dataset.id);
        if (!f) return;
        if (ev.currentTarget.classList.contains("name")) f.name = ev.currentTarget.value;
        else f.score = ev.currentTarget.value;
        await saveFactions(list);
      });
    });
  }

  static async #onAdd() {
    const list = getFactions();
    list.push({ id: foundry.utils.randomID(), name: "New faction", score: 0 });
    await saveFactions(list);
  }

  static async #onRemove(event, target) {
    const list = getFactions();
    const f = list.find((x) => x.id === target.dataset.id);
    if (!f) return;
    // Foundry v14: when the tracker is popped out into its own browser window, ask there and not in the main window.
    const windowId = this.window?.windowId;
    const ok = await foundry.applications.api.DialogV2.confirm({
      window: { title: "Remove faction" },
      content: `<p>Remove <strong>${esc(f.name)}</strong> (${clamp(f.score)} Renown) from the tracker?</p>`,
      ...(windowId ? { renderOptions: { window: { windowId } } } : {}),
    });
    if (ok) await saveFactions(list.filter((x) => x.id !== f.id));
  }

  static async #onStep(event, target) {
    const list = getFactions();
    const f = list.find((x) => x.id === target.dataset.id);
    if (!f) return;
    f.score = clamp(f.score + Number(target.dataset.delta));
    await saveFactions(list);
  }

  static #onShow() {
    game.socket.emit(SOCKET, { action: "open" });
    ui.notifications.info("Party Renown opened for the players.");
  }
}

let app = null;
function openTracker() {
  app ??= new RenownTracker();
  app.render({ force: true });
}

Hooks.once("init", () => {
  game.settings.register(MOD, "factions", {
    scope: "world", config: false, type: Array, default: [],
    onChange: () => { if (app?.rendered) app.render(); },
  });
});

Hooks.once("ready", () => {
  game.socket.on(SOCKET, (data) => { if (data?.action === "open") openTracker(); });
  game.modules.get(MOD).api = { open: openTracker };
});

// Button in the token controls on the left toolbar.
Hooks.on("getSceneControlButtons", (controls) => {
  const tool = { name: MOD, title: "Party Renown", icon: "fa-solid fa-flag", button: true, visible: true, order: 99,
    onChange: () => openTracker() };
  if (Array.isArray(controls)) {
    const tokens = controls.find((c) => c.name === "token" || c.name === "tokens");
    tokens?.tools?.push({ ...tool, onClick: () => openTracker() });
  } else {
    const tokens = controls.tokens ?? controls.token;
    if (tokens?.tools) tokens.tools[MOD] = tool;
  }
});

// Typing /renown in chat opens it too.
Hooks.on("chatMessage", (log, message) => {
  if (!isRenownCommand(message)) return;
  openTracker();
  return false;
});
