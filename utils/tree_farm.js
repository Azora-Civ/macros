/*
 * Harvests and replants a grid of trees, using the implementation that fits `wood`:
 *   "acacia"   -> utils/tree_farms/acacia.js
 *   "dark_oak" -> utils/tree_farms/dark_oak.js (2x2 trees)
 *   anything else (oak, birch, jungle, ...) -> utils/tree_farms/regular.js
 *
 * Whether to mine and/or plant is set with the config variables tree_do_mine and tree_do_plant.
 *
 * offset: distance between trees. Either a number (same in both directions) or a vector2
 *   ({x, y} or [x, y]): x is the spacing along a row (row_dir), y the spacing between rows (col_dir).
 * mine_time: millis spent mining a regular tree. Ignored by acacia and dark oak.
 */
const implementations = {
    regular: require("./tree_farms/regular"),
    acacia: require("./tree_farms/acacia"),
    dark_oak: require("./tree_farms/dark_oak"),
}

module.exports = function (
    row_dir=bot.dir.NORTH,
    col_dir=bot.dir.WEST,
    rows=10,
    cols=10,
    offset=5,
    mine_time=2000,
    wood="oak"
) {
    const implementation = implementations[wood] ?? implementations.regular

    implementation({
        row_dir,
        col_dir,
        rows,
        cols,
        offset: to_offset(offset),
        mine_time: mine_time ?? 2000,
        wood,
        do_mine: bot.config.get("tree_do_mine"),
        do_plant: bot.config.get("tree_do_plant"),
    })
}

function to_offset(offset) {
    let x, y
    if (typeof offset === "number") {
        x = y = offset
    } else if (Array.isArray(offset)) {
        [x, y] = offset
    } else {
        x = offset?.x
        y = offset?.y
    }

    if (typeof x !== "number" || typeof y !== "number") {
        throw new Error(`Invalid tree farm offset ${JSON.stringify(offset)}: use a number, {x, y} or [x, y]`)
    }
    return { x, y }
}
