# [Grainserver] Party Renown

A small window for tracking the party's Renown with each faction, from 0 to 50.

- Foundry VTT v13 and v14 (one release serves both). Works with any game system.

## Use

Open it from the **Party Renown** button (flag icon) in the token controls on the left toolbar, or type `/renown` in chat.

- The GM can add factions, rename them, change scores (0 to 50) and remove them.
- Players see a read-only view.
- **Show to players** opens the window on every connected player's screen.

The data lives in one hidden world setting (`party-renown.factions`); nothing else in the world is changed.

## Install

In Foundry's **Add-on Modules → Install Module**, paste this manifest URL:

```
https://github.com/graindotpy/foundry-party-renown/releases/latest/download/module.json
```

If the module is already installed by hand (as `party-renown`), installing from the manifest replaces it and keeps
your world's settings, because the module id is the same.

## Releases

Every merge to `main` publishes a GitHub release (`.github/workflows/release.yml`), so Foundry's
**Check for updates** picks it up. The version is MAJOR.MINOR from `module.json` plus the workflow run
number, so it always goes up. Bump MAJOR.MINOR in `module.json` by hand when you want to.

## Develop

```
npm test
```

`npm run live` checks the module in a real Foundry (v13 or v14, whichever the test instance runs), as a GM and as a
player. It uses FoundryKeeper's `fk-live` tool on Adam-PC; see the notes at the top of `tests/live/run-live.mjs`.
