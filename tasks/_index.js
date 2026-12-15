/*
 * Tasks: bigger behaviours built from the libraries, with parameters, e.g. a kind of farm. A
 * farm (../farms) picks a task and fills in the parameters; one task can serve many farms.
 *
 * A task is a function that takes an options object and returns a node:
 *
 *   tasks.deposit(vec(100, 65, -41), item("log"))
 *
 * They're all on the global `tasks`, loaded by core/runner.js after the libraries (so tasks can use
 * every library; libraries never use tasks). Copy template.js to add one, then list it here and
 * in `tasks` in types/Global.d.ts, so the editor knows its parameters.
 */

const deposit = require("./deposit")
const withdraw = require("./withdraw")
const job = require("./job")
const watch_for = require("./watch_for")
const xp_up = require("./xp_up")
const enchant_all = require("./enchant_all")
const walk = require("./walk")
const build_tree_farm = require("./build_tree_farm")
const build_melon_bed = require("./build_melon_bed")
const build_item_collect = require("./build_item_collect")
const tree_farm = require("./tree_farm")
const tree_basic = require("./tree_basic")
const chop_acacia = require("./chop_acacia")
const chop_dark_oak = require("./chop_dark_oak")
const plant_square = require("./plant_square")

globalThis.tasks = {
    deposit,
    withdraw,
    job,
    watch_for,
    xp_up,
    enchant_all,
    walk,
    build_tree_farm,
    build_melon_bed,
    build_item_collect,
    tree_farm,
    tree_basic,
    chop_acacia,
    chop_dark_oak,
    plant_square,
}
