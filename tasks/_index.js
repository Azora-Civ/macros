/*
 * Tasks: bigger behaviours built from the libraries, with parameters, e.g. a kind of farm. A
 * farm (../farms) picks a task and fills in the parameters; one task can serve many farms.
 *
 * A task is a function that takes an options object and returns a node:
 *
 *   tasks.deposit(vec(100, 65, -41), item("log"))
 *
 * They're all on the global `tasks`, loaded by runner.js after the libraries (so tasks can use
 * every library; libraries never use tasks). Copy template.js to add one, then list it here,
 * typed like the others so the editor knows its parameters.
 */

/** @type {typeof import("./deposit")} */
const deposit = require("./deposit")

globalThis.tasks = {
    deposit,
}
