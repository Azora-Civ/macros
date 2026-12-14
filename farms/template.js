/*
 * A farm: copy this file, fill it in, and add it to _index.js.
 *
 *   name   shown in chat and on the HUD, and used by /bot farm <name>
 *   area   where the farm is: pressing the key in (or near) it starts this farm
 *   tree   builds a fresh tree for each run (built in the service, when the run starts)
 */
module.exports = {
    name: "Template farm",

    area: vec.box(vec(0, 64, 0), vec(10, 70, 10)),

    tree: () => new ReactiveSequenceNode(
        new world.StayJoined(world.current_world()), // rejoin when kicked
        new ui.Line("Template farm", new SequenceNode(
            new move.Here(),
            // ... the farm's steps
        )),
    ),
}
