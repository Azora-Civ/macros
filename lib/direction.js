/*
 * Directions are yaws in degrees, the way Minecraft measures them: SOUTH 0, WEST 90, NORTH -180,
 * EAST -90. So a direction can go straight into lookAt, and any yaw is a direction.
 *
 *   direction.right(SOUTH)                        // WEST
 *   direction.to_vec(EAST)                        // (1, 0, 0)
 *
 * The directions are globals (SOUTH, EAST, NORTHWEST, ...), and also direction.SOUTH etc.
 *
 * Relative positions: "standing at the move target, facing `facing`, go `forward`, `right`
 * and `up`" (the move target, not the player, so small errors don't add up):
 *
 *   direction.relative(direction.SOUTH, 3, -1, 2)           // 3 forward, 1 left, 2 up
 *   direction.relative(direction.SOUTH, vec(-1, 2, 3))
 *       // the same, as a local vector: x = right, y = up, z = forward
 *   direction.relative_to(origin, direction.SOUTH, 3, -1, 2) // from any other position
 *   direction.local(direction.SOUTH, 3, -1, 2)              // just the offset, without an origin
 */
const direction = {
    SOUTH: 0, SOUTHWEST: 45, WEST: 90, NORTHWEST: 135,
    NORTH: -180, NORTHEAST: -135, EAST: -90, SOUTHEAST: -45,

    /** The same direction within -180..180. */
    normalize(dir) { return ((((dir + 180) % 360) + 360) % 360) - 180 },

    /** Turn by `degrees`; positive turns right (clockwise seen from above). */
    turn(dir, degrees) { return direction.normalize(dir + degrees) },
    right(dir) { return direction.turn(dir, 90) },
    left(dir) { return direction.turn(dir, -90) },
    back(dir) { return direction.turn(dir, 180) },

    /** The shortest turn from a to b, in -180..180. */
    delta(a, b) { return direction.normalize(b - a) },
    /** Part of the way from a to b: t = 0 is a, t = 1 is b. */
    between(a, b, t = 0.5) { return direction.turn(a, direction.delta(a, b) * t) },
    /** Round to the nearest multiple of `step`: 90 for the 4 cardinals, 45 to include diagonals. */
    snap(dir, step = 90) { return direction.normalize(Math.round(dir / step) * step) },

    /** A unit vector pointing that way (flat: y = 0). */
    to_vec(dir) {
        const yaw = dir * Math.PI / 180
        // round off floating-point dust like 1.2e-16, so cardinal directions give clean vectors
        const clean = (n) => Math.round(n * 1e9) / 1e9
        return vec(clean(-Math.sin(yaw)), 0, clean(Math.cos(yaw)))
    },
    /** The direction a vector points in (its height is ignored). */
    from_vec(v) { return direction.normalize(Math.atan2(-v.x, v.z) * 180 / Math.PI) },

    /** The way the player faces; snapped to `step` (90 by default), or exact with step = 0. */
    of_player(step = 90) {
        const yaw = Player.getPlayer().getYaw()
        return step ? direction.snap(yaw, step) : direction.normalize(yaw)
    },

    /**
     * The world offset of going `forward`, `right` and `up` while facing `facing`.
     * Instead of numbers, pass one local vector: x = right, y = up, z = forward.
     */
    local(facing, forward = 0, right = 0, up = 0) {
        if (typeof forward === "object") ({ x: right, y: up, z: forward } = forward)
        return direction.to_vec(facing).scale(forward)
            .add(direction.to_vec(direction.right(facing)).scale(right))
            .add(vec(0, up, 0))
    },

    /** The move target moved by local(facing, ...). Throws when there is no move target. */
    relative(facing, forward = 0, right = 0, up = 0) {
        return direction.relative_to(move.origin(), facing, forward, right, up)
    },

    /** `origin` moved by local(facing, ...). Use .floor() or .center() on it for a block. */
    relative_to(origin, facing, forward = 0, right = 0, up = 0) {
        return vec.from(origin).add(direction.local(facing, forward, right, up))
    },
}

// the directions are globals too: EAST is direction.EAST
globalThis.SOUTH = direction.SOUTH
globalThis.SOUTHWEST = direction.SOUTHWEST
globalThis.WEST = direction.WEST
globalThis.NORTHWEST = direction.NORTHWEST
globalThis.NORTH = direction.NORTH
globalThis.NORTHEAST = direction.NORTHEAST
globalThis.EAST = direction.EAST
globalThis.SOUTHEAST = direction.SOUTHEAST

module.exports = direction
