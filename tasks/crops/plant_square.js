/**
 * Plants a 2x2 of saplings (dark oak, or a big jungle or spruce tree) from the corner the bot
 * stands in; `square` gives the two directions to the other three cells. Each cell is planted
 * once; it doesn't check how many took.
 *
 *   tasks.plant_square(item("dark_oak_sapling"), [EAST, SOUTH])
 *
 * Fails when there aren't 4 saplings (that's a shortage to ask help for).
 *
 * @param {any} sapling
 * @param {[number, number] | (() => [number, number])} square the directions from the bot's cell to
 *   the other cells (or a function giving them, worked out when it starts)
 * @param {{ slot?: number }} [options]
 */
module.exports = function plant_square(sapling, square, { slot = 1 } = {}) {
    const PLANTS = 4
    return new ActionNode(function* plant_square() {
        const origin = move.origin()
        // aim a little into the block under each cell: the ray hits its top, the sapling goes on it
        const spots = direction.square(origin, resolve(square)).map(cell => cell.with({ y: Math.floor(origin.y) - 0.3 }))

        const before = inventory.count(sapling)
        if (before < PLANTS) throw new Error(`Need ${PLANTS - before} more ${sapling} to plant`)

        for (const spot of spots) {
            const status = yield* run_node(new NestNode(
                new move.Steer(origin),
                new inventory.Holding(sapling, slot),
                new look.At(spot),
                new SequenceNode(new wait.Ticks(2), new input.Hold(USE, new wait.Ticks(2))),
            ))
            if (status === Status.FAILURE) throw new Error(`Couldn't hold ${sapling}`)
        }
    })
}
