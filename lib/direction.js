/*
 * Directions are yaws in degrees, the way Minecraft measures them: SOUTH 0, WEST 90, NORTH -180,
 * EAST -90. So a direction can go straight into lookAt, and any yaw is a direction.
 *
 *   direction.right(SOUTH)                        // WEST
 *   direction.to_vec(EAST)                        // (1, 0, 0)
 *
 * The directions are globals (SOUTH, EAST, NORTHWEST, ...), and also direction.SOUTH etc.
 *
 * Relative positions: "standing at `origin`, facing `facing`, go `forward`, `right` and `up`":
 *
 *   direction.relative_to(origin, direction.SOUTH, 3, -1, 2) // 3 forward, 1 left, 2 up
 *   direction.relative_to(origin, direction.SOUTH, vec(-1, 2, 3))
 *       // the same, as a local vector: x = right, y = up, z = forward
 *   direction.local(direction.SOUTH, 3, -1, 2)              // just the offset, without an origin
 *
 * Grids laid out along two directions `dirs` = [a, b] (a 2x2 tree, a farm's rows and columns):
 *
 *   direction.cell(origin, [EAST, SOUTH], 1, 2)   // 1 east and 2 south of origin
 *   direction.square(origin, [EAST, SOUTH])       // origin and the 3 other cells of its 2x2
 *   direction.snake(5, 3)                         // all cells { f, r } of a 5x3, back and forth
 *   direction.loop(4, 6)                          // the same, but ending beside where it started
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
    /** The compass point nearest to `dir`, for messages: "N", "NE", "E", ... */
    compass(dir) {
        return ["S", "SW", "W", "NW", "N", "NE", "E", "SE"][((Math.round(dir / 45) % 8) + 8) % 8]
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

    /** `origin` moved by local(facing, ...). Use .floor() or .center() on it for a block. */
    relative_to(origin, facing, forward = 0, right = 0, up = 0) {
        return vec.from(origin).add(direction.local(facing, forward, right, up))
    },

    /** `origin` moved `i` cells in direction dirs[0] and `j` in dirs[1]. */
    cell(origin, [a, b], i, j) {
        return vec.from(origin).add(direction.to_vec(a).scale(i)).add(direction.to_vec(b).scale(j))
    },

    /** The 2x2 that `origin` is the corner of, the others `dirs` away: [origin, a, b, a + b]. */
    square(origin, dirs) {
        return [[0, 0], [1, 0], [0, 1], [1, 1]].map(([i, j]) => direction.cell(origin, dirs, i, j))
    },

    /**
     * All cells { f, r } (forward, right) of a rectangle, back and forth from `corner` (one of its corners),
     * in rows along the longest side: each is beside the one before, and the last is a corner too.
     */
    snake(forward, right, corner = { f: 0, r: 0 }) {
        /** 0 .. n - 1, or back when starting from the far end. */
        const span = (n, from) => Array.from({ length: n }, (_, i) => from === 0 ? i : n - 1 - i)
        const along_forward = forward >= right
        const rows = along_forward ? span(right, corner.r) : span(forward, corner.f)
        const row = along_forward ? span(forward, corner.f) : span(right, corner.r)
        return rows.flatMap((across, i) => (i % 2 === 0 ? row : [...row].reverse())
            .map(along => along_forward ? { f: along, r: across } : { f: across, r: along }))
    },

    /**
     * All cells { f, r } of a rectangle from { f: 0, r: 0 }, like snake, but ending near where it started: the
     * first column is left for the way back.
     *
     *    1  2  3  4  5  6
     *   24 11 10  9  8  7
     *   23 12 13 14 15 16
     *   22 21 20 19 18 17
     *
     * It ends beside the start. With both sides odd that's impossible: then it ends 2 blocks from it, by
     * zigzagging through the first two rows. One block wide it's a line, ending at the far end.
     */
    loop(forward, right) {
        if (forward === 1 || right === 1) return direction.snake(forward, right)
        // an even number of rows, so the last one ends at the first column; if it can choose, the longest rows
        const along_forward = right % 2 === 0 && (forward % 2 !== 0 || forward >= right)
        const [rows, columns] = along_forward ? [right, forward] : [forward, right]
        /** @type {[number, number][]} */
        const path = []

        const odd = rows % 2 !== 0
        if (odd) {
            for (let c = 0; c < columns; c++) path.push(...(c % 2 === 0 ? [[0, c], [1, c]] : [[1, c], [0, c]]))
        } else path.push([0, 0])
        const first = odd ? 2 : 0
        /** Whether it goes away from the first column: the zigzag ends at the last one. */
        let away = !odd
        for (let row = first; row < rows; row++, away = !away) {
            for (let c = 1; c < columns; c++) path.push([row, away ? c : columns - c])
        }
        for (let row = rows - 1; row >= Math.max(first, 1); row--) path.push([row, 0])

        return path.map(([row, c]) => along_forward ? { f: c, r: row } : { f: row, r: c })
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
