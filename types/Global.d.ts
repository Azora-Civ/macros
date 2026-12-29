/*
 * The bot's globals, for the editor. Each one takes its type from the module that makes it, so
 * members, docs and return types follow the code: only add a line here when adding a global.
 *
 * Not listed: nodes/ and core/service.js are plain scripts, so their top-level names are already
 * global to the editor, as they are at runtime.
 */

// libraries: lib/_index.js
declare const vec: typeof import("../lib/vector")
declare const direction: typeof import("../lib/direction")
declare const wait: typeof import("../lib/wait")
declare const config: typeof import("../lib/config")
declare const logger: typeof import("../lib/logger")
declare const input: typeof import("../lib/input")
declare const move: typeof import("../lib/move")
declare const look: typeof import("../lib/look")
declare const item: typeof import("../lib/item")
declare const mining: typeof import("../lib/mining")
declare const menu: typeof import("../lib/menu")
declare const inventory: typeof import("../lib/inventory")
declare const pick: typeof import("../lib/pick")
declare const world: typeof import("../lib/world")
declare const citadel: typeof import("../lib/citadel")
declare const progress: typeof import("../lib/progress")
declare const ui: typeof import("../lib/ui")
declare const help: typeof import("../lib/help")
declare const build: typeof import("../lib/build")
declare const debris: typeof import("../lib/debris")

// tasks: tasks/_index.js
declare const tasks: {
    deposit: typeof import("../tasks/storage/deposit")
    deposit_wall: typeof import("../tasks/storage/deposit_wall")
    tree_farm: typeof import("../tasks/trees/tree_farm")
    tree_basic: typeof import("../tasks/trees/tree_basic")
    chop_straight: typeof import("../tasks/trees/chop_straight")
    chop_acacia: typeof import("../tasks/trees/chop_acacia")
    chop_dark_oak: typeof import("../tasks/trees/chop_dark_oak")
    plant_square: typeof import("../tasks/crops/plant_square")
    withdraw: typeof import("../tasks/storage/withdraw")
    job: typeof import("../tasks/jobs/job")
    watch_for: typeof import("../tasks/jobs/watch_for")
    xp_up: typeof import("../tasks/tools/xp_up")
    enchant_all: typeof import("../tasks/tools/enchant_all")
    walk: typeof import("../tasks/jobs/walk")
    debris_tunnel: typeof import("../tasks/mining/debris_tunnel")
    quarry: typeof import("../tasks/mining/quarry")
    build_box: typeof import("../tasks/build/box")
    build_tree_farm_layer: typeof import("../tasks/build/tree_farm_layer")
    build_melon_bed: typeof import("../tasks/build/melon_bed")
    build_crop_layer: typeof import("../tasks/build/crop_layer")
    build_berry_layer: typeof import("../tasks/build/berry_layer")
    build_water_catchment: typeof import("../tasks/build/water_catchment")
}

// core/runner.js
declare const runner: typeof import("../core/runner")

// directions: lib/direction.js
declare const SOUTH: typeof direction.SOUTH
declare const SOUTHWEST: typeof direction.SOUTHWEST
declare const WEST: typeof direction.WEST
declare const NORTHWEST: typeof direction.NORTHWEST
declare const NORTH: typeof direction.NORTH
declare const NORTHEAST: typeof direction.NORTHEAST
declare const EAST: typeof direction.EAST
declare const SOUTHEAST: typeof direction.SOUTHEAST

// keys: lib/input.js
declare const FORWARD: "key.forward"
declare const BACKWARD: "key.back"
declare const LEFT: "key.left"
declare const RIGHT: "key.right"
declare const JUMP: "key.jump"
declare const SNEAK: "key.sneak"
declare const SPRINT: "key.sprint"
declare const ATTACK: "key.attack"
declare const USE: "key.use"
declare const PICK: "key.pickItem"
