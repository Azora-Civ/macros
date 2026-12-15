/*
 * Badlands Obby: lava cauldrons over 14 walkways (x 9570, 9572, .. 9596; z 2111 .. 2150), filled
 * from dripstone. One pass snakes through them: the first walkway south, 2 east, the next north,
 * and so on, ending at (9596, 63, 2111).
 *
 * Along a walkway it walks the block centres, looking at the seam between the two cauldrons
 * above it (its own column and the one west of it, 3 up) at its own z, worked out every tick,
 * and clicks an empty bucket every other game tick.
 *
 * The lava buckets go into the water stream west of the walkway, which doesn't reach the ends:
 * it drops them DROP_BEFORE_END blocks before the end of each north walkway, looking the same
 * way, so it reaches the chest at the north end with room for buckets (a bucket filled with a
 * full inventory spills that way too, into the stream, so it never stops to empty it).
 *
 * Empty buckets come from the chests at the north end (eye height; each sits between a south
 * walkway and the north walkway east of it, so east of the one, west of the other): it tops up
 * at the start of every south walkway, enough for that one and the next. Out of empty buckets
 * anyway, it walks to the walkway's north end, takes more and walks back.
 *
 * It works out from its position which walkway it's on, and carries on from there: starting the
 * farm halfway, or running it again after a failure, never sends it back to the start.
 */

const FIRST_X = 9570
const WALKWAYS = 14
const SPACING = 2
const Y = 63
const NORTH_Z = 2111
const SOUTH_Z = 2150
/** Blocks from one end of a walkway to the other. */
const LENGTH = SOUTH_Z - NORTH_Z

/** Where to look, from the middle of the feet block (z: the player's own): between the cauldrons above. */
const AIM = vec(-0.5, 3.1, 0)
/** How many blocks before the end of a walkway it drops the lava buckets (the stream doesn't reach the end). */
const DROP_BEFORE_END = 4
/** How long walking may make no progress before it counts as stuck (move.To's default is 2 s). */
const STUCK_MS = 8000

const HOTBAR_SLOT = 1
/**
 * Empty buckets to click with: only stacks of 3 or more. The server turns a bucket into a lava
 * bucket late, so a click on the last one or two could place lava instead; it switches to the
 * next stack first (what the old script's "safety shield" did).
 */
const EMPTY = item("bucket").exact()
const BUCKETS = EMPTY.stacked(3)
const LAVA = item("lava_bucket").exact()
/**
 * How many empty buckets to carry after a restock: 12 stacks of 16. Two walkways take about 144
 * (2 cauldrons a column), and 2 a stack stay unused (see BUCKETS).
 */
const LOAD = 192

/** Walkway `i`: its x, and which way it's walked (even ones south, odd ones north). */
function walkway(i) {
    const x = FIRST_X + i * SPACING
    const south = i % 2 === 0
    const step = south ? 1 : -1 // along z
    const from = vec(x, Y, south ? NORTH_Z : SOUTH_Z)
    const to = vec(x, Y, south ? SOUTH_Z : NORTH_Z)
    return {
        south,
        step,
        from,
        to,
        drop: to.add(vec(0, 0, -step * DROP_BEFORE_END)),
        north_end: vec(x, Y, NORTH_Z),
        // between this south walkway and the next one, or the previous one and this north one
        chest: vec(south ? x + 1 : x - 1, Y + 1, NORTH_Z),
    }
}

/** The point to look at this tick: AIM from the middle of the feet block, at the player's own z. */
function aim() {
    const player = vec.player()
    const feet = vec(Math.floor(player.x) + 0.5, Math.floor(player.y + 0.01), Math.floor(player.z) + 0.5)
    return feet.add(AIM).with({ z: player.z })
}

/** Presses use every other game tick while the child runs: each press is a use, twice as often as holding it. */
const clicking = () => new DecoratorNode(() => {
    if (Math.floor(runner.time() / mining.TICK_MS) % 2 === 0) input.want(USE)
})

/** Throws every lava bucket into the stream, looking the harvesting way. */
const drop_lava = () => new NestNode(
    new look.At(aim),
    new SequenceNode(
        new wait.Millis(100), // let the camera turn first
        new inventory.DropAll(LAVA),
    ),
)

