/**
 * Walks a path of straight legs, each from where the last one ended (the move origin):
 *
 *   tasks.walk([WEST, 135], [NORTH, 1])        135 blocks west, then 1 north
 *   tasks.walk([EAST, 130], { facing: WEST })  looking west the whole way
 *
 * A trailing options object: facing, a yaw to look towards while walking (pitch 0); without it
 * the camera is left alone.
 *
 * @param {...([number, number] | { facing?: number })} legs [direction, blocks] pairs
 */
module.exports = function walk(...legs) {
    const options = !Array.isArray(legs[legs.length - 1]) ? legs.pop() : {}
    const facing = /** @type {{ facing?: number }} */ (options).facing
    const steps = new SequenceNode(...legs.map(([dir, blocks]) => new move.Dir(dir, blocks)))
    return facing === undefined ? steps : new look.Towards(facing, 0, steps)
}
