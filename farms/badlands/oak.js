const layered = require("../layered")

module.exports = layered({
    name: "Badlands Oak",
    base: vec(9557, 98, 2152),
    spacing: 9,
    layers: 9,
    layer: (start) => tasks.tree_farm(start, {
        wood: "oak", logs: 4,
        rows: 21, row_offset: 5, row_dir: NORTH,
        cols: 13, col_offset: 5, col_dir: EAST,
    }),
})
