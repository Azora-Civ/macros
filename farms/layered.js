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
 * /bot farm layered <mask> runs several, riding the elevator in between (commands/farm/layered.js).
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

        /** The work of layer `index`. */
        layer(index) {
            return layer(farm.start(index), index)
        },

        /** The name of layer `index`, e.g. "Badlands Oak L3". */
        layer_name(index) {
            return `${name} L${index + 1}`
        },

        job_name: () => farm.layer_name(farm.current_layer()),
        tree: () => farm.layer(farm.current_layer()),
    }
    return farm
}
