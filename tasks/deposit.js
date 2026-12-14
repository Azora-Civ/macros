/**
 * Walks next to a chest, opens it and stores items in it.
 *
 *   tasks.deposit(vec(100, 65, -41), item("log"))
 *   tasks.deposit(chest, [item("wheat"), item("wheat_seeds")], { keep: 64, stand: vec(100, 65, -40) })
 *
 * @param {{x: number, y: number, z: number}} chest the chest's block
 * @param {InstanceType<typeof item.Item> | InstanceType<typeof item.Item>[]} items what to store
 * @param {{ keep?: number, stand?: {x: number, y: number, z: number} }} [options]
 *   keep: how many of each to keep carrying; stand: the block to stand on (default: where the
 *   bot already is, so it should be next to the chest)
 */
module.exports = function deposit(chest, items, { keep = 0, stand = null } = {}) {
    const look_at = vec.from(chest).center().add(vec(0, 0.5, 0)) // the middle of the block

    return new SequenceNode(
        ...(stand ? [new move.To(vec.from(stand).center())] : []),
        new look.At(look_at, new menu.Using(menu.CHESTS, new SequenceNode(
            ...[].concat(items).map(wanted => new inventory.Store(wanted, { keep })),
        ))),
    )
}
