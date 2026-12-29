/*
 * Building, blind: blocks are placed by looking and pressing use, and a placement is only known to
 * have worked by the player being able to walk on.
 *
 *   build.at(NORTH, 1, 0, 2)                        1 right, 0 up, 2 forward of the block the player
 *                                                   stands on (its middle, at foot height), facing north
 *   new build.Bridge(NORTH, 5, item("dirt"))        sneak backwards 5 blocks north, placing as it goes
 *   new build.Pillar(2, item("dirt"))               jump and place under itself: 2 blocks up
 *   new build.Cover(item("_carpet"), 5)             jump and lay a carpet on the block it stands on
 *   new build.Place(item("dirt"), 4, () => pos)     look at pos and place one there (from hotbar slot 4)
 *   new build.Use(() => pos)                        look at pos and press use (a hoe, a bucket, ...)
 *   new build.Plant(row, NORTH, { hoe, seeds })     till and plant a row of blocks, walking north over it
 *   new build.StepUp(NORTH)                         jump up one block, onto the block north
 *   new build.OffStart(pos, NORTH, item("dirt"))    off a lodestone without sneaking, placing one north of it
 *
 * Positions may be functions, worked out when the node starts.
 */

/** Ticks the player has to stand still at the edge before a bridge places the next block. */
const EDGE_TICKS = 4
/** A `thin` bridge knows it's at the edge once its middle is this far past the middle of the block it stands on: standing still for a tick is enough there. */
const AT_EDGE = 0.7
/** This close to the middle of a block, along the bridge, it's standing on it (see `on`). */
const AT_MIDDLE = 0.15
/** Ticks for one placement: a bridge holds use for this long, press() looks there for this long. */
const PLACE_TICKS = 2

/** Ticks to sneak before a sneaking use, so the server knows of the sneak when the use comes. */
const SNEAK_TICKS = 3

/**
 * Looks at `pos` for `ticks` and clicks use once: one use of what's held. A click, not a hold: a
 * held key can be pressed again (see lib/input.js), and a second use closes a fence gate. With `sneak`, it sneaks for
 * SNEAK_TICKS first: pressed in the same tick, the use can reach the server before the sneak, and
 * then it uses the block looked at (opens a fence gate) instead of placing against it.
 */
