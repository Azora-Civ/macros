/*
 * Chops a dark oak (2x2 trunk) from the corner of it the bot stands in, without ever guessing the
 * tree's shape. Pick-block only says "a log somewhere on this ray", and under lag that's often a
 * closer log that came back; so instead of working out a height, a shift or where the branches
 * are, it checks every direction directly: for every column a dark oak can use (the footprint)
 * and every level of a band above its feet, it clears the ray to it (mining.Clear: chop until
 * pick-block finds no log). A closer log seen on the way is just chopped too.
 *
 * At each height (a stand):
 *   1. defoliate (from the second stand on; around the base there are no leaves in the way):
 *      hoe held, attack held, the camera turns round (`spin` degrees a second): leaves break
 *      instantly, logs don't, so the rays after this don't stop on leaves
 *   2. the fan: clear the ray to every footprint column (each one aimed at itself) for the band
 *      feet .. feet + band, aiming at the seam between two levels so one aim takes both logs;
 *      nearest first, then straight up its own column
 *   3. done when the top `empty` levels of the band had no log at all, twice (the second look a
 *      second later, for slow answers and logs coming back). That's enough without knowing the
 *      height: the trunk has no gaps, and branches hang below its top. Otherwise pillar up
 *      `step` blocks (logs, in its own column) and go again.
 * Then it goes straight down, mining only the pillar it stands on (the bands overlap, so every
 * level was already checked from two heights).
 *
 * The footprint, relative to the bot's corner (0, 0), i along `trunk[0]`, j along `trunk[1]`:
 * the 2x2, the trunk's shift (up to 2 one way), and the ring of branch columns around the 2x2:
 *
 *       j: -2 -1  0  1  2  3
 *   i = -2        .  .
 *   i = -1     .  .  .  .
 *   i =  0  .  .  B  T  .  .        B the bot, T trunk
 *   i =  1  .  .  T  T  .  .
 *   i =  2     .  .  .  .
 *   i =  3        .  .
 *
 * Only missing items (axe, hoe, logs to pillar with) fail it. Anything else that goes wrong (it
 * can't pillar on, a ray that won't clear) is said in chat, and it gives the tree up, but always
 * comes down first.
 *
 *   tasks.chop_dark_oak(item.tools.axe, { trunk: [EAST, SOUTH] })
 *
 * Meant as the `chop` of tasks.tree_basic, with tasks.plant_square as its `plant` (tree_farm does
 * that for dark_oak).
 *
 * @param {any} axe
 * @param {{ trunk: [number, number], log?: any, hoe?: any, band?: number, step?: number, empty?: number, max_stands?: number, pick_ms?: number, spin?: number }} options
 *   trunk: the directions from the bot's corner to the other trunk columns;
 *   band: levels above its feet checked per stand (default 4: feet .. feet + 4; more is out of
 *   reach for the far columns);
 *   step: blocks to pillar up between stands (default 3); empty: how many top levels of a band
 *   must be empty to be done (default 3);
 *   pick_ms: how long to wait for a pick-block answer (default 300; lower is faster, too low
 *   misses logs under lag); spin: how fast the hoe turns round, degrees a second (default 360)
 */
