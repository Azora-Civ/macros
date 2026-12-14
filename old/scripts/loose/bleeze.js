const { multi_positional } = require("../script_def")

module.exports = {
    ...multi_positional([
        vec(9426, 115, 1735),
        vec(9424, 54, 1737),
        vec(8950, 118, 2817),
    ]),

    // getName() { return null; }
    // shouldRun() { return false; }
    shouldLogout: false, // stays online waiting for the bleeze
    run: require("../../utils/bleeze_wait.js")
}
