/*
 * Where the camera points. Look decorators say where to look every tick their child is ticked;
 * after the tick, this module's action points the camera there. It does so every pass, which
 * keeps the camera locked. When nested, the innermost decorator wins (it is ticked last).
 * When no look decorator is ticked, the camera is left alone.
 *
 *   new look.Towards(direction.SOUTH, 50, child)   a direction (yaw) and pitch (either can be a function, called every tick)
 *   new look.At(vec(10, 65, 20), child)         a position
 *   new look.At(() => target_or_null(), child)  a position worked out every tick; null: don't steer
 *   new look.Forward(child)                     look where move is walking, locked onto N, NE, E, ... when near one
 *   new look.Forward(child, { lock: false })    the same, exactly where it walks
 */

/**
 * Client ticks for the crosshair to follow a new aim: the camera turns right after a tick, but
 * the client works out what the crosshair is on in its own tick. Acting on it sooner (pick-block,
 * attack) acts on what the crosshair was on before.
 */
const AIM_TICKS = 1

/** Where to look after this tick: { yaw, pitch } or { x, y, z }; null leaves the camera alone. */
let wanted = null
/** The position looked at during the last tick (look.At), or null: for the debug drawing in ui. */
let last_target = null

/** Looks towards a direction (yaw) and pitch while its child runs. */
class Towards extends DecoratorNode {
    constructor(yaw, pitch, child) {
        super(() => {
            wanted = { yaw: resolve(yaw), pitch: resolve(pitch) }
        }, child)
    }
}

/**
 * Looks at a position while its child runs. `pos` is anything with x, y, z, or a function
 * returning one each tick; when that returns null, this decorator doesn't steer (an outer one may).
 */
class At extends DecoratorNode {
    constructor(pos, child) {
        super(() => {
            const target = resolve(pos)
            if (target) wanted = target
        }, child)
    }
}

/**
 * How close to where it walks (flat, blocks) look.Forward stops turning: up close a small step
 * sideways swings the angle a lot, and the movement keys follow the camera.
 */
const FORWARD_LOCK = 0.5

/** How near (degrees) look.Forward's way must be to a cardinal or ordinal direction to lock onto it. */
const DIRECTION_LOCK_DEGREES = 10

/** `yaw` locked onto the nearest cardinal or ordinal direction when within DIRECTION_LOCK_DEGREES, else as is. */
function lock_direction(yaw) {
    const nearest = direction.snap(yaw, 45)
    return Math.abs(direction.delta(yaw, nearest)) <= DIRECTION_LOCK_DEGREES ? nearest : yaw
}

/**
 * Looks where move is walking (level, so straight ahead) while its child runs. With `lock`
 * (default true) a way within DIRECTION_LOCK_DEGREES of N, NE, E, ... looks exactly that way.
 * Within FORWARD_LOCK of the target, or when not walking, it doesn't steer: the camera stays.
 */
class Forward extends At {
    constructor(child, { lock = true } = {}) {
        super(() => {
            const target = move.target()
            if (!target || !Player.getPlayer()) return null
            const way = vec.from(target).sub(vec.player()).flat()
            if (way.length() < FORWARD_LOCK) return null
            const yaw = direction.from_vec(way)
            return { yaw: lock ? lock_direction(yaw) : yaw, pitch: 0 }
        }, child)
    }
}

/**
 * Look there after this tick: { yaw, pitch } or a position. For nodes that decide where to look
 * themselves (like input.want); a look decorator ticked later in the same tick wins.
 */
function want(target) {
    wanted = target
}

/** The action: point the camera where this tick's decorators asked, then forget it. */
function apply() {
    const player = Player.getPlayer()
    if (wanted && player) {
        if ("yaw" in wanted) player.lookAt(wanted.yaw, wanted.pitch)
        else player.lookAt(wanted.x, wanted.y, wanted.z)
    }
    last_target = wanted && !("yaw" in wanted) ? vec.from(wanted) : null
    wanted = null
}

/** The position looked at during the last tick (a look.At), or null (none, or looking towards angles). */
function target() {
    return last_target
}

module.exports = {
    AIM_TICKS,
    want,
    Towards,
    At,
    Forward,
    target,
    apply,
}