/**
 * Combines the partial stacks of empty buckets: clicking leaves small ones behind (it switches
 * stacks at 2), which together make stacks of 3 or more again.
 */
const combine = () => new inventory.Combine(EMPTY)

/** Tops up the empty buckets from a walkway's chest, standing at its north end. */
const restock = (w) => new SequenceNode(
    tasks.withdraw(w.chest, EMPTY.times(LOAD), { stand: w.north_end, partial: true }),
    combine(),
    new ConditionNode(() => inventory.count(BUCKETS) > 0),
)

/**
 * The walkway the player is on, by x: on a turn between two (x half way) the one it turns into.
 * Clamped to the farm.
 */
function current_walkway() {
    const i = Math.round((vec.player().x - 0.5 - FIRST_X) / SPACING)
    return Math.min(Math.max(i, 0), WALKWAYS - 1)
}

/** How far along walkway `w` (in blocks from its start) the player is. */
const along = (w) => (vec.player().z - (w.from.z + 0.5)) * w.step

/**
 * Walkway `i`, from wherever the player is on it (or from its start): restocks at the start of a
 * south walkway (its chest is right there), harvests, and on a north walkway drops the lava
 * buckets on the way. Out of buckets: restocks at its north end and comes back.
 */
function* harvest_walkway(i) {
    const w = walkway(i)
    const to = (pos) => new move.To(pos, { stuck_ms: STUCK_MS })

    /** Harvests on the way to `stop`; out of stacks of 3+, combines the small ones, or else restocks. */
    function* harvest_to(stop) {
        const harvest = new NestNode(
            // how far along, for the HUD: an ETA after a few blocks instead of a whole walkway
            new DecoratorNode(() => progress.set(Math.max(Math.floor(along(w)), 0), LENGTH, "Block")),
            new look.At(aim),
            new inventory.Holding(BUCKETS, HOTBAR_SLOT),
            clicking(),
            to(stop.center()),
        )
        while ((yield* run_node(harvest)) === Status.FAILURE) {
            if (inventory.count(BUCKETS) > 0) throw new Error(`Stuck on walkway ${i + 1} at ${vec.player().floor()}`)
            yield* run_node(combine())
            if (inventory.count(BUCKETS) > 0) continue
            const back = vec.player().floor().center()
            if ((yield* run_node(restock(w))) === Status.FAILURE) throw new Error("Out of empty buckets")
            if ((yield* run_node(to(back))) === Status.FAILURE) throw new Error(`Couldn't get back to ${back}`)
        }
    }

    progress.set(i, WALKWAYS, "Walkway") // one task name, so it learns an ETA
    const on_it = Math.floor(vec.player().x) === w.from.x
    if (!on_it && (yield* run_node(to(w.from.center()))) === Status.FAILURE) throw new Error(`Couldn't get to walkway ${i + 1}`)

    if (w.south && along(w) < 1) { // at its start: top up for this walkway and the next
        if ((yield* run_node(restock(w))) === Status.FAILURE) throw new Error("Out of empty buckets")
    } else {
        yield* run_node(combine()) // keeps the small stacks from piling up
    }
    // north walkways only: then the next chest (at the start of the next walkway) finds room.
    // Past the drop point already (resumed there): it carries them on to the next north walkway
    if (!w.south && along(w) < LENGTH - DROP_BEFORE_END) {
        yield* harvest_to(w.drop)
        yield* run_node(drop_lava())
    }
    yield* harvest_to(w.to)
}

/** The farm: every walkway, the turns between them and the chest spots (blocks the feet can be in). */
const AREA = vec.box(walkway(0).north_end, vec(FIRST_X + (WALKWAYS - 1) * SPACING, Y + 3, SOUTH_Z))

module.exports = {
    name: "Badlands Obby",
    announce: false, // no "started/finished" in the group

    area: AREA,

    // only while in the farm (outside it, failing asks for help instead of walking off). Where it
    // is says which walkway it's on: starting (or running again after a failure) it carries on
    // from there, never back from the first
    tree: () => new help.Guard(
        "Badlands Obby",
        () => AREA.contains(vec.player()) ? null : `Outside the farm, at ${vec.player().floor()}`,
        new ActionNode(function* badlands_obby() {
            for (let i = current_walkway(); i < WALKWAYS; i++) yield* harvest_walkway(i)
        }),
    ),
}
