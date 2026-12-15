const layered = require("../layered")

module.exports = layered({
    name: "Savanna Oak",
    base: vec(8970, 79, 2554),
    spacing: 9,
    layers: 10,
    layer: (start) => tasks.tree_farm(start,
        17, 5, WEST,
        18, 5, SOUTH,
        "oak", item.tools.axe,
    ),
})
