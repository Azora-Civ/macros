/*
 * A task: copy this file, rename it, and list it in _index.js (typed like the others).
 *
 * The function takes what differs between farms as options, with defaults where there's a
 * sensible one, and returns a node. Helpers only this task uses stay in this file.
 * Build everything inside the function: each call must give a fresh tree.
 */

/**
 * What the task does, in a line or two.
 *
 * @param {{ start: {x: number, y: number, z: number}, rows: number, spacing?: number }} options
 *   start: the first spot; rows: how many; spacing: blocks between them (default 3)
 */
module.exports = function template({ start, rows, spacing = 3 }) {
    const spots = []
    for (let i = 0; i < rows; i++) spots.push(spot(vec.from(start).add(vec(0, 0, i * spacing))))

    return new SequenceNode(
        // (/ctb is turned off by the job every farm runs in: tasks.job)
        ...spots,
    )
}

/** One spot: walk there, then do its work. */
function spot(pos) {
    return new SequenceNode(
        new move.To(pos.center()),
        // ... the work at this spot
    )
}
