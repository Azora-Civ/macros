const layered = require("../layered")

// acacia trees are chopped with tasks.chop_acacia (tree_farm picks it for "acacia"): bring a hoe too
module.exports = layered({
    name: "Savanna Acacia",
    base: vec(8885, 79, 2554),
    spacing: 9,
    layers: 10,
    layer: (start) => tasks.tree_farm(start,
        10, 6, WEST,
        15, 6, SOUTH,
        "acacia", item.tools.axe,
    ),
})
