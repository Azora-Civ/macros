const def = require("./script_def")

module.exports = {
    getName() { return null; },
    shouldRun() { return debug; },
    shouldLogout: false,
    run
}

function run() {
    bot.logger.info("It works!")
}
