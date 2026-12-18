/*
 * Where the camera points. Look decorators say where to look every tick their child is ticked;
 * after the tick, this module's action points the camera there. It does so every pass, which
 * keeps the camera locked. When nested, the innermost decorator wins (it is ticked last).
 * When no look decorator is ticked, the camera is left alone.
 *
 *   new look.Towards(direction.SOUTH, 50, child)   a direction (yaw) and pitch (either can be a function, called every tick)
 *   new look.At(vec(10, 65, 20), child)         a position
 *   new look.At(() => target_or_null(), child)  a position worked out every tick; null: don't steer
 *   new look.Lock(child)                        keep looking where it looked when the child started
 *   new look.Forward(child)                     look where move is walking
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
            const target = typeof pos === "function" ? pos() : pos
            if (target) wanted = target
        }, child)
    }
}

/** Keeps looking where the player looked when its child started. */
class Lock extends DecoratorNode {
    /** The angles taken when the child started; null while not running. */
    angles = null

    constructor(child) {
        super(null, child)
        this.fn = () => {
            if (!this.angles) {
                const player = Player.getPlayer()
                if (!player) return
                this.angles = { yaw: player.getYaw(), pitch: player.getPitch() }
            }
            wanted = this.angles
        }
    }

    tick() {
        const status = super.tick()
        if (status !== Status.RUNNING) this.angles = null // look again next time it starts
        return status
    }

    halt() {
        this.angles = null
        super.halt()
    }
}

/**
 * Looks where move is walking (at eye height, so straight ahead) while its child runs.
 * Within 0.3 blocks of the target, or when not walking, it doesn't steer: up close the angle
 * swings wildly.
 */
class Forward extends At {
    constructor(child) {
        super(() => {
            const target = move.target()
            const player = Player.getPlayer()
            if (!target || !player || move.reached(target, 0.25)) return null
            return { x: target.x, y: player.getEyePos().y, z: target.z }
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

runner.actions.push(apply)

module.exports = {
    AIM_TICKS,
    want,
    Towards,
    At,
    Lock,
    Forward,
    target,
}
