/**
 * Plants a 2x2 of saplings (dark oak, or a big jungle or spruce tree) from the corner the bot
 * stands in; `square` gives the two directions to the other three cells. Whether it worked is
 * known by the sapling count: it should drop by 4. If not, it plants all four again (using a
 * sapling on a sapling does nothing), up to `tries` times.
 *
 *   tasks.plant_square(item("dark_oak_sapling"), [EAST, SOUTH])
 *
 * Fails when there aren't 4 saplings (that's a shortage to ask help for). When planting just
 * doesn't take (something in the way), it says so in chat and succeeds: the farm goes on.
 *
 * @param {any} sapling
 * @param {[number, number] | (() => [number, number])} square the directions from the bot's cell to
 *   the other cells (or a function giving them, worked out when it starts)
 * @param {{ slot?: number, tries?: number }} [options]
 */
module.exports = function plant_square(sapling, square, { slot = 1, tries = 3 } = {}) {
    const PLANTS = 4
    return new ActionNode(function* plant_square() {
        const [a, b] = resolve(square)
        const origin = move.origin()
        const floor_y = Math.floor(origin.y)
        // aim a little into the block under each cell: the ray hits its top, the sapling goes on it
        const spots = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([i, j]) => origin
            .add(direction.to_vec(a).scale(i))
            .add(direction.to_vec(b).scale(j))
            .with({ y: floor_y - 0.3 }))

        const before = inventory.count(sapling)
        if (before < PLANTS) throw new Error(`Need ${PLANTS - before} more ${sapling} to plant`)

        for (let attempt = 0; attempt < tries; attempt++) {
            for (const spot of spots) {
                const status = yield* run_node(new NestNode(
                    new move.Steer(origin),
                    new inventory.Holding(sapling, slot),
                    new look.At(spot),
                    new SequenceNode(new wait.Millis(100), new input.Hold(USE, new wait.Millis(100))),
                ))
                if (status === Status.FAILURE) throw new Error(`Couldn't hold ${sapling}`)
            }
            yield* run_node(new wait.Millis(300)) // let the count catch up
            if (before - inventory.count(sapling) >= PLANTS) return
        }
        logger.info(`Planted only ${before - inventory.count(sapling)} of ${PLANTS} ${sapling}; carrying on`)
    })
}
