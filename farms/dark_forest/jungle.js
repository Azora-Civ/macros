const layered = require("../layered")

module.exports = layered({
    name: "DF Jungle",
    base: vec(8964, 103, 1406),
    spacing: 10,
    layers: 4,
    layer: (start) => tasks.tree_farm(start,
        10, 5, EAST,
        13, 5, NORTH,
        "jungle", item.tools.axe,
        { logs: 5 }, // jungle trees are taller (the old bot mined 2.8 s instead of 2)
    ),
})