module.exports = function chop_dark_oak(axe, {
    trunk,
    log = item("dark_oak_log"),
    hoe = item.tools.hoe,
    band = 4,
    step = 3,
    empty = 3,
    max_stands = 6,
    pick_ms = 300,
    spin = 360,
}) {
    const [a, b] = trunk
    const LOG_SLOT = inventory.SAMPLE_SLOT // logs to pillar with, where pick-block samples them too (hotbar 6)

    // every column of the footprint but its own, nearest first, as (i, j). Each is aimed at itself:
    // a ray aimed further along a line crosses the nearer columns at other heights, not the level
    // aimed at, so it can't stand in for them
    const COLUMNS = []
    for (let i = -2; i <= 3; i++) {
        for (let j = -2; j <= 3; j++) {
            const along_trunk = (i === 0 || i === 1) || (j === 0 || j === 1) // the 2x2, shifted up to 2 either way
            const ring = i >= -1 && i <= 2 && j >= -1 && j <= 2 // around the 2x2: branches
            if ((along_trunk || ring) && !(i === 0 && j === 0)) COLUMNS.push([i, j])
        }
    }
    COLUMNS.sort(([i1, j1], [i2, j2]) => Math.hypot(i1, j1) - Math.hypot(i2, j2))

    return new ActionNode(function* chop_dark_oak() {
        const origin = move.origin()
        const base_y = Math.floor(origin.y)
        const feet = () => Math.floor(vec.player().y + 0.01)

        /** The middle of column (i, j), `height` above the base (level n is n .. n + 1). */
        const at = (i, j, height) => origin
            .add(direction.to_vec(a).scale(i))
            .add(direction.to_vec(b).scale(j))
            .with({ y: base_y + height })
        const clear = (target, with_hoe = false) => new mining.Clear(target, { log, axe, origin, pick_ms, hoe: with_hoe ? hoe : null })

        /** Runs `node`, failing (throwing) with `what` when it fails. */
        function* must(node, what) {
            if ((yield* run_node(node)) === Status.FAILURE) throw new Error(what)
        }

        /**
         * The hoe held, attack held, the camera turning round at `spin` degrees a second, ring by
         * ring upwards: breaks the leaves in reach. Timed by the clock, not by ticks, so lag
         * doesn't make it skip leaves.
         */
        function* defoliate() {
            yield* must(new inventory.MoveTo(hoe, 2, { select: true }), `No ${hoe}`)
            // a little downwards too: it only runs up high, where that can't reach the ground
            for (const pitch of [20, 0, -20, -40, -60, -80]) {
                const start = runner.time()
                let yaw
                while ((yaw = (runner.time() - start) / 1000 * spin) < 360) {
                    move.steer(origin)
                    look.want({ yaw, pitch })
                    input.want(ATTACK)
                    yield
                }
            }
        }

        /**
         * The heights aimed at from feet level `from`: the seams between two levels, so one aim
         * covers both logs (the nearer one first, then the ray goes on into the other). Every
         * other seam, plus the top one when the band has an odd number of levels.
         */
        function seams(from) {
            const heights = []
            for (let h = from + 1; h <= from + band; h += 2) heights.push(h)
            if (heights[heights.length - 1] < from + band) heights.push(from + band)
            return heights
        }

        /**
         * The fan from the current height: clears the ray to every footprint column at every seam
         * of the band (with `only_top`, the seams in the top `empty` levels), nearest first, then
         * its own column straight up. Gives how many logs it chopped in the top `empty` levels
         * (and straight up).
         */
        function* fan(only_top = false) {
            const from = feet() - base_y
            const first_top = from + band - empty + 1
            const heights = seams(from).filter(h => !only_top || h - 1 >= first_top)
            let top = 0
            for (const h of heights) {
                for (const [i, j] of COLUMNS) {
                    const ray = clear(at(i, j, h))
                    yield* must(ray, `Couldn't clear towards (${i}, ${j}) at levels ${h - 1}-${h}`)
                    if (h - 1 >= first_top) top += ray.found
                }
            }
            // its own column, straight up (hoe first: a leaf over its head would stop the ray)
            const up = clear(at(0, 0, from + band + 1.5), true)
            yield* must(up, "Couldn't clear straight up")
            return top + up.found
        }

        /** Pillars up `blocks` with logs, one at a time; when one doesn't rise, a hit straight up first. */
        function* pillar(blocks) {
            const target = feet() + blocks
            let fails = 0
            while (feet() < target) {
                if (inventory.count(log) < 2) throw new Error(`Out of ${log} to pillar with`)
                const status = yield* run_node(new build.Pillar(1, log, { slot: LOG_SLOT }))
                if (status === Status.SUCCESS) continue
                if (++fails > 3) throw new Error(`Couldn't pillar up at ${vec.player().floor()}`)
                // something over its head: a leaf (hoe) or a log (axe)
                for (const [tool, slot, ms] of [[hoe, 2, mining.HOE_MS], [axe, 0, () => mining.log_time(1, { margin: 50 })]]) {
                    yield* run_node(new NestNode(
                        new move.Steer(origin),
                        new look.Towards(0, -90),
                        new inventory.Holding(tool, slot),
                        new input.Hold(ATTACK),
                        new wait.Millis(ms),
                    ))
                }
            }
        }

        /**
         * Mines the pillar under it (looking down, attack held) until it stands `y` high. With the
         * axe if there is one (without, by hand: slow, but it still gets down).
         */
        function* down_to(y) {
            if (feet() <= y) return
            const has_axe = (yield* run_node(new inventory.MoveTo(axe, 0, { select: true }))) === Status.SUCCESS
            const per_block_ms = has_axe ? 4000 : 10000
            let last_y = feet()
            let since = runner.time()
            while (feet() > y) {
                if (feet() !== last_y) {
                    last_y = feet()
                    since = runner.time()
                } else if (runner.time() - since > per_block_ms) {
                    throw new Error(`Couldn't get down from ${vec.player().floor()}`)
                }
                move.steer(origin)
                look.want({ yaw: 0, pitch: 90 })
                input.want(ATTACK)
                yield
            }
            yield* run_node(new wait.Millis(250)) // land
        }

        let failure = null
        try {
            // keep a few logs where the pillar takes them (pick-block then only selects them)
            if (inventory.count(log) > 0) yield* run_node(new inventory.MoveTo(log, LOG_SLOT))

            for (let stand = 1; ; stand++) {
                if (stand > 1) yield* defoliate()
                if ((yield* fan()) === 0) {
                    // looks done: look again in a second (slow answers, logs that came back)
                    yield* run_node(new wait.Millis(1000))
                    if ((yield* fan(true)) === 0) break
                }
                if (stand >= max_stands) throw new Error(`Still logs after ${max_stands} stands`)
                yield* pillar(step)
            }
        } catch (e) {
            failure = e
            logger.info(`§e[bot] Giving this dark oak up: ${e?.message ?? e}`)
        }

        try {
            yield* down_to(base_y)
        } finally {
            move.set_origin(origin) // the pillar moved it up
        }

        // missing items fail it (whoever restocks takes over); anything else: on with the farm
        if (failure && (inventory.count(axe) === 0 || inventory.count(hoe) === 0)) throw failure
    })
}
