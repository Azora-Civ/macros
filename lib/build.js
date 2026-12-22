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
 *   new build.OffStart(pos, NORTH, item("dirt"))    off a lodestone without sneaking, placing one north of it
 *
 * Positions may be functions, worked out when the node starts.
 */

/** Ticks the player has to stand still at the edge before a bridge places the next block. */
const EDGE_TICKS = 4
/** Ticks to hold use for one placement. */
const PLACE_TICKS = 2

/** Ticks to sneak before a sneaking use, so the server knows of the sneak when the use comes. */
const SNEAK_TICKS = 3

/**
 * Looks at `pos` and holds use for `ticks`: one use of what's held. With `sneak`, it sneaks for
 * SNEAK_TICKS first: pressed in the same tick, the use can reach the server before the sneak, and
 * then it uses the block looked at (opens a fence gate) instead of placing against it.
 */
function press(pos, ticks, sneak) {
    const use = new NestNode(new look.At(pos), new input.Hold(USE), new wait.Ticks(ticks))
    if (!sneak) return use
    return new input.Hold(SNEAK, new SequenceNode(new look.At(pos, new wait.Ticks(SNEAK_TICKS)), use))
}

/** `right`, `up` and `forward` of the middle of the block the player stands on, facing `facing`. */
function at(facing, right = 0, up = 0, forward = 0) {
    return vec.player().center().add(direction.local(facing, forward, right, up))
}

/** Half the player's width: how far its back edge is behind its middle. */
const HALF_WIDTH = 0.3
/** How far inside the block it stands on a `center` bridge aims, from that block's end. */
const AIM_INSIDE = 0.03
/** Where a `wall` bridge aims, from the middle of the wall it stands on: its post ends at 0.25. */
const WALL_AIM = 0.245

/**
 * Bridges `blocks` blocks in `dir`, from the origin: sneaking backwards (facing away from `dir`),
 * and whenever it stops at the edge, placing `block` (from hotbar `slot`) against the block it
 * stands on. Ends in the middle of the last block, which becomes the origin. Sneaks on every tick
 * it runs, also while it gets the next block in hand and right after a placement.
 *
 * It places looking back at `pitch`. With `center`, it looks instead at the end of the block it
 * stands on, halfway down it and on the bridge's middle line: sneaking stops the player with its
 * back edge over that end, so it aims just inside from there. For thin blocks (glass panes, whose
 * end is a post 1/8 wide in the middle of the block), which a fixed look misses as soon as the
 * player is a bit off the middle or stops short of the block's edge. Only the placement looks
 * there: walking still looks back at the fixed pitch.
 *
 * With `wall`, for wall blocks (cobblestone_wall, ...), standing on one: like `center`, but the
 * player stands half a block above the wall's visible top, so it looks at a fixed point: the end
 * of the wall it stands on, halfway up.
 */
class Bridge extends ActionNode {
    constructor(dir, blocks, block, { slot = 4, pitch = 80, eps = 0.08, center = false, wall = false } = {}) {
        super()
        this.dir = dir
        this.blocks = blocks
        this.block = block
        this.slot = slot
        this.pitch = pitch
        this.eps = eps
        this.center = center
        this.wall = wall
    }

    /** Where a `center` or `wall` placement looks, from the bridge's start (the middle of the origin block). */
    aim(start) {
        const ahead = direction.to_vec(this.dir)
        const along = vec.player().sub(start).dot(ahead)
        // at the edge of a wall the player's middle is 0.55 past the wall's: floor gives that wall
        if (this.wall) return start.add(ahead.scale(Math.floor(along) + WALL_AIM)).with({ y: vec.player().y - 1 })
        return start.add(ahead.scale(along - HALF_WIDTH - AIM_INSIDE)).with({ y: vec.feet_y() - 0.5 })
    }

    tick() {
        input.want(SNEAK)
        return super.tick()
    }

    *run() {
        const blocks = resolve(this.blocks)
        if (blocks <= 0) return
        const start = move.origin().center()
        const target = start.add(direction.to_vec(this.dir).scale(blocks))
        const back = direction.back(this.dir)
        const holder = new inventory.MoveTo(this.block, this.slot, { select: true })

        let last_pos = vec.player()
        let still_since = runner.ticks()
        let placed = 0
        while (!move.reached(target, this.eps)) {
            look.want({ yaw: back, pitch: 78 })
            move.steer(target, this.eps, false)

            const pos = vec.player()
            if (pos.distance(last_pos) > 0.02) {
                last_pos = pos
                still_since = runner.ticks()
            } else if (runner.ticks() - still_since >= EDGE_TICKS) {
                // stuck at the edge: place the next block
                if (++placed > blocks + 5) throw new Error(`Couldn't bridge ${blocks} blocks; is ${this.block} placeable here?`)
                if ((yield* run_node(holder)) === Status.FAILURE) return Status.FAILURE
                const exact = this.center || this.wall
                const aim = exact ? this.aim(start) : { yaw: back, pitch: this.pitch }
                if (exact) {
                    // turn first: the use must go out with the crosshair on that end
                    const turned = runner.ticks() + look.AIM_TICKS
                    while (runner.ticks() < turned) {
                        look.want(aim)
                        yield
                    }
                }
                const until = runner.ticks() + PLACE_TICKS
                while (runner.ticks() < until) {
                    input.want(USE)
                    look.want(aim)
                    yield
                }
                still_since = runner.ticks()
            }
            yield
        }
        move.set_origin(target)
    }
}

