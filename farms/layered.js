/*
 * Not a farm: makes one. A layered farm is the same work on `layers` floors, `spacing` blocks
 * apart, linked by lodestone elevators. `base` is where you stand on the bottom layer's lodestone
 * (the block above it). Each layer's work is built by `layer(start, index)`, so it's written once.
 *
 *   module.exports = layered({
 *       name: "Badlands Oak",
 *       base: vec(9557, 98, 2152), spacing: 9, layers: 9,
 *       layer: (start) => tasks.tree_farm(start, { wood: "oak", ... }),
 *   })
 *
 * Pressing the key on one of the lodestones runs that layer (announced as "Badlands Oak L3").
 * /bot layered <mask> runs several (farm.layers_work), riding the elevator in between.
 * Other fields (announce, logout, ...) are passed on like for any farm.
 */
module.exports = function layered({ name, base, spacing, layers, layer, ...options }) {
    base = vec.from(base)

    const farm = {
        ...options,
        name,
        base,
        spacing,
        layers,
        area: vec.box(base, base.add(vec(0, spacing * (layers - 1), 0))),

        /** Where you stand on layer `index` (0 = bottom). */
        start(index) {
            return base.add(vec(0, index * spacing, 0))
        },

        /** The layer the player stands on the lodestone of (0 = bottom); throws when not on one. */
        current_layer() {
            const pos = vec.player().floor()
            const dy = pos.y - base.y
            const index = dy / spacing
            if (pos.x !== base.x || pos.z !== base.z || !Number.isInteger(index) || index < 0 || index >= layers)
                throw new Error(`Stand on one of the lodestones of ${name} (${base} and up)`)
            return index
        },

        /** The layer nearest to the player's height (0 = bottom), wherever the player is. */
        nearest_layer() {
            const index = Math.round((vec.player().y - base.y) / spacing)
            return Math.min(Math.max(index, 0), layers - 1)
        },

        /** The work of layer `index`. */
        layer(index) {
            return layer(farm.start(index), index)
        },

        /** The name of layer `index`, e.g. "Badlands Oak L3". */
        layer_name(index) {
            return `${name} L${index + 1}`
        },

        /**
         * The work of layers `indices` (0 = bottom), in order, riding the elevator from wherever
         * the player is to each, and at the end to layer `back_to`. Each layer is announced as
         * started (once) and finished. A layer that's done is skipped when it runs again (a retry
         * after asking for help): it carries on with the next one.
         */
        layers_work(indices, back_to) {
            const done = new Set()
            const said = new Set()
            // ride from wherever the player is (also after you moved it while helping)
            const ride_to = (index) => new move.Elevator(() => index - farm.current_layer())

            const steps = indices.map(index => new SelectorNode(
                new ConditionNode(() => done.has(index)),
                new SequenceNode(
                    ride_to(index),
                    new ActionNode(() => logger.announce_once(said, `started: ${farm.layer_name(index)}`)),
                    farm.layer(index),
                    new logger.Announce(`finished: ${farm.layer_name(index)}`),
                    new ActionNode(() => { done.add(index) }),
                ),
            ))
            return new ReactiveSequenceNode(
                new progress.Set(() => done.size, indices.length, "Layer"),
                new SequenceNode(...steps, ride_to(back_to)),
            )
        },

        job_name: () => farm.layer_name(farm.current_layer()),
        tree: () => farm.layer(farm.current_layer()),
    }
    return farm
}