function press(pos, ticks, sneak) {
    const use = new NestNode(new look.At(pos), new input.Keys({ [USE]: input.ONCE }), new wait.Ticks(ticks))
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
/** Where a `post` bridge aims, from the middle of the block it stands on: just inside the end of its post. */
const POST_AIM = { wall: 0.245, fence: 0.12 }
/** Where a `thin` bridge aims: just inside the end of the block it stands on, this far below its top. */
const THIN_AIM = 0.495
const THIN_DOWN = 0.1
/** Farmland is 1/16 lower than a full block (and a hair more, for rounding). */
const FARMLAND_DOWN = 1 / 16 + 0.01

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
 * With `post` "wall" or "fence", for bridging those (cobblestone_wall, oak_fence, ...), standing on
 * one: like `center`, but the player stands half a block above its visible top, so it looks at a
 * fixed point: the end of the one it stands on, halfway up.
 *
 * With `thin`, for a floor with closed trapdoors in the top half of their block (3/16 thick) among
 * full blocks: it looks straight back at the end of the block it stands on, just below its top. A
 * trapdoor placed that way goes in the top half too.
 *
 * `block` and `slot` may be functions of which block it is (1 is the first one placed).
 *
 * `on(i)` gives a node to run when the player stands on the middle of block i (a carpet laid under
 * itself), or null; 0 is the block it starts from. The bridge waits there, sneaking, until it's
 * done. When it fails, so does the bridge.
 */
class Bridge extends ActionNode {
    constructor(dir, blocks, block, { slot = 4, pitch = 80, eps = 0.08, center = false, post = null, thin = false, on = null } = {}) {
        super()
        this.dir = dir
        this.blocks = blocks
        this.block = block
        this.slot = slot
        this.pitch = pitch
        this.eps = eps
        this.center = center
        /** @type {"wall" | "fence" | null} */
        this.post = post
        this.thin = thin
        /** @type {((i: number) => BaseNode | null) | null} */
        this.on = on
    }

    /** Where a `center`, `post` or `thin` placement looks, from the bridge's start (the middle of the origin block). */
    aim(start) {
        const ahead = direction.to_vec(this.dir)
        const along = vec.player().sub(start).dot(ahead)
        // at the edge the player's middle is less than a block past the middle of the block it stands on: floor gives that one
        const on = Math.floor(along)
        if (this.post) return start.add(ahead.scale(on + POST_AIM[this.post])).with({ y: vec.player().y - 1 })
        // straight back from where the player is, not at the middle line: that would turn it, and make it drift sideways
        // (a carpet stood on doesn't count, farmland being lower does)
        if (this.thin) return vec.player().add(ahead.scale(on + THIN_AIM - along)).with({ y: Math.min(vec.player().y, Math.floor(vec.player().y + FARMLAND_DOWN)) - THIN_DOWN })
        return start.add(ahead.scale(along - HALF_WIDTH - AIM_INSIDE)).with({ y: vec.feet_y() - 0.5 })
    }

    tick() {
        input.want(SNEAK)
        return super.tick()
    }

    /** Gets block `i` in hand. */
    holder(i) {
        const of = (value) => typeof value === "function" ? value(i) : value
        return new inventory.MoveTo(of(this.block), of(this.slot), { select: true })
    }

    *run() {
        const blocks = resolve(this.blocks)
        if (blocks <= 0) return
        const start = move.origin().center()
        const ahead = direction.to_vec(this.dir)
        const target = start.add(ahead.scale(blocks))
        const back = direction.back(this.dir)
        /** How far the player's middle is from the start, along the bridge. */
        const along = () => vec.player().sub(start).dot(ahead)

        let last_pos = vec.player()
        let still_since = runner.ticks()
        /** Whether it moved since the last placement: before that, standing still says nothing yet. */
        let moved = false
        let placed = 0
        /** The last block `on` was asked for. */
        let stood_on = -1
        for (;;) {
            const i = Math.round(along())
            if (this.on && i > stood_on && Math.abs(along() - i) < AT_MIDDLE) {
                stood_on = i
                const work = this.on(i)
                if (work) {
                    if ((yield* run_node(work)) === Status.FAILURE) return Status.FAILURE
                    last_pos = vec.player()
                    still_since = runner.ticks()
                }
            }
            if (move.reached(target, this.eps)) break
            look.want({ yaw: back, pitch: 78 })
            move.steer(target, this.eps, false)

            const pos = vec.player()
            const at_edge = this.thin && moved && along() - Math.floor(along()) > AT_EDGE
            if (pos.distance(last_pos) > 0.02) {
                last_pos = pos
                still_since = runner.ticks()
                moved = true
            } else if (runner.ticks() - still_since >= (at_edge ? 1 : EDGE_TICKS)) {
                // stuck at the edge: place the next block
                if (++placed > blocks + 5) throw new Error(`Couldn't bridge ${blocks} blocks; is ${resolve_block(this.block)} placeable here?`)
                if ((yield* run_node(this.holder(Math.floor(along()) + 1))) === Status.FAILURE) return Status.FAILURE
                const exact = this.center || this.post || this.thin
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
                    if (this.thin) move.steer(target, this.eps, false) // on as soon as the block is there
                    yield
                }
                last_pos = vec.player()
                still_since = runner.ticks()
                moved = false
            }
            yield
        }
        move.set_origin(target)
    }
}

/** A block for messages, also when it differs per block. */
const resolve_block = (block) => typeof block === "function" ? "what it places" : block

/**
 * Places `block` (hotbar `slot`) under itself while jumping: `height` blocks up, one jump per
 * block. Whether a block was placed is only known by where the player lands: one higher, or back
 * where it jumped from (then it jumps again, up to `tries` times). The block is held with
 * inventory.Holding: a stack used up mid-way is swapped for the next one (not for a single block: there
 * placing the last one would look like running out). Fails when it can't
 * jump (something over its head), a block won't go down, or there are none left.
 *
 * With `post`, for fences: looking straight down it only sees the post of the one it stands on (1/8 to
 * each side of the middle), so before each jump it gets right above that, and stands still.
 */
