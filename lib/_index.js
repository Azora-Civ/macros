/*
 * Loads the libraries and makes each one a global under its name, so nodes can use e.g.
 * move.to(...) without requiring anything. Loaded in this order: put a library after the ones it
 * needs while loading. A new library also needs its line in types/Global.d.ts, so the editor
 * knows the global.
 */

globalThis.vec = require("./vector")
globalThis.direction = require("./direction")
globalThis.wait = require("./wait")
globalThis.config = require("./config")
globalThis.logger = require("./logger")
globalThis.input = require("./input")
globalThis.move = require("./move")
globalThis.look = require("./look")
// after each tick, in this order: the camera turns, move picks its keys for that camera, then
// input takes every key wanted this tick
runner.actions.push(look.apply, move.apply, input.commit)
globalThis.item = require("./item")
globalThis.mining = require("./mining")
globalThis.menu = require("./menu")
globalThis.inventory = require("./inventory")
globalThis.pick = require("./pick")
globalThis.world = require("./world")
globalThis.citadel = require("./citadel")
globalThis.progress = require("./progress")
globalThis.ui = require("./ui")
globalThis.help = require("./help")
globalThis.build = require("./build")
globalThis.debris = require("./debris")
