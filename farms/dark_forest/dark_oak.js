const layered = require("../layered")

// 2x2 dark oaks, chopped with tasks.chop_dark_oak (tree_farm picks it for "dark_oak"): bring a hoe,
// and 4 saplings a tree. Each tree's spot is the north-west cell of its 2x2 (trunk: east and south).
// Dimensions from the old bot (old/scripts/dark_forest_complex/dark_oak.js): rows of 9 trees going
// south, 10 rows going east, 8 blocks apart.
module.exports = layered({
    name: "DF Dark Oak",
    base: vec(8934, 103, 1408),
    spacing: 11,
    layers: 3,
    layer: (start) => tasks.tree_farm(start, {
        wood: "dark_oak", trunk: [EAST, SOUTH],
        rows: 10, row_offset: 8, row_dir: EAST,
        cols: 9, col_offset: 8, col_dir: SOUTH,
    }),
})
