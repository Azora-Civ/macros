/**
 * Walks next to a chest, opens it and takes what's missing from a list (the mirror of deposit).
 *
 *   tasks.withdraw(vec(100, 65, -41), item.list(["oak_sapling", 64]))
 *   tasks.withdraw(chest, () => farm.needs(), { stand: vec(100, 65, -40) })
 *
 *   tasks.withdraw(chest, () => farm.needs(), { partial: true })   take what the chest has
 *
 * Fails, naming what's still missing, when the chest doesn't have enough (see inventory.Take),
 * unless `partial`.
 *
 * @param {{x: number, y: number, z: number}} chest the chest's block
 * @param {any} list what to carry afterwards: anything inventory.Take takes, or a function
 *   returning it, called when the node starts
 * @param {{ stand?: {x: number, y: number, z: number}, partial?: boolean }} [options]
 *   stand: the block to stand on (default: where the bot already is, so it should be next to the chest);
 *   partial: take what the chest has and succeed even when short (default: fail)
 */
module.exports = function withdraw(chest, list, { stand = null, partial = false } = {}) {
    const look_at = vec.from(chest).center().add(vec(0, 0.5, 0)) // the middle of the block

    return new SequenceNode(
        ...(stand ? [new move.To(vec.from(stand).center())] : []),
        new look.At(look_at, new menu.Using(menu.CHESTS,
            new DynamicNode(() => new inventory.Take(resolve(list), { partial })),
        )),
    )
}
