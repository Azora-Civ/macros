const { positional, layered } = require("../script_def")
const tree_farm = require("../../utils/tree_farm")

module.exports = {
    ...layered(vec(8934, 103, 1408), 11, 3, "DF Dark Oak"),
    run() {
        tree_farm(bot.dir.SOUTH, bot.dir.EAST, 10, 9, 8, null, "dark_oak")
    }
}
