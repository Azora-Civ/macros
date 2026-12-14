/*
 * Loads the libraries and makes each one a global under its name, so nodes can use e.g.
 * move.to(...) without requiring anything. Each line is typed, so the editor knows the global
 * and the docs of what it holds. Loaded in this order: put a library after the ones it needs
 * while loading.
 */

/** @type {typeof import("./vector")} */
globalThis.vec = require("./vector")
/** @type {typeof import("./direction")} */
globalThis.direction = require("./direction")
/** @type {typeof import("./wait")} */
globalThis.wait = require("./wait")
/** @type {typeof import("./config")} */
globalThis.config = require("./config")
/** @type {typeof import("./logger")} */
globalThis.logger = require("./logger")
/** @type {typeof import("./input")} */
globalThis.input = require("./input")
/** @type {typeof import("./move")} */
globalThis.move = require("./move")
/** @type {typeof import("./look")} */
globalThis.look = require("./look")
/** @type {typeof import("./item")} */
globalThis.item = require("./item")
/** @type {typeof import("./menu")} */
globalThis.menu = require("./menu")
/** @type {typeof import("./inventory")} */
globalThis.inventory = require("./inventory")
/** @type {typeof import("./world")} */
globalThis.world = require("./world")
/** @type {typeof import("./citadel")} */
globalThis.citadel = require("./citadel")
/** @type {typeof import("./progress")} */
globalThis.progress = require("./progress")
/** @type {typeof import("./ui")} */
globalThis.ui = require("./ui")
