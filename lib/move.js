/*
 * Walking. move works out which movement keys to press; input presses them.
 *
 *   new move.Here()                              start from the block the player stands on
 *   new move.To(vec(10, 64, 20))                 walk there; SUCCESS when reached
 *   new move.Dir(direction.SOUTH, 5)             5 blocks south of the last destination
 *   new move.Relative(direction.SOUTH, 3, -1)    3 forward and 1 left of it, facing south
 *   new move.Into(area, box, { jump })           into the nearest block of box, while in area
 *   new move.Steer(pos, child)                   walk towards pos while the child runs
 *   new move.JumpTo(65, child)                   keep jumping while below y 65
 *   new move.Within(vec.box(a, b))               SUCCESS when the player is in that box
 *   new move.Elevator(2)                         ride a lodestone elevator 2 up (-2: down)
 *
 * Within is a condition: put it in a SequenceNode to check it once ("if here, do this"), or in
 * a ReactiveSequenceNode to check it every tick ("only while here").
 *
 * Relative moves start from the last destination (the origin), not from where the player
 * happens to be, so small errors don't add up. Positions can be functions, worked out when
 * the node starts (To, Dir, Relative) or every tick (Steer, JumpTo).
 *
 * To, Dir and Relative take options: { eps = 0.15, diagonal = true, stuck_ms = 2000 }.
 * They fail when the player moved less than 0.1 blocks in `stuck_ms` (0 turns that off).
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

/** Want the movement keys that bring the player closer to `target` this tick. */
function steer(target, eps = EPS, diagonal = true) {
    const player = Player.getPlayer()
    if (!player) return

    const offset = vec.from(target).sub(vec.player()).flat()
    const yaw = player.getYaw()
    let f = offset.dot(direction.to_vec(yaw)) // how far ahead the target is
    let r = offset.dot(direction.to_vec(direction.right(yaw))) // how far to the right

    if (!diagonal) {
        if (Math.abs(f) > Math.abs(r)) r = 0
        else f = 0
    }

    if (f > eps) input.want(FORWARD)
    if (f < -eps) input.want(BACKWARD)
    if (r > eps) input.want(RIGHT)
    if (r < -eps) input.want(LEFT)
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
    constructor(pos, { eps = EPS, diagonal = true, stuck_ms = 2000 } = {}) {
        super()
        this.pos = pos
        this.eps = eps
        this.diagonal = diagonal
        this.stuck_ms = stuck_ms
    }

    *run() {
        const target = vec.from(resolve(this.pos))
        origin = target
        current = target

        let last_pos = vec.player()
        let last_time = runner.time()

        try {
            while (!reached(target, this.eps)) {
                steer(target, this.eps, this.diagonal)

                if (this.stuck_ms && runner.time() - last_time >= this.stuck_ms) {
                    const pos = vec.player()
                    if (pos.distance(last_pos) < 0.1) throw new Error(`Stuck on the way to ${target}`)
                    last_pos = pos
                    last_time = runner.time()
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

/** Walks to direction.relative(facing, forward, right, up): relative to the origin. */
class Relative extends To {
    constructor(facing, forward = 0, right = 0, up = 0, options = {}) {
        super(() => direction.relative(facing, forward, right, up), options)
    }
}

/**
 * Walks into box `target`: to the middle of its block closest to the player, worked out every
 * tick (so it heads for the near side and follows when pushed around). Inside the box that's
 * the middle of the block it's in.
 *
 *   - there: returns `reached` (default SUCCESS)
 *   - not in box `active` (also when it starts outside it): FAILURE, quietly (not logged), so it
 *     can be one step of many that a ReactiveSelectorNode tries every tick
 *   - stuck (no progress for stuck_ms, see To): FAILURE, logged
 *
 * `jump` is a boolean or a function asked every tick: jump while it says so. Boxes can be
 * functions, worked out every tick. Takes To's options too.
 *
 *   new move.Into(vec.box(a, b), vec.box(c, d))
 *   new move.Into(farm_area, row, { jump: () => vec.player().y < 64 })
 *
 * A route: each step walks from its area into the next one, and reaching it hands over to the
 * next step (FAILURE); the last one ends it (SUCCESS). Ticked from the top every tick, whichever
 * step's area the player is in walks it on, so it also picks up halfway:
 *
 *   new ReactiveSelectorNode(
 *       new move.Into(hall, door, { reached: Status.FAILURE }),
 *       new move.Into(door, stairs, { reached: Status.FAILURE, jump: true }),
 *       new move.Into(stairs, roof),
 *   )
 */
class Into extends ActionNode {
    constructor(active, target, { eps = EPS, diagonal = true, stuck_ms = 2000, jump = false, reached = Status.SUCCESS } = {}) {
        super()
        this.active = active
        this.target = target
        this.eps = eps
        this.diagonal = diagonal
        this.stuck_ms = stuck_ms
        this.jump = jump
        this.reached = reached
    }

    *run() {
        let last_pos = vec.player()
        let last_time = runner.time()
        let target = null

        try {
            for (;;) {
                const box = resolve(this.target)
                target = box.clamp(vec.player()).center()
                if (reached(target, this.eps)) {
                    origin = target
                    return resolve(this.reached)
                }
                if (!resolve(this.active).contains(vec.player())) return Status.FAILURE
                // only a step that walks says where to (not one that's just checked and hands over)
                origin = target
                current = target

                steer(target, this.eps, this.diagonal)
                if (resolve(this.jump)) input.want(JUMP)

                if (this.stuck_ms && runner.time() - last_time >= this.stuck_ms) {
                    const pos = vec.player()
                    if (pos.distance(last_pos) < 0.1) throw new Error(`Stuck on the way to ${box}`)
                    last_pos = pos
                    last_time = runner.time()
                }

                yield
            }
        } finally {
            if (current === target) current = null // also when halted
        }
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

/**
 * SUCCESS when the player is in `box` (a vec.box, or a function returning one, worked out
 * each time it's checked). FAILURE otherwise, and while not in a world.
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
/** How long to hold jump / sneak for one ride, and how long to wait before pressing again. */
const ELEVATOR_PRESS_MS = 200
const ELEVATOR_RETRY_MS = 600

/**
 * Rides a lodestone elevator: `levels` up (jumping) or down (sneaking), one ride at a time, each
 * confirmed by the player's height changing. Stand on the lodestone. `levels` may be a function,
 * worked out when it starts. Afterwards the block the player stands on is the origin.
 * Fails when a ride doesn't happen within `timeout_ms`.
 *
 *   new move.Elevator(2)       two levels up
 *   new move.Elevator(-1)      one down
 */
class Elevator extends ActionNode {
    constructor(levels, { timeout_ms = 3000 } = {}) {
        super()
        this.levels = levels
        this.timeout_ms = timeout_ms
    }

    *run() {
        const levels = resolve(this.levels)
        const key = levels > 0 ? JUMP : SNEAK
        for (let ride = 0; ride < Math.abs(levels); ride++) {
            const start_y = vec.player().y
            const deadline = runner.time() + this.timeout_ms
            let press_at = runner.time()
            while (Math.abs(vec.player().y - start_y) < ELEVATOR_MIN_DY) {
                const now = runner.time()
                if (now > deadline) throw new Error(`The elevator didn't move (${ride} of ${Math.abs(levels)} rides done)`)
                if (now >= press_at + ELEVATOR_RETRY_MS) press_at = now // try again
                if (now < press_at + ELEVATOR_PRESS_MS) input.want(key)
                yield
            }
            // let go and land before the next ride
            const until = runner.time() + 250
            while (runner.time() < until) yield
        }
        here()
    }
}

module.exports = {
    To,
    Elevator,
    Dir,
    Relative,
    Into,
    Here,
    Steer,
    JumpTo,
    Within,
    origin: get_origin,
    /** Where the running To is walking to, or null. */
    target: () => current,
    here,
    set_origin,
    reached,
    steer,
}
