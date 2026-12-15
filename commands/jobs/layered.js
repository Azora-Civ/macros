/*
 * /bot layered <mask>   run several layers of a layered farm, from the one you stand on upwards:
 *                       x = farm this layer, o = skip it. Afterwards it rides back down.
 */
const farms = require("../../farms/_index.js")

module.exports = {
    help: "Runs layers of the layered farm whose lodestone you stand on, from this layer up: "
        + "a mask like xooxx (x = farm the layer, o = skip). Rides back down afterwards.",

    /** @param {(args?: (builder: CommandBuilder) => CommandBuilder) => void} with_args */
    register(with_args) {
        with_args(b => b.wordArg("mask"))
    },

    run(arg) {
        const mask = String(arg("mask", "")).toLowerCase()
        if (!/^[xo]+$/.test(mask)) throw new Error("the mask is x (farm) and o (skip) per layer, e.g. xooxx")

        const farm = farms.find(vec.player())
        if (!farm || !("layers" in farm)) throw new Error("stand on the lodestone of a layered farm")
        const first = farm.current_layer()
        if (first + mask.length > farm.layers)
            throw new Error(`${farm.name} has ${farm.layers - first} layers from here, the mask ${mask.length}`)

        const todo = [...mask].map((c, i) => c === "x" ? first + i : null).filter(i => i !== null)
        /** Layers finished, so a retry after asking for help carries on with the next one. */
        const done = new Set()
        /** Layers announced as started: a retry runs a layer's steps again, but says so once. */
        const started = new Set()
        // ride from wherever the player is (also after you moved it while helping)
        const ride_to = (index) => new move.Elevator(() => index - farm.current_layer())

        const steps = todo.map(index => new SelectorNode(
            new ConditionNode(() => done.has(index)),
            new SequenceNode(
                ride_to(index),
                new ActionNode(() => {
                    if (!started.has(index)) logger.announce(`started: ${farm.layer_name(index)}`)
                    started.add(index)
                }),
                farm.layer(index),
                new logger.Announce(`finished: ${farm.layer_name(index)}`),
                new ActionNode(() => { done.add(index) }),
            ),
        ))

        const body = new ReactiveSequenceNode(
            new progress.Set(() => done.size, todo.length, "Layer"),
            new SequenceNode(...steps, ride_to(first)),
        )
        // the layers are announced one by one, not the whole run
        return tasks.job(`${farm.name} ${mask}`, body, { ...farm, announce: false })
    },
}
