/*
 * Walking. move works out which movement keys to press; input presses them.
 *
 *   new move.Here()                              start from the block the player stands on
 *   new move.To(vec(10, 64, 20))                 walk there; SUCCESS when reached
 *   new move.Dir(direction.SOUTH, 5)             5 blocks south of the last destination
 *   new move.Steer(pos, child)                   walk towards pos while the child runs
 *   new move.JumpTo(65, child)                   keep jumping while below y 65
 *   new move.Run(child)                          sprint while the child runs (otherwise the bot never does)
 *   new move.Within(vec.box(a, b))               SUCCESS when the player is in that box
 *   new move.StayIn(box, child, { back })        child, only inside box: left it, walks back and starts it again
 *   new move.Elevator(2)                         ride a lodestone elevator 2 up (-2: down)
 *
 * Within is a condition: put it in a SequenceNode to check it once ("if here, do this"), or in
 * a ReactiveSequenceNode to check it every tick ("only while here").
 *
 * Relative moves start from the last destination (the origin), not from where the player
 * happens to be, so small errors don't add up. Positions can be functions, worked out when
 * the node starts (To, Dir) or every tick (Steer, JumpTo).
 *
 * To and Dir take options: { eps = 0.15, diagonal = true, stuck_ticks = 40 }.
 * They fail when the player moved less than 0.1 blocks in `stuck_ticks` (0 turns that off).
 */
const EPS = 0.15

/** The last destination: where relative moves start from. */
let origin = null
/** Where the running To is walking to; null when no To runs. */
let current = null

/** Whether the player stands at `target` (height ignored). */
function reached(target, eps = EPS) {
    return vec.from(target).sub(vec.player()).flat().length() < eps + 0.05
}

/** Whether a move.Run asked for running this tick; otherwise sprinting is stopped. */
let running = false

/**
 * Stops the player sprinting. Pressing forward twice quickly (as steering does near a target)
 * starts a sprint in Minecraft, so it is turned off every tick no move.Run asks for it. Uses
 * the game's own player (setSprinting, or its intermediary name method_5728 in a released
 * game); logs once when neither exists.
 */
let sprint_warned = false
function stop_sprint(player) {
    const raw = player.getRaw()
    try {
        if (typeof raw.setSprinting === "function") raw.setSprinting(false)
        else raw.method_5728(false)
    } catch (e) {
        if (!sprint_warned) logger.info(`Can't stop sprinting: ${e}`)
        sprint_warned = true
    }
}

/** What steer asked for this tick ({ target, eps, diagonal }), or null; turned into keys by `apply`. */
let steering = null

/**
 * Walk towards `target` after this tick. Only the wish is kept here: the keys are worked out by
 * `apply`, after the camera turned, so they fit the camera they're pressed with (a look turning
 * this tick, or the mouse moved, can't send the player the wrong way). The last call in a tick wins.
 */
function steer(target, eps = EPS, diagonal = true) {
    steering = { target: vec.from(target), eps, diagonal }
}

/**
 * The action, after look.apply and before input.commit: want the movement keys that bring the
 * player closer to what steer asked for, from the camera as it is now. A key is let go within
 * eps / sqrt(2) along its axis, so with none pressed the player is within eps of the target,
 * which `reached` counts as there: it can't stop short of it.
 */
function apply() {
    const wish = steering
    const run = running
    steering = null
    running = false
    const player = Player.getPlayer()
    if (!player) return
    if (run) input.want(SPRINT)
    else stop_sprint(player)
    if (!wish) return

    const offset = wish.target.sub(vec.player()).flat()
    const yaw = player.getYaw()
    let f = offset.dot(direction.to_vec(yaw)) // how far ahead the target is
    let r = offset.dot(direction.to_vec(direction.right(yaw))) // how far to the right

    if (!wish.diagonal) {
        if (Math.abs(f) > Math.abs(r)) r = 0
        else f = 0
    }

    const axis_eps = wish.eps / Math.SQRT2
    if (f > axis_eps) input.want(FORWARD)
    if (f < -axis_eps) input.want(BACKWARD)
    if (r > axis_eps) input.want(RIGHT)
    if (r < -axis_eps) input.want(LEFT)
}

/** The last destination; throws when nothing set one yet (use move.Here or move.To first). */
function get_origin() {
    if (!origin) throw new Error("No origin to move relative to; use move.Here or move.To first")
    return origin
}

/** Make the middle of the block the player stands on the origin. */
function here() {
    origin = vec.player().center()
}

/** Make `pos` the origin: where relative moves start from. */
function set_origin(pos) {
    origin = vec.from(pos)
}

/** Walks to a position; SUCCESS when reached, FAILURE when stuck. */
class To extends ActionNode {
    constructor(pos, { eps = EPS, diagonal = true, stuck_ticks = 40 } = {}) {
        super()
        this.pos = pos
        this.eps = eps
        this.diagonal = diagonal
        this.stuck_ticks = stuck_ticks
    }

    *run() {
        const target = vec.from(resolve(this.pos))
        origin = target
        current = target

        let last_pos = vec.player()
        let last_time = runner.ticks()

        try {
            while (!reached(target, this.eps)) {
                steer(target, this.eps, this.diagonal)

                if (this.stuck_ticks && runner.ticks() - last_time >= this.stuck_ticks) {
                    const pos = vec.player()
                    if (pos.distance(last_pos) < 0.1) throw new Error(`Stuck on the way to ${target}`)
                    last_pos = pos
                    last_time = runner.ticks()
                }

                yield
            }
        } finally {
            if (current === target) current = null // also when halted
        }
    }
}

/** Walks `distance` blocks in `dir` from the origin, to the middle of that block. */
class Dir extends To {
    constructor(dir, distance, options = {}) {
        super(() => get_origin().add(direction.to_vec(dir).scale(distance)).center(), options)
    }
}

