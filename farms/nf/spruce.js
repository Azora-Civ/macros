const layered = require("../layered")

module.exports = layered({
    name: "NF Spruce",
    base: vec(5198, 85, 7192),
    spacing: 10,
    layer: (start) => tasks.tree_farm(start, {
        wood: "spruce", logs: 5,
        rows: 14, row_offset: 5, row_dir: NORTH,
        cols: 14, col_offset: 5, col_dir: EAST,
    }),
})
