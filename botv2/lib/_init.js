/*
 * Loads the libraries and makes each one a global under its name, so nodes can use e.g.
 * move.to(...) without requiring anything. Loaded in this order: put a library after the
 * ones it needs while loading.
 */
const LIBRARIES = [
    ["vec", "./vector"],
    ["direction", "./direction"],
    ["wait", "./wait"],
    ["config", "./config"],
    ["logger", "./logger"],
    ["input", "./input"],
    ["move", "./move"],
    ["look", "./look"],
    ["item", "./item"],
    ["menu", "./menu"],
    ["inventory", "./inventory"],
    ["world", "./world"],
    ["progress", "./progress"],
    ["ui", "./ui"],
]

for (const [name, path] of LIBRARIES) {
    globalThis[name] = require(path)
}