/**
 * Places `block` (hotbar `slot`) under itself while jumping: `height` blocks up, one jump per
 * block. Whether a block was placed is only known by where the player lands: one higher, or back
 * where it jumped from (then it jumps again, up to `tries` times). The block is held with
 * inventory.Holding: a stack used up mid-way is swapped for the next one. Fails when it can't
 * jump (something over its head), a block won't go down, or there are none left.
 */
class Pillar extends ActionNode {
    constructor(height, block, { slot = 4, tries = 3, timeout_ticks = 30 } = {}) {
        super()
        this.height = height
        this.block = block
        this.slot = slot
        this.tries = tries
        this.timeout_ticks = timeout_ticks
    }

    *run() {
        const height = resolve(this.height)
        if (height <= 0) return
        const node = this
        return yield* run_node(new inventory.Holding(this.block, this.slot, new ActionNode(function* pillar() {
            yield* node.climb(height)
        })))
    }

    /** Up `height` blocks, the block already held. */
    *climb(height) {
        const feet = vec.feet_y
        const yaw = Player.getPlayer().getYaw()
        const target_y = feet() + height
        let fails = 0
        while (feet() < target_y) {
            const from = feet()

            // up: jump, use held, until the feet are clear above the next block
            const deadline = runner.ticks() + this.timeout_ticks
            while (vec.player().y < from + 1.05) {
                if (runner.ticks() > deadline) throw new Error(`Couldn't jump at ${vec.player().floor()}; something over its head?`)
                look.want({ yaw, pitch: 90 })
                input.want(JUMP, USE)
                yield
            }
            // down: no jump, use still held, until it has landed (no height change for a while)
            yield* landed(() => {
                look.want({ yaw, pitch: 90 })
                input.want(USE)
            }, this.timeout_ticks)

            if (feet() > from) continue // landed on the new block
            if (++fails >= this.tries) throw new Error(`Couldn't place ${this.block} under itself at ${vec.player().floor()}`)
        }
        move.here()
    }
}

/** Ticks the height must stay the same to count as standing. */
const LANDED_TICKS = 2

/** Waits until the player has landed: its height unchanged for LANDED_TICKS, doing `each` every tick. */
function* landed(each = () => {}, timeout_ticks = 40) {
    const deadline = runner.ticks() + timeout_ticks
    let last_y = vec.player().y
    let since = runner.ticks()
    while (runner.ticks() - since < LANDED_TICKS) {
        if (runner.ticks() > deadline) throw new Error("Didn't land")
        const y = vec.player().y
        if (Math.abs(y - last_y) > 0.001) {
            last_y = y
            since = runner.ticks()
        }
        each()
        yield
    }
}

/** Holds `block` in hotbar `slot`, looks at `pos` and presses use once: places it there. */
class Place extends SequenceNode {
    constructor(block, slot, pos, { sneak = false } = {}) {
        super(new inventory.Holding(block, slot, press(pos, PLACE_TICKS, sneak)), new wait.Ticks(1))
    }
}

/** Looks at `pos` and presses use for `ticks` (with what's held: a hoe, seeds, a bucket, ...). */
class Use extends SequenceNode {
    constructor(pos, { ticks = PLACE_TICKS, sneak = false } = {}) {
        super(press(pos, ticks, sneak), new wait.Ticks(1))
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

/**
 * How far past the middle of the start block OffStart stands to place the first block: its middle
 * off the block (sneaking with its middle on a lodestone rides the elevator down), its back
 * edge still on it (past 0.8 it falls). A tap of the key moves it about 0.22 from standing.
 */
const OVER_EDGE = 0.52
const MAX_TAPS = 10
/** Ticks without moving that count as standing still, after a tap. */
const STILL_TICKS = 2
/** Where the first block is clicked: on the start block's end, this far to the side of the middle (missing a pane already there, whose post is in the middle) and down from its top. */
const FIRST_SIDE = 0.25
const FIRST_DOWN = 0.3

/**
 * Off the start block (a lodestone) without sneaking (see OVER_EDGE): walks to `start` (the middle
 * of its top), then backwards in taps, one tick of the key each and then standing still, until its
 * middle is past the edge in `dir`, and places `block` (from hotbar `slot`) against the start
 * block's end there. Whether it went down shows when bridging from there: sneaking, it stops at
 * the edge and places it again.
 */
class OffStart extends SequenceNode {
    constructor(start, dir, block, slot = 4) {
        const ahead = direction.to_vec(dir)
        const back = { yaw: direction.back(dir), pitch: 78 }
        super(
            new look.Forward(new move.To(start)),
            new ActionNode(function* over_edge() {
                const past = () => vec.player().sub(start).dot(ahead)
                for (let taps = 0; past() < OVER_EDGE; taps++) {
                    if (taps >= MAX_TAPS) throw new Error("Couldn't step over the edge of the start block")
                    look.want(back)
                    input.want(BACKWARD)
                    yield
                    let last = vec.player()
                    for (let still = 0; still < STILL_TICKS;) {
                        look.want(back)
                        yield
                        still = vec.player().distance(last) < 0.002 ? still + 1 : 0
                        last = vec.player()
                    }
                }
            }),
            new Place(block, slot, () => start.add(ahead.scale(0.5))
                .add(direction.to_vec(direction.right(dir)).scale(FIRST_SIDE))
                .add(vec(0, -FIRST_DOWN, 0))),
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
    OffStart,
}
