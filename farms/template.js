/*
 * A farm: copy this file into the folder of its location (savanna, badlands, ...; a new one for a
 * new place), fill it in, and add it to _index.js.
 *
 *   name   shown in chat and on the HUD, and used by /bot farm <name>
 *   area   where the farm is: pressing the key in (or near) it starts this farm
 *   tree   builds a fresh tree for each run (built in the service, when the run starts): only
 *          the work. It runs in the common frame (tasks.job): staying joined, announcing,
 *          asking for help when it fails, logging out when done.
 *
 * Optional, for the frame (see tasks/jobs/job.js): announce, logout, food, min_health, stuck_ms,
 * keep_layout (default true: when done, the items go back in the slots they were in at the start),
 * bypass (default false: /ctb is turned off before the work, so the bot can't break the farm).
 */
module.exports = {
    name: "Template farm",

    area: vec.box(vec(0, 64, 0), vec(10, 70, 10)),

    food: item("baked_potato"),

    tree: () => new SequenceNode(
        new move.Here(),
        // ... the farm's steps
    ),
}
