/*
 * Fills in the bot: loads the libraries that do the actual work and makes each one a global,
 * so tasks can use e.g. input.forward() without requiring anything. bot.js (the skeleton)
 * requires this once `bot` exists, so libraries can register their actions on it.
 * Loaded in this order: put a library after the ones it needs while loading.
 */
const LIBRARIES = [
    ["input", "./input"],
]

for (const [name, path] of LIBRARIES) {
    globalThis[name] = require(path)
}
