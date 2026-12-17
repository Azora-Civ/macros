/*
 * Savanna melon farm: start on the lodestone. Rides up, presses the button (east) that harvests
 * the melons, walks the collection lane west and back, rides down, and crafts the slices into
 * melons at the crafting table (west), dropping them: it stands on the pile of slices, which keeps
 * refilling the inventory, so taking the melons would fill it up.
 */
module.exports = {
    name: "Savanna Melon",
    area: vec.box(vec(8995, 70, 2530)),
    logout: false,

    tree: () => new SequenceNode(
        new move.Here(),
        new inventory.MoveTo(null, 0, { select: true }), // an empty hand for the button
        new move.Elevator(1),
        new NestNode( // press the button
            new look.Towards(EAST, 0),
            new input.Hold(USE),
            new wait.Millis(100),
        ),
        tasks.walk([WEST, 135], [NORTH, 1], { facing: WEST }),
        new NestNode( // wait for the last melons to come down the lane
            new move.Steer(() => move.origin()),
            new look.Towards(EAST, 0),
            new wait.Millis(5000),
        ),
        tasks.walk([SOUTH, 1], [EAST, 130], [NORTH, 1], [EAST, 5], [SOUTH, 1], { facing: WEST }),
        new look.Towards(WEST, 0, new SequenceNode(
            new wait.Millis(200),
            new move.Elevator(-1),
            new wait.Millis(500),
            new menu.Using("Crafting Table",
                new inventory.Craft(item("melon").exact(), { stack: true, all: true, drop: true })),
        )),
    ),
}
