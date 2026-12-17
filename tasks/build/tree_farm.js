/**
 * Builds a grid of tree bases for tasks.tree_farm: dirt every `offset` blocks, joined by glass-pane
 * walkways. Start standing on the first tree's dirt (placed by you); it snakes like tree_farm:
 * rows one after the other in `row_dir`, trees within a row in `col_dir`. With big, 2x2 dirt for
 * 2x2 trees. Ends back on the first one.
 *
 *   tasks.build_tree_farm(WEST, NORTH, { rows: 5, cols: 5, offset: 5 })   rows go west, trees north
 *
 * Needs dirt, glass panes, and stone for /ctf.
 *
 * @param {number} row_dir the direction from one row to the next (as in tree_farm)
 * @param {number} col_dir the direction trees follow each other in a row (rows snake back and forth)
 * @param {{ rows?: number, cols?: number, offset?: number, big?: boolean }} [options]
 */
module.exports = function build_tree_farm(row_dir, col_dir, { rows = 5, cols = 5, offset = 5, big = false } = {}) {
    const dirt = item("dirt").exact()
    const pane = item("glass_pane")
    const state = { done: 1 } // the first one is yours
    const eps = { eps: 0.06 }

    /** A walkway of panes in `dir`, then a tree base (or, with skip_dirt, walk onto the last one). */
    function tree_base(dir, skip_dirt) {
        let length = offset
        const steps = []
        if (big) {
            length--
            if ([SOUTH, EAST].includes(dir)) steps.push(new move.Dir(dir, 1, eps))
        }
        steps.push(new move.Dir(dir, 0, eps)) // to the middle of the block
        steps.push(new build.Bridge(dir, length - 1, pane, { slot: 1 }))

        if (skip_dirt) {
            steps.push(new move.Dir(dir, 1, eps))
            if (big && [NORTH, WEST].includes(dir)) steps.push(new move.Dir(dir, 1, eps))
        } else {
            steps.push(new build.Bridge(dir, 1, dirt, { slot: 0 }))
            if (big) {
                // around the 2x2: three more dirt, turning the same way each time
                const turn = [NORTH, EAST].includes(dir) ? direction.right : direction.left
                const times = [NORTH, WEST].includes(dir) ? 5 : 4
                let d = dir
                for (let i = 0; i < times; i++) {
                    steps.push(i < 3 ? new build.Bridge(d, 1, dirt, { slot: 0 }) : new move.Dir(d, 1, eps))
                    d = turn(d)
                }
            }
            steps.push(new ActionNode(() => { state.done++ }))
        }
        return new input.Hold(SNEAK, new SequenceNode(...steps))
    }

    const steps = []
    for (let r = 0; r < rows; r++) {
        const first = r === 0
        const dir = r % 2 === 0 ? col_dir : direction.back(col_dir)
        if (!first) steps.push(tree_base(row_dir, false))
        for (let c = 0; c < cols - 1; c++) steps.push(tree_base(dir, false))
        if (!first) {
            // the walkway back to the previous row, then onto this row again
            steps.push(tree_base(direction.back(row_dir), true))
            steps.push(new move.Dir(row_dir, offset))
        }
    }
    // back to the start: the last row ends at its last tree (an odd number of rows) or its first
    // (even); every pair of rows has walkways at both ends, so straight back across the rows,
    // then along the first row
    steps.push(tasks.walk(
        [direction.back(row_dir), offset * (rows - 1)],
        [direction.back(col_dir), (rows % 2 === 0 ? 0 : cols - 1) * offset],
    ))

    return new SequenceNode(
        new move.Here(),
        new citadel.Fortify(),
        new help.Needs(() => item.list(dirt.times((big ? 4 : 1) * (rows * cols - state.done))), new help.NoFall(0.5,
            new ReactiveSequenceNode(
                new progress.Set(() => state.done, rows * cols, "Tree base"),
                new SequenceNode(...steps),
            ),
        )),
    )
}
