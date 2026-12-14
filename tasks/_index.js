/*
 * Tasks: bigger behaviours built from the libraries, with parameters, e.g. a kind of farm. A
 * farm (../farms) picks a task and fills in the parameters; one task can serve many farms.
 *
 * A task is a function that takes an options object and returns a node:
 *
 *   tasks.deposit(vec(100, 65, -41), item("log"))
 *
 * They're all on the global `tasks`, loaded by runner.js after the libraries (so tasks can use
 * every library; libraries never use tasks). Copy template.js to add one, then list it here and
 * in `tasks` in types/Global.d.ts, so the editor knows its parameters.
 */

const deposit = require("./deposit")
const withdraw = require("./withdraw")
const job = require("./job")
const tree_farm = require("./tree_farm")
const tree_basic = require("./tree_basic")

globalThis.tasks = {
    deposit,
    withdraw,
    job,
    tree_farm,
    tree_basic
}
