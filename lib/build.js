/*
 * Building, blind: blocks are placed by looking and pressing use, and a placement is only known to
 * have worked by the player being able to walk on.
 *
 *   build.at(NORTH, 1, 0, 2)                        1 right, 0 up, 2 forward of the block the player
 *                                                   stands on (its middle, at foot height), facing north
 *   new build.Bridge(NORTH, 5, item("dirt"))        sneak backwards 5 blocks north, placing as it goes
 *   new build.Pillar(2, item("dirt"))               jump and place under itself: 2 blocks up
 *   new build.Place(item("dirt"), 4, () => pos)     look at pos and place one there (from hotbar slot 4)
 *   new build.Use(() => pos)                        look at pos and press use (a hoe, a bucket, ...)
 *   new build.StepUp(NORTH)                         jump up one block, onto the block north
 *
 * Positions may be functions, worked out when the node starts.
 */

/** How long the player has to stand still at the edge before a bridge places the next block. */
const EDGE_MS = 200
/** How long to hold use for one placement. */
const PLACE_MS = 100

/** `right`, `up` and `forward` of the middle of the block the player stands on, facing `facing`. */
function at(facing, right = 0, up = 0, forward = 0) {
    return vec.player().center().add(direction.local(facing, forward, right, up))
}

/**
 * Bridges `blocks` blocks in `dir`, from the origin: sneaking backwards (facing away from `dir`),
 * and whenever it stops at the edge, placing `block` (from hotbar `slot`) against the block it
 * stands on. Ends in the middle of the last block, which becomes the origin.
 */
class Bridge extends ActionNode {
    constructor(dir, blocks, block, { slot = 4, pitch = 80, eps = 0.08 } = {}) {
        super()
        this.dir = dir
        this.blocks = blocks
        this.block = block
        this.slot = slot
        this.pitch = pitch
        this.eps = eps
    }

    *run() {
        const blocks = resolve(this.blocks)
        if (blocks <= 0) return
        const target = move.origin().add(direction.to_vec(this.dir).scale(blocks)).center()
        const back = direction.back(this.dir)
        const holder = new inventory.MoveTo(this.block, this.slot, { select: true })

        let last_pos = vec.player()
        let still_since = runner.time()
        let placed = 0
        while (!move.reached(target, this.eps)) {
            input.want(SNEAK)
            look.want({ yaw: back, pitch: 78 })
            move.steer(target, this.eps, false)

            const pos = vec.player()
            if (pos.distance(last_pos) > 0.02) {
                last_pos = pos
                still_since = runner.time()
            } else if (runner.time() - still_since >= EDGE_MS) {
                // stuck at the edge: place the next block
                if (++placed > blocks + 5) throw new Error(`Couldn't bridge ${blocks} blocks; is ${this.block} placeable here?`)
                yield* holder.run()
                const until = runner.time() + PLACE_MS
                while (runner.time() < until) {
                    input.want(SNEAK, USE)
                    look.want({ yaw: back, pitch: this.pitch })
                    yield
                }
                still_since = runner.time()
            }
            yield
        }
        move.set_origin(target)
    }
}

/** Places `block` (hotbar `slot`) under itself while jumping: `height` blocks up. */
class Pillar extends ActionNode {
    constructor(height, block, { slot = 4, timeout_ms = 2000 } = {}) {
        super()
        this.height = height
        this.block = block
        this.slot = slot
        this.timeout_ms = timeout_ms
    }

    *run() {
        const height = resolve(this.height)
        if (height <= 0) return
        yield* new inventory.MoveTo(this.block, this.slot, { select: true }).run()

        const target_y = Math.floor(vec.player().y) + height
        const deadline = runner.time() + this.timeout_ms * height
        const yaw = Player.getPlayer().getYaw()
        while (Math.floor(vec.player().y + 0.01) < target_y) {
            if (runner.time() > deadline) throw new Error(`Couldn't pillar up ${height} blocks`)
            look.want({ yaw, pitch: 90 })
            input.want(JUMP, USE)
            yield
        }
        const until = runner.time() + 300 // land on the last block
        while (runner.time() < until) {
            look.want({ yaw, pitch: 90 })
            yield
        }
        move.here()
    }
}

/** Holds `block` in hotbar `slot`, looks at `pos` and presses use once: places it there. */
class Place extends SequenceNode {
    constructor(block, slot, pos, { sneak = false } = {}) {
        super(new NestNode(
            new inventory.Holding(block, slot),
            new look.At(pos),
            new input.Hold(USE, ...(sneak ? [SNEAK] : [])),
            new wait.Millis(PLACE_MS),
        ), new wait.Millis(50))
    }
}

/** Looks at `pos` and presses use for `ms` (with what's held: a hoe, seeds, a bucket, ...). */
class Use extends SequenceNode {
    constructor(pos, { ms = PLACE_MS, sneak = false } = {}) {
        super(new NestNode(
            new look.At(pos),
            new input.Hold(USE, ...(sneak ? [SNEAK] : [])),
            new wait.Millis(ms),
        ), new wait.Millis(50))
    }
}

/** Jumps up onto the block one step in `dir` (one higher than where it stands). */
class StepUp extends SequenceNode {
    constructor(dir) {
        const state = {}
        super(
            new ActionNode(() => { state.y = Math.floor(vec.player().y) + 1 }),
            new move.JumpTo(() => state.y, new move.Dir(dir, 1)),
            new ActionNode(() => move.here()),
        )
    }
}

module.exports = {
    at,
    Bridge,
    Pillar,
    Place,
    Use,
    StepUp,
}
