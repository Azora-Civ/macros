# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A Minecraft bot for the CivMC server, written as jsMacros scripts (GraalJS, not Node). It runs
farms and other jobs in-game. There is no build, lint or test step locally: code is tested by the
user in-game, so describe what to check and expect them to report back (with the `version` setting
on `debug`, node failures print stack traces).

Releases: pushing to `main` (a release) or `beta` (a prerelease, `v1.2.0-beta.1`; installed by
users with the `version` setting on `beta` or `debug`) runs `.github/workflows/release.yml`, which zips the runtime files,
minifies every `.js` except `run.js` with terser (top-level names are NOT mangled, because scripts
share globals), and fails on `node --check`. `run.js` is what users paste into jsMacros: it
gets the updater from Azora's Discord bot (`macros/updater.js` in the `discord-bot` repo; a copy is kept
for when the API is off) and runs it. The updater signs in (it says a code in a CivMC group, which
Kira relays to Discord), installs the newest release in `config/jsMacros/.azora/bot/<version>/` and
starts its `main.js`. With `version` on `debug`, a dev checkout (`main.js` next to `run.js`) runs
as-is. A release replaces users' `run.js` with the new one (`core/update_run.js`), so a broken one
can't be fixed by a next release: keep it small (it must fit in a Discord message) and test it well.

## Hard rules

- **The bot is blind.** Never use `World.getBlock` or any other world/block reads: they are not
  allowed on the server. The bot only knows its own inventory, position and what the server sends
  (chat, scoreboard, open menus). Decide things by acting (e.g. "could I walk into it?").
  No exceptions, also not for testing off CivMC (so `mining.MineTimed`, which goes by /cti's
  replies, stops at its first deadline there).
- **Pick-block means a ray, not a block.** A pick-block hit only says the *first* block on the
  ray is that item; under lag often a closer one that came back. Never model a shape (a tree's
  height, shift, branches) from such samples: check each direction directly by mining until the
  ray is empty (`pick.Clear`), and bound every wait by something the bot knows (its position,
  its inventory). See `pick.Clear` in `lib/pick.js`.
- **Never depend on `old/`.** It holds the previous bot, kept only as inspiration; it is not
  shipped in releases and will be deleted.
- **Globals over requires.** The user wants simple code with full IDE type awareness. A global
  is made at runtime (`globalThis.x = require("./x")`) and declared for the editor with one line
  in `types/Global.d.ts` (`declare const x: typeof import("../lib/x")`), so its type follows the
  code. Otherwise rely on inference; add JSDoc only where it falls short. `jsconfig.json` sets
  up the editor (ES2022, no DOM, `old/` excluded).

## Architecture

- **Script key → service.** `main.js` (run by `run.js` on the key) measures press vs. 1 s hold.
  Hold: restart the service (force quit + reload code). Press: `Chat.say("/bot start")`; with
  `version` on `debug` and idle, restart first so edits apply. It registers/starts the jsMacros
  service `azora_bot` = `core/service.js` if needed. `main.js` and `run.js` stay in the root (old
  copies of `run.js` start `main.js` there); the rest of the bot's own files are in `core/`.
- **Service** (`core/service.js`) owns the one runner. It has no loop: it registers the `/bot`
  commands and ends; a job runs on the thread of the command that started it. Status for other
  scripts goes through GlobalVars (`core/signals.js`: "idle" / "running X" / "paused X").
  `/bot start` runs the farm the player stands in or near (`farms/_index.js`), or `core/debug.js`
  when `version` is `debug` and no farm is found.
- **GraalJS pitfall:** `core/service.js` runs as a script, so its top-level `const`s become globals
  for every module and shadow `globalThis` names (in TDZ until set). Never declare one named like
  a bot global (runner, service, the libraries).