/** Makes the block the player stands on the origin; succeeds right away. */
class Here extends ActionNode {
    run() {
        here()
    }
}

/** Walks towards `pos` while its child runs; the child decides when it's done. */
class Steer extends DecoratorNode {
    constructor(pos, child, { eps = EPS, diagonal = true } = {}) {
        super(() => {
            const target = resolve(pos)
            if (target) steer(target, eps, diagonal)
        }, child)
    }
}

/** Walks to `pos` (within `eps`), then keeps standing there while `child` runs. */
class StandAt extends SequenceNode {
    constructor(pos, child, { eps = EPS } = {}) {
        super(new To(pos, { eps }), new Steer(pos, child))
    }
}

/**
 * SUCCESS when the player is in `box` (a vec.box, or a function returning one, worked out
 * each time it's checked). FAILURE otherwise (logged, with where it is: a reason when asking
 * for help), and while not in a world.
 */
class Within extends ConditionNode {
    constructor(box) {
        super(() => {
            if (!Player.getPlayer()) return false
            const b = resolve(box)
            const inside = b.contains(vec.player())
            ui.mark_box(b, inside) // debug drawing
            return inside
        })
    }
}

/**
 * Runs `child` while the player is in `box` (a vec.box, or a function giving one, checked every
 * tick). When it leaves (pushed, slipped off its block), the child is halted, it walks back to
 * `back` (a position or a function; default the nearest block of the box at the player's
 * height), and the child starts again from the beginning, so it must be one that can (a chop
 * samples again what's left; a tree farm plans again from where it is). The child's own SUCCESS
 * or FAILURE is this node's. Throws when it left more than `retries` times (default 3), or
 * can't get back (move.To stuck).
 *
 *   new move.StayIn(() => column, chop, { back: () => spot })
 */
class StayIn extends ActionNode {
    constructor(box, child, { back = null, retries = 3 } = {}) {
        super()
        this.box = box
        this.child = child
        this.back = back
        this.retries = retries
    }

    /** The box now, and whether the player is in it (drawn with debug on, like Within). */
    check() {
        const box = resolve(this.box)
        const inside = !!Player.getPlayer() && box.contains(vec.player())
        ui.mark_box(box, inside)
        return { box, inside }
    }

    *run() {
        let left = 0
        try {
            for (;;) {
                const { box, inside } = this.check()
                if (!inside) {
                    if (++left > this.retries) throw new Error(`Left the area ${box} ${left} times, at ${vec.player().floor()}`)
                    logger.debug(`Left the area ${box} at ${vec.player().floor()}: walking back in`)
                    const back = vec.resolved(this.back) ?? box.clamp(vec.player()).floor().center()
                    if ((yield* run_node(new To(back))) === Status.FAILURE) return Status.FAILURE
                    continue // checked again, then the child from the start
                }
                const status = tick_child(this)
                if (status !== Status.RUNNING) return status
                yield
                if (!this.check().inside) this.child.halt() // left: from the start once back
            }
        } finally {
            this.child?.halt()
        }
    }
}

/** Sprints while its child runs: holds the sprint key, and lets move.apply leave the sprint on. */
class Run extends DecoratorNode {
    constructor(child) {
        super(() => {
            running = true
        }, child)
    }
}

/** Keeps jumping while the player is below height `y` and its child runs. */
class JumpTo extends DecoratorNode {
    constructor(y, child) {
        super(() => {
            const player = Player.getPlayer()
            if (player && resolve(y) - player.getPos().y > 0.15) input.want(JUMP)
        }, child)
    }
}

/** How far the height has to change before an elevator ride counts (a jump alone is ~1.25). */
const ELEVATOR_MIN_DY = 1.9
/** Ticks to hold jump / sneak for one ride, and ticks to wait before pressing again. */
const ELEVATOR_PRESS_TICKS = 4
const ELEVATOR_RETRY_TICKS = 12

/**
 * Rides a lodestone elevator: `levels` up (jumping) or down (sneaking), one ride at a time, each
 * confirmed by the player's height changing. Stand on the lodestone. `levels` may be a function,
 * worked out when it starts. Afterwards the block the player stands on is the origin.
 * Fails when a ride doesn't happen within `timeout_ticks`.
 *
 *   new move.Elevator(2)       two levels up
 *   new move.Elevator(-1)      one down
 */
class Elevator extends ActionNode {
    constructor(levels, { timeout_ticks = 60 } = {}) {
        super()
        this.levels = levels
        this.timeout_ticks = timeout_ticks
    }

    *run() {
        const levels = resolve(this.levels)
        const key = levels > 0 ? JUMP : SNEAK
        for (let ride = 0; ride < Math.abs(levels); ride++) {
            const start_y = vec.player().y
            const deadline = runner.ticks() + this.timeout_ticks
            let press_at = runner.ticks()
            while (Math.abs(vec.player().y - start_y) < ELEVATOR_MIN_DY) {
                const now = runner.ticks()
                if (now > deadline) throw new Error(`The elevator didn't move (${ride} of ${Math.abs(levels)} rides done)`)
                if (now >= press_at + ELEVATOR_RETRY_TICKS) press_at = now // try again
                if (now < press_at + ELEVATOR_PRESS_TICKS) input.want(key)
                yield
            }
            yield* wait.ticks(5) // let go and land before the next ride
        }
        here()
    }
}

module.exports = {
    To,
    Elevator,
    Dir,
    Here,
    Steer,
    StandAt,
    JumpTo,
    Run,
    Within,
    StayIn,
    origin: get_origin,
    /** Where the running To is walking to, or null. */
    target: () => current,
    here,
    set_origin,
    reached,
    steer,
    apply,
}
