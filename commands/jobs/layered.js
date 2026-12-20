/*
 * /bot layered <mask>   run several layers of the closest layered farm, from the layer at your
 *                       height upwards: x = farm this layer, o = skip it (y/n too, x3 = xxx). Afterwards it rides back
 *                       down. Nothing is checked: it trusts you to stand on the right lodestone.
 */
const farms = require("../../farms/_index.js")

/**
 * A mask as x (farm) and o (skip) per layer: case ignored, y is x, n is o, anything else is o,
 * and a number repeats the letter before it that many times in all (x3 is xxx).
 */
function parse_mask(text) {
    let mask = ""
    let last = "o"
    for (const [, letter, count] of text.toLowerCase().matchAll(/(\D)|(\d+)/g)) {
        if (letter !== undefined) {
            last = letter === "x" || letter === "y" ? "x" : "o"
            mask += last
        } else {
            mask = mask.slice(0, -1) + last.repeat(Number(count)) // the letter itself counts
        }
    }
    return mask
}

/** The layered farm closest to `pos`, however far; null when there's none. */
function closest_layered(pos) {
    const layered = farms.list.filter(farm => "layers" in farm)
    return layered.reduce((best, farm) => !best || farm.area.distance(pos) < best.area.distance(pos) ? farm : best, null)
}

module.exports = {
    help: "Runs layers of the closest layered farm, from the layer at your height up: "
        + "a mask like xooxx or x2o3x (x/y = farm the layer, o/n = skip, a number repeats). Rides back down afterwards.",

    /** @param {(args?: (builder: CommandBuilder) => CommandBuilder) => void} with_args */
    register(with_args) {
        with_args(b => b.wordArg("mask"))
    },

    run(arg) {
        const mask = parse_mask(String(arg("mask", "")))
        if (mask.length === 0) throw new Error("the mask is x (farm) and o (skip) per layer, e.g. xooxx or x2o3x")

        const farm = closest_layered(vec.player())
        if (!farm) throw new Error("there are no layered farms")
        const first = farm.nearest_layer()

        const todo = [...mask].map((c, i) => c === "x" ? first + i : null).filter(i => i !== null)
        // the layers are announced one by one, not the whole run
        return tasks.job(`${farm.name} ${mask}`, farm.layers_work(todo, first), { ...farm, announce: false })
    },
}