class Pillar extends ActionNode {
    constructor(height, block, { slot = 4, tries = 3, timeout_ticks = 30, post = false } = {}) {
        super()
        this.height = height
        this.block = block
        this.slot = slot
        this.tries = tries
        this.timeout_ticks = timeout_ticks
        this.post = post
    }

    *run() {
        const height = resolve(this.height)
        if (height <= 0) return
        const node = this
        if (height === 1) {
            if ((yield* run_node(new inventory.MoveTo(this.block, this.slot, { select: true }))) === Status.FAILURE) return Status.FAILURE
            return yield* this.climb(height)
        }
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
            if (this.post) yield* settle(vec.player().center())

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

/** How far off the middle settle leaves the player, each way: a tap while sneaking moves it about 0.065. */
const SETTLE_EPS = 0.04
const SETTLE_TAPS = 40

/** Gets the player right on the middle of `target`, standing still: sneaking, in taps of a tick each. */
function* settle(target) {
    for (let taps = 0; ; taps++) {
        // where it comes to rest
        let last = vec.player()
        for (let still = 0; still < STILL_TICKS;) {
            input.want(SNEAK)
            yield
            still = vec.player().distance(last) < 0.002 ? still + 1 : 0
            last = vec.player()
        }
        // move lets go of a key within eps / sqrt(2) along its axis: both within SETTLE_EPS is there
        if (move.reached(target, SETTLE_EPS * Math.SQRT2 - 0.05)) return
        if (taps >= SETTLE_TAPS) throw new Error(`Couldn't get to the middle of ${target.floor()}`)
        input.want(SNEAK)
        move.steer(target, SETTLE_EPS)
        yield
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

/** Cover clicks once its feet are this far up: clear of what it lays, and too low for a second one on top of it. */
const COVER_UP = 0.2
/** Landing at least this much higher than it jumped from, there's something under it (a carpet is 1/16). */
const COVER_HEIGHT = 0.03

/**
 * Lays `block` (a carpet, from hotbar `slot`) on the block it stands on: sneaking (else it would open
 * a trapdoor) it jumps, and clicks once on the way up. Whether it's there shows in the height it
 * lands at; if not it jumps again, up to `tries` times. Only when there's none yet: it would go on top.
 */
class Cover extends ActionNode {
    constructor(block, slot = 4, { tries = 3, timeout_ticks = 30 } = {}) {
        super()
        this.block = block
        this.slot = slot
        this.tries = tries
        this.timeout_ticks = timeout_ticks
    }

    tick() {
        input.want(SNEAK)
        return super.tick()
    }

    *run() {
        const from = vec.player().y
        const down = { yaw: Player.getPlayer().getYaw(), pitch: 90 }
        for (let i = 0; i < this.tries; i++) {
            // not Holding: laying the last one would look like running out
            if ((yield* run_node(new look.Towards(down.yaw, down.pitch, new inventory.MoveTo(this.block, this.slot, { select: true })))) === Status.FAILURE) return Status.FAILURE
            const deadline = runner.ticks() + this.timeout_ticks
            while (vec.player().y < from + COVER_UP) {
                if (runner.ticks() > deadline) throw new Error(`Couldn't jump at ${vec.player().floor()}; something over its head?`)
                look.want(down)
                input.want(JUMP)
                yield
            }
            const until = runner.ticks() + PLACE_TICKS
            while (runner.ticks() < until) {
                look.want(down)
                input.want(USE)
                yield
            }
            yield* landed(() => look.want(down), this.timeout_ticks)
            if (vec.player().y > from + COVER_HEIGHT) return
        }
        throw new Error(`Couldn't lay ${this.block} under itself at ${vec.player().floor()}`)
    }
}

/** Holds `block` in hotbar `slot`, looks at `pos` and presses use once: places it there. */
class Place extends SequenceNode {
    constructor(block, slot, pos, { sneak = false } = {}) {
        // not Holding: placing the last one would look like running out
        super(new inventory.MoveTo(block, slot, { select: true }), press(pos, PLACE_TICKS, sneak), new wait.Ticks(1))
    }
}

/** Looks at `pos` for `ticks` and presses use once (with what's held: a hoe, seeds, a bucket, ...). */
class Use extends SequenceNode {
    constructor(pos, { ticks = PLACE_TICKS, sneak = false } = {}) {
        super(press(pos, ticks, sneak), new wait.Ticks(1))
    }
}

/** Looking at a block, how long Plant keeps using the hoe and seeds before taking it as planted already (or not to be). The farmland has to come back from the server in between. */
const PLANT_TICKS = 20
/** How long it may take to get to where it sees the next block. */
const REACH_TICKS = 60
/** It sees the next block from at most this far before its middle, and this far beside it. */
const SEE_AHEAD = 2.3
const SEE_BESIDE = 0.35
const EYES = 1.62

/**
 * Tills and plants a row of blocks, walking over it in `dir`: `row` is the middles of their tops, in the
 * order it comes by them. It works each from the block before it, looking at it as soon as it can see it.
 * With the hoe in the main hand (hotbar `slot`) and the seeds in the off hand every click does what's
 * next: the hoe tills dirt, and does nothing to farmland, so then the seeds get used. A block
 * is done when a seed is gone, or after PLANT_TICKS.
 *
 * `skip(i)`: whether to leave block i of the row alone (done before, or nothing to plant on).
 * `done(i, took)` is called after each one, with whether it took a seed.
 */
class Plant extends ActionNode {
    /** @param {{ hoe: any, seeds: any, slot?: number, skip?: (i: number) => boolean, done?: (i: number, took: boolean) => void }} options */
    constructor(row, dir, { hoe, seeds, slot = 0, skip = () => false, done = () => {} }) {
        super()
        this.row = row
        this.dir = dir
        this.hoe = hoe
        this.seeds = seeds
        this.slot = slot
        this.skip = skip
        this.done = done
    }

    *run() {
        const row = resolve(this.row)
        const left = row.map((_, i) => i).filter(i => !this.skip(i))
        if (left.length === 0) return
        const stand = (i) => row[Math.max(0, i - 1)]
        if ((yield* run_node(new move.To(stand(left[0])))) === Status.FAILURE) return Status.FAILURE
        const node = this
        const status = yield* run_node(new inventory.Holding(this.hoe, this.slot, new ActionNode(function* plant_row() {
            for (const i of left) if ((yield* node.plant(i, row[i], stand(i))) === Status.FAILURE) return Status.FAILURE
        })))
        if (status === Status.FAILURE) return status
        move.set_origin(stand(left[left.length - 1]))
    }

    /** Block `i`, whose top's middle is `middle`, from `stand`. */
    *plant(i, middle, stand) {
        if ((yield* run_node(new inventory.MoveTo(this.seeds, 0, { scope: "offhand" }))) === Status.FAILURE) return Status.FAILURE
        const had = inventory.count(this.seeds)
        const took = () => inventory.count(this.seeds) < had
        const deadline = runner.ticks() + REACH_TICKS
        let seen = null
        while (!took()) {
            move.steer(stand)
            const pos = vec.player()
            const to = middle.sub(pos)
            const ahead = to.dot(direction.to_vec(this.dir))
            const beside = Math.abs(to.dot(direction.to_vec(direction.right(this.dir))))
            // by yaw and pitch: right above the block, looking at its middle would spin the camera
            look.want({ yaw: this.dir, pitch: Math.atan2(pos.y + EYES - middle.y, Math.max(0, ahead)) * 180 / Math.PI })
            if (ahead < SEE_AHEAD && ahead > -SEE_BESIDE && beside < SEE_BESIDE) {
                seen ??= runner.ticks()
                if (runner.ticks() - seen > PLANT_TICKS) break
                if (runner.ticks() - seen >= look.AIM_TICKS) input.want_state(USE, input.ALTERNATE)
            } else if (runner.ticks() > deadline) throw new Error(`Couldn't get to ${middle.floor()} to plant it`)
            yield
        }
        this.done(i, took())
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
    Cover,
    Place,
    Use,
    Plant,
    StepUp,
    OffStart,
}
