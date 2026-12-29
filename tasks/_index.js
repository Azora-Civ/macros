/*
 * Tasks: bigger behaviours built from the libraries, with parameters, e.g. a kind of farm. A
 * farm (../farms) picks a task and fills in the parameters; one task can serve many farms.
 *
 * A task is a function that takes an options object and returns a node:
 *
 *   tasks.deposit(vec(100, 65, -41), item("log"))
 *
 * They're all on the global `tasks`, loaded by core/runner.js after the libraries (so tasks can use
 * every library; libraries never use tasks). Copy template.js into the folder for what it does, list it
 * here and in `tasks` in types/Global.d.ts, so the editor knows its parameters.
 */

// running jobs
const job = require("./jobs/job")
const walk = require("./jobs/walk")
const watch_for = require("./jobs/watch_for")
// chests
const deposit = require("./storage/deposit")
const deposit_wall = require("./storage/deposit_wall")
const withdraw = require("./storage/withdraw")
// XP and enchanting
const xp_up = require("./tools/xp_up")
const enchant_all = require("./tools/enchant_all")
// mining
const debris_tunnel = require("./mining/debris_tunnel")
const quarry = require("./mining/quarry")
// building
const build_box = require("./build/box")
const build_tree_farm_layer = require("./build/tree_farm_layer")
const build_melon_bed = require("./build/melon_bed")
const build_crop_layer = require("./build/crop_layer")
const build_berry_layer = require("./build/berry_layer")
const build_water_catchment = require("./build/water_catchment")
// trees
const tree_farm = require("./trees/tree_farm")
const tree_basic = require("./trees/tree_basic")
const chop_straight = require("./trees/chop_straight")
const chop_acacia = require("./trees/chop_acacia")
const chop_dark_oak = require("./trees/chop_dark_oak")
// crops
const plant_square = require("./crops/plant_square")

globalThis.tasks = {
    deposit,
    deposit_wall,
    withdraw,
    job,
    watch_for,
    xp_up,
    enchant_all,
    walk,
    debris_tunnel,
    quarry,
    build_box,
    build_tree_farm_layer,
    build_melon_bed,
    build_crop_layer,
    build_berry_layer,
    build_water_catchment,
    tree_farm,
    tree_basic,
    chop_straight,
    chop_acacia,
    chop_dark_oak,
    plant_square,
}
