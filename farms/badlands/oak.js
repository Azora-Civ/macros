const layered = require("../layered")

module.exports = layered({
    name: "Badlands Oak",
    base: vec(9557, 98, 2152),
    spacing: 9,
    layers: 9,
    layer: (start) => tasks.tree_farm(start,
        21, 5, NORTH,
        13, 5, EAST,
        "oak", item.tools.axe,
        { logs:4 }
    ),
})