- **Runner** (`core/runner.js`): a loop of 1-2 ms passes. Each pass runs `hooks`; once per
  client tick it ticks the root via `tick_node`, then `actions` (camera, movement keys, input
  commit, HUD); every pass it runs `fast_actions` (input presses/releases keys). So one `yield`
  is one tick. On end: halt, actions once more, then `cleanups`. Timing in nodes goes in ticks
  (`runner.ticks()`, `wait.Ticks`, `wait.until(done, ticks)`) for game things; `runner.time()`
  (ms, `wait.Millis`, `wait.until_ms`) only for clock things: chat replies, cooldowns, people.
  Both stop while paused.
  It `load()`s the files in `nodes/` in order (so their top-level declarations are globals),
  then `lib/_index.js` (libraries as globals, in dependency order), then `tasks/_index.js`.
- **Behaviour tree** (`nodes/`: `core`, `action`, `decorators`, `composites`, `behaviour`):
  Status SUCCESS/FAILURE/RUNNING. `ActionNode` runs a generator (each `yield` = one tick; throw = FAILURE, logged). Decorators take an optional child
  (`tick_child` throws if missing); `NestNode(a, b, c)` nests them (nulls skipped). Also
  Sequence/Selector and their Reactive variants, `DynamicNode`, `RepeatNode`, `InvertNode`,
  `BehaviourNode` (condition / proceed / goal / retry / repeat), `DebugNode`. Helpers: `resolve`
  (value or function), `ref(obj).field` (live getter), `node_depth()`. Any node that ticks
  another must use `tick_node(child)` so depth tracking works.
- **Libraries** (`lib/`): `input`, `look`, `move` decorators only state what they want each
  tick; an action applies it after the tick. Positions are `vec`/`vec.box`; directions are yaws
  (globals SOUTH, EAST, ...). `wait` (nodes, and `wait.ms` / `wait.until` for generators),
  `mining` (break times, `Mine`: one block for a given time, `MineTimed`: along a ray while each block breaks in a time window), `pick` (pick-block sampling, clearing rays of a block), `menu`,
  `inventory`, `item`, `citadel`, `world`, `progress` (`progress.set(done, total, task)`,
  nesting by node depth), `ui` (HUD lines, debug boxes), `debris` (where debris was found: saved by
  `/bot dig debris`, drawn by `/bot dig debris show`, which isn't a job but a Tick listener).
- **Commands** (`commands/`): one file per `/bot <name>` command, in a folder per group by what it
  does (`farm`, `dig`, `build`, `xp`, ...; `general` without a group), listed in `_index.js` as name → file, with `GROUPS`;
  `run(arg)` returning a node runs it as a job. **Farms** (`farms/`, a folder per location: `savanna`,
  `badlands`, `dark_forest`, ...): `{ name, area, tree }`;
  `farms.build` runs the tree inside `tasks.job` (stay joined, announce started/finished, eat,
  health/stuck guards, ask for help via `help.describe`, log out), so a tree is only the work.
  Farms in layers (lodestone elevators) are made with `farms/layered.js` (`layer(start)` written
  once, not how many layers there are); `/bot farm layered <mask>` runs several. Building helpers (bridge, pillar, place) are in `lib/build.js`.
  **Tasks** (`tasks/`): parameterised behaviours farms build on, in a folder by what they do
  (`jobs`, `storage`, `tools`, `mining`, `build`, `trees`, `crops`), listed in `_index.js` and
  `types/Global.d.ts`. Each of `commands/`, `farms/`, `tasks/` has a `template.js`.
  Trees: `tree_farm` walks a layer's grid (`trees/snake_grid.js`) and asks `trees/woods.js`
  what each wood needs; `tree_basic` chops one tree (`chop_straight`, `chop_acacia`,
  `chop_dark_oak`), replants it and drops the wood.
- **Config**: definitions in `core/config.js`, values in `config/jsMacros/.azora/config.json`
  via `lib/config.js`; set in-game with `/bot config`. Developer mode is `config.debug()` (`version` = `debug`).
