const layered = require("../layered")

module.exports = layered({
    name: "Savanna Oak",
    base: vec(8970, 79, 2554),
    spacing: 9,
    layers: 10,
    layer: (start) => tasks.tree_farm(start, {
        wood: "oak", logs:4,
        rows: 17, row_offset: 5, row_dir: WEST,
        cols: 18, col_offset: 5, col_dir: SOUTH,
    }),
})
