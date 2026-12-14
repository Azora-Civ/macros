/**
 * Builds a 4 wide dirt bed, `length` long in `long_dir` and 4 wide in `short_dir`, then tills and
 * seeds both outer strips. Start on the block before the first corner.
 *
 *   tasks.build_melon_bed(NORTH, WEST, 20, item("melon_seeds"), item("diamond_hoe"))
 *
 * Needs dirt, the seeds and the hoe, and stone for /ctf.
 */
module.exports = function build_melon_bed(long_dir, short_dir, length, seed, hoe) {
    const dirt = item("dirt").exact()
    const back_long = direction.back(long_dir)
    const state = { done: 0 }

    const bed = []
    for (let i = 0; i < 4; i++) {
        if (i !== 0) bed.push(new build.Bridge(short_dir, 1, dirt, { slot: 1 }))
        bed.push(new build.Bridge(i % 2 === 0 ? long_dir : back_long, length - 1, dirt, { slot: 1 }))
    }

    /** Till and seed the block `right` of the one the player stands on (facing long_dir), at foot height. */
    function plant(right) {
        const spot = () => build.at(long_dir, right, 0, 0)
        return new SequenceNode(
            new inventory.Holding(hoe, 0, new build.Use(spot)),
            new inventory.Holding(seed, 2, new build.Use(spot)),
            new ActionNode(() => { state.done++ }),
        )
    }

    /** Walks the strip in `dir`, planting `right` of every block. */
    function strip(dir, right) {
        const steps = []
        for (let i = 0; i < length; i++) {
            if (i !== 0) steps.push(new move.Dir(dir, 1))
            steps.push(plant(right))
        }
        return steps
    }

    return new SequenceNode(
        new move.Here(),
        new citadel.Fortify(),
        new help.NoFall(0.5, new ReactiveSequenceNode(
            new progress.Set(() => state.done, length * 2, "Planted"),
            new SequenceNode(
                ...bed,
                new move.Dir(direction.back(short_dir), 1),
                ...strip(long_dir, 1),
                ...strip(back_long, -2),
            ),
        )),
    )
}
