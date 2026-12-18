const layered = require("../layered")

module.exports = layered({
    name: "DF Jungle",
    base: vec(8964, 103, 1406),
    spacing: 10,
    layers: 4,
    layer: (start) => tasks.tree_farm(start, {
        wood: "jungle", logs: 5, // jungle trees are taller (the old bot mined 2.8 s instead of 2)
        rows: 10, row_offset: 5, row_dir: EAST,
        cols: 13, col_offset: 5, col_dir: NORTH,
    }),
})
