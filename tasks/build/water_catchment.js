/**
 * Builds a water catchment: a 9 wide floor `length` long that catches falling items, and a water
 * stream along one side that washes them across the floor and over its edge, in `push`. Start
 * standing on the floor's first block (placed by you): the corner on the edge the items leave from.
 * The floor runs `length` blocks `along` from there and 9 blocks away from `push`.
 *
 *   tasks.build_water_catchment(NORTH, EAST, { length: 3 })
 *
 * Across the floor, from the edge the items leave (0) to the far side (8): planks, with packed ice
 * under the stream (7). A 2 high plank wall closes both ends. On 7, a trapdoor bed holds the water,
 * between fence gate railings on 5 and 8.
 *
 * First it prints what it needs to chat, shows the outline (and, with `chest`, the spot for a
 * supply chest: one block back from the start, against `along`, at foot height) and pauses:
 * resume to build.
 *
 * It builds in steps (the floor row by row, the far wall, the trapdoor bed, the near wall, the
 * railing, the water, breaking the walkway it poured from) and keeps track of what it has done.
 * It runs as a job: when something fails it asks for help, and after you resume (also when you
 * paused it) it carries on from the block you stand on: in that row of the floor (the rows before it
 * count as done), at that block of a wall, that trapdoor of the bed or the railing. It can also be
 * a later step (what came before counts as done). Anywhere else it asks for help again, saying
 * where to stand.
 *
 * Any wood does: planks and logs (stripped too, crafted into planks) of any kind, any trapdoors and
 * fence gates, mixed as they come.
 *
 * Needs planks (or logs to craft them), trapdoors, fence gates, packed ice, two water
 * buckets (it fills them again at the end), an axe, and stone for /ctf.
 *
 * With `chest`, it restocks from the supply chest: at the start, and whenever a step (or a floor
 * row) ends on the start's line (`a` 0: from there it only walks against `push` to reach the
 * chest). It takes what it needs until the next such point, and some spare stone; what the chest doesn't have either,
 * it names in chat, and it goes on anyway.
 *
 * @param {number} along the way the floor runs from the start, `length` blocks
 * @param {number} push the way the water pushes the items (at right angles to `along`)
 * @param {{ length?: number, chest?: boolean }} [options]
 */
module.exports = function build_water_catchment(along, push, { length = 3, chest = true } = {}) {
    // any wood: planks of any kind, or logs (stripped too) crafted into them
    const plank = item("_planks")
    const log = item("_log")
    const trapdoor = item("_trapdoor")
    const fence_gate = item("_fence_gate")
    const ice = item("packed_ice").exact()
    const stone = item("stone").exact()
    const water = item("water_bucket")
    const bucket = item("bucket").exact()
    const back = direction.back(along)
    const across = direction.back(push) // the way the floor grows from the start
    const last = length - 1 // the far end, along
    const ICE_ROW = 7
    const REFILL_TICKS = 20 // between filling the buckets at the end
    const BREAK_DOWN_TICKS = 60 // at most, to break the walkway plank under it and land on the floor
    const SPARE_STONE = 32 // taken on top of a stone per block
    const ON_BLOCK = 0.15 // this near a block's middle it stands on that one, not hanging over its edge from the one before
    const CENTER_EPS = 0.05 // how near the middle of the plank to stand when mining down (the player is 0.6 wide)

    /**
     * What it thinks it has done: `step` indexes `parts` (below); within a step, the floor rows,
     * fence gates and pours done, and whether the walkway to pour from is there. `start`: the
     * start block (feet height), set before the confirmation. `placing`: the last fence gate it went
     * to place, and how many it had then (fewer now: it's placed). `stood`: where it last stood
     * on a block doing a step.
     */
    const state = {
        start: null, step: 0, rows: 0, gates: 0, walkway: false, pours: 0,
        placing: { id: -1, had: 0 },
        /** @type {{ step: number, p: { a: number, s: number, y: number } } | null} */
        stood: null,
    }

    const planks = (n) => new inventory.Craft(plank, { until: n, stack: true })

    /** What it uses for the whole build, as [description, count]. */
    function requirements() {
        const all = needs_from(0, false)
        return [
            [`logs of any wood (crafted into ${item.amount(all.planks)} planks; planks do too)`, Math.ceil(all.planks / 4)],
            ["packed_ice", all.ice],
            ["trapdoors", all.trapdoors],
            ["fence_gates", all.gates],
            ["stone (for /ctf)", all.stone],
            ["water_bucket", all.water],
            ["axe", all.axe],
        ]
    }

    function print_requirements() {
        const name = (id) => id[0].toUpperCase() + id.slice(1).replace(/_/g, " ")
        logger.info("§6Build Requirements:")
        for (const [id, count] of requirements()) logger.info(`§e${name(id)}: §f${item.amount(count)}`)
    }

    /** The block `a` along, `s` across and `y` up from the start (fractions give points within). */
    const cell = (a, s, y) => direction.cell(state.start, [along, across], a, s).add(vec(0, y, 0))
    /** The middle of that block's floor: where to stand on it. */
    const center = (a, s, y) => cell(a, s, y).add(vec(0.5, 0, 0.5))

    /** Where the player is: { a, s, y } as for cell; y 0 on the floor, 1 on a trapdoor or the walls' first layer, 2 on top. */
    function where() {
        const rel = vec.player().floor().sub(state.start)
        return {
            a: rel.dot(direction.to_vec(along)),
            s: rel.dot(direction.to_vec(across)),
            y: vec.feet_y() - state.start.y,
        }
    }

    /** Remembers where it stands, when that's on a block the current step can carry on from. */
    function remember() {
        const p = where()
        const pos = vec.player()
        const on_block = pos.sub(center(p.a, p.s, p.y)).flat().length() < ON_BLOCK && Math.abs(pos.y - vec.feet_y()) < 0.02
        if (on_block && parts[state.step]?.fits(p)) state.stood = { step: state.step, p }
    }

    /**
     * Relative moves and bridges go on from this block. To carry on with a bridge it's the block before
     * the one the player is over: sneaking at the edge, that one may not be there yet.
     */
    const from_block = (a, s, y) => new ActionNode(() => move.set_origin(center(a, s, y)))

    /** What it will build: its bounding box, the chest, and an arrow the way the water pushes. */
    function plan() {
        const box = vec.box(cell(0, 0, -1), cell(last, 8, 1))
        // through the middle of the length, from the stream to just past the edge
        const middle = (s) => center(last / 2, s, 0.5)
        const boxes = [{ box, color: 0xFFFF00 }]
        if (chest) boxes.push({ box: vec.box(cell(-1, 0, 0)), color: 0x00FF00 })
        return {
            boxes,
            arrows: [{ from: middle(7), to: middle(-1), color: 0x3F76E4 }],
        }
    }

    // ---- The steps. Each: where it can carry on from (fits), where it begins (first),
    // ---- and the nodes doing the rest of it from there (rest). ----

    const on_floor = (p) => p.a >= 0 && p.a <= last && p.s >= 0 && p.s <= 8
    const on_stream = (p) => p.a >= 1 && p.a <= last - 1 // between the walls

    /** The floor, row by row: from where it stands in a row on (the rows before it are there). */
    const floor = {
        name: "the floor",
        first: () => ({ a: 0, s: 0, y: 0 }),
        fits: (p) => p.y === 0 && on_floor(p),
        rest(p) {
            state.rows = p.s
            const steps = []
            for (let i = p.s; i < 9; i++) {
                const is_ice = i === ICE_ROW
                const block = is_ice ? ice : plank
                const slot = is_ice ? 3 : 0
                const begin = i % 2 === 0 ? 0 : last // the end of the row before is beside it
                // the first row it does may be done up to where it stands: `from` blocks into it
                const into = i === p.s ? Math.abs(p.a - begin) : 0
                const from = Math.max(into - 1, 0)
                if (!is_ice) steps.push(planks(into > 0 || i === 0 ? last - from : length)) // what's left of it
                if (into > 0) steps.push(from_block(Math.abs(begin - from), i, 0))
                else if (i === 0) steps.push(from_block(0, 0, 0))
                else steps.push(from_block(begin, i - 1, 0), new build.Bridge(across, 1, block, { slot }))
                steps.push(new build.Bridge(i % 2 === 0 ? along : back, last - from, block, { slot }))
                steps.push(new ActionNode(() => { state.rows = i + 1 }))
                if (i % 2 === 1) steps.push(new ActionNode(restock)) // ends at the near end, on the start's line
            }
            // on the floor it only sneaks while bridging (Bridge does that itself): crafting and
            // restocking go unsneaked
            return steps
        },
        /** Per row, as for each step's needs (below). */
        row_needs: (i) => i === ICE_ROW ? { ice: length } : { planks: i === 0 ? last : length }, // row 0: the start block is there
    }

    /**
     * A 2 high wall at `a`, across the whole floor: up at the far side (8), the first layer
     * towards the edge (0), up, the second layer back.
     */
    function wall(name, a) {
        return {
            name,
            needs: { planks: 18 },
            near: a === 0, // ends on the start's line
            first: () => ({ a, s: 8, y: 0 }),
            fits: (p) => p.a === a && ((p.y === 0 && p.s === 8) || ((p.y === 1 || p.y === 2) && p.s >= 0 && p.s <= 8)),
            rest(p) {
                // as many as the blocks left
                const steps = [planks(p.y === 0 ? 18 : p.y === 1 ? Math.min(p.s + 1, 8) + 9 : 8 - Math.max(p.s - 1, 0))]
                if (p.y === 0) steps.push(new move.Here(), new build.Pillar(1, plank, { slot: 0 }))
                if (p.y <= 1) {
                    const from = p.y === 0 ? 8 : Math.min(p.s + 1, 8)
                    steps.push(
                        from_block(a, from, 1),
                        new build.Bridge(push, from, plank, { slot: 0 }),
                        new build.Pillar(1, plank, { slot: 0 }),
                    )
                }
                const from = p.y === 2 ? Math.max(p.s - 1, 0) : 0
                steps.push(from_block(a, from, 2), new build.Bridge(across, 8 - from, plank, { slot: 0 }))
                return steps
            },
        }
    }

    /** The trapdoor bed on row 7, placed from the far end back; ends on the floor at the near wall's start. */
    const bed = {
        name: "the trapdoor bed",
        needs: { trapdoors: length - 2 },
        near: true,
        first: () => ({ a: last, s: 8, y: 2 }),
        fits: (p) => (p.y === 2 && p.a === last && p.s === 8) // the far wall's end
            || (p.y === 0 && p.a === length - 3 && p.s === 7) // down from it, at the first trapdoor
            || (p.y === 1 && p.s === 7 && on_stream(p)),
        rest(p) {
            const steps = [new move.Here()]
            if (p.y === 2) steps.push(new look.Forward(tasks.walk([push, 1], [back, 2])))
            if (p.y !== 1) {
                steps.push(
                    new build.Place(trapdoor, 1, () => build.at(along, 0, 0.9, 1.5)),
                    new build.StepUp(along),
                )
            }
            const from = p.y === 1 ? Math.min(p.a + 1, last - 1) : last - 1
            steps.push(
                from_block(from, 7, 1),
                new build.Bridge(back, from - 1, trapdoor, { slot: 1, pitch: 78 }),
                new look.Forward(tasks.walk([across, 1], [back, 1])),
                new wait.Ticks(10),
            )
            return steps
        },
    }

    /** The fence gates on rows 5 and 8, two from each trapdoor, opened; ends up on the far wall. */
    const railing = {
        name: "the railing",
        needs: { gates: 2 * (length - 2) },
        // the trapdoor of the first fence gate to do
        first: () => ({ a: Math.min(1 + Math.floor(state.gates / 2), last - 1), s: 7, y: 1 }),
        fits: (p) => (p.y === 2 && p.a === 0 && p.s === 8) // the near wall's end
            || (p.y === 1 && p.s === 7 && on_stream(p)),
        rest(p) {
            const sign = direction.right(push) === back ? 1 : -1
            const at = (right, up, forward) => () => build.at(push, right, up, forward)
            /**
             * Fence gate `id` on a side: placed sneaking, then used (opened) without. It counts as
             * done as the click goes out: after a pause right then, another would close it.
             */
            const gate = (id, side) => {
                const spot = at(sign * 0.5, 0.5, side === 0 ? 2.05 : -1.05)
                const placed = state.placing.id === id && inventory.count(fence_gate) < state.placing.had
                return [
                    ...(placed ? [] : [
                        new ActionNode(() => { state.placing = { id, had: inventory.count(fence_gate) } }),
                        new build.Place(fence_gate, 2, spot, { sneak: true }),
                        new ActionNode(() => { state.placing.had = Infinity }), // placed, also after a restock
                    ]),
                    new wait.Ticks(2),
                    new ActionNode(() => { state.gates = id + 1 }),
                    new build.Use(spot),
                    new wait.Ticks(2),
                ]
            }

            const steps = [new move.Here()]
            let from = 1
            if (p.y === 2) steps.push(new look.Forward(tasks.walk([push, 1], [along, 1])))
            else {
                from = p.a
                // standing ahead: the gates before were done
                state.gates = Math.max(state.gates, 2 * (from - 1))
                steps.push(new input.Hold(SNEAK, new look.Forward(new move.To(center(from, 7, 1)))))
            }
            for (let a = from; a <= last - 1; a++) {
                for (const side of [0, 1]) {
                    const id = 2 * (a - 1) + side
                    if (id >= state.gates) steps.push(...gate(id, side)) // else done: walk past it
                }
                steps.push(new input.Hold(SNEAK, new look.Towards(push, 0,
                    a !== last - 1 ? new move.Dir(along, 1) : new build.StepUp(along))))
            }
            return steps
        },
    }

    /** Whether every pour is done. */
    const poured = () => state.pours >= length - 2

    /**
     * The water: a walkway of planks on row 6 (from the far wall back), then along it pouring
     * onto the trapdoors; between the ends the water is picked up again, and after the last one
     * the buckets are filled again. Ends on the far wall.
     */
    const pour = {
        name: "the water",
        needs: { planks: length - 2, water: 2 }, // the walkway
        first: () => ({ a: last, s: 7, y: 2 }),
        fits: (p) => p.y === 2 && (
            (p.a === last && p.s === 7 && !state.walkway) // the railing's end
            || (p.a === last && p.s === 6 && (!state.walkway || poured()))
            || (p.s === 6 && on_stream(p))),
        rest(p) {
            const spot = () => build.at(across, 0, -1, 1)
            // select once, then use once: a Holding would put the next water bucket in the hand as
            // soon as this one is used, and the use, still held, would pour that one too
            const use_once = (held) => [new inventory.MoveTo(held, 4, { select: true }), new build.Use(spot)]
            /**
             * Fill every empty bucket, REFILL_TICKS apart, from the water before the last one poured:
             * one block back, then back to the last one.
             */
            function* refill() {
                const empty = inventory.count(bucket)
                if ((yield* run_node(new look.Towards(across, 64, new move.Dir(back, 1)))) === Status.FAILURE) return Status.FAILURE
                for (let i = 0; i < empty; i++) {
                    yield* wait.ticks(REFILL_TICKS)
                    if ((yield* run_node(new SequenceNode(...use_once(bucket)))) === Status.FAILURE) return Status.FAILURE
                }
                return yield* run_node(new look.Towards(across, 64, new move.Dir(along, 1)))
            }

            const steps = []
            let from = p.a
            if (!state.walkway) {
                if (p.s === 7) steps.push(new move.Here(), new look.Forward(new move.Dir(push, 1)))
                else from = Math.min(p.a + 1, last)
                steps.push(
                    planks(from - 1),
                    from_block(from, 6, 2),
                    new build.Bridge(back, from - 1, plank, { slot: 0 }),
                    new ActionNode(() => { state.walkway = true }),
                )
                from = 1
            } else {
                // standing ahead: the pours before were done
                state.pours = Math.max(state.pours, from - 1)
                steps.push(new input.Hold(SNEAK, new look.Forward(new move.To(center(from, 6, 2)))))
            }
            const pours = []
            for (let i = from - 1; i < length - 2; i++) {
                const walk_on = new look.Towards(across, 64, new move.Dir(along, 1))
                if (i < state.pours) { // done: walk past it
                    pours.push(walk_on)
                    continue
                }
                pours.push(...use_once(water), new wait.Ticks(10))
                // pick the water up again in between: only the ends stay sources; after the last one,
                // fill the buckets again (from the one before it: none with only one)
                if (i !== 0) pours.push(...(i === length - 3 ? [new ActionNode(refill)] : use_once(bucket)))
                pours.push(walk_on, new ActionNode(() => { state.pours = i + 1 }))
            }
            steps.push(new input.Hold(SNEAK, new SequenceNode(...pours)))
            return steps
        },
    }

    /** Breaks the walkway: down through it from the far end, then along under it, back. */
    const breaking = {
        name: "breaking the walkway",
        needs: { axe: 1 },
        first: () => ({ a: last, s: 6, y: 2 }),
        // on the far wall only with the water done: else it'd break the walkway before that
        fits: (p) => p.s === 6 && ((p.y === 2 && p.a >= 1 && (p.a < last || (p.a === last && (!state.walkway || poured())))) || (p.y === 0 && on_stream(p))),
        rest(p) {
            const steps = [new move.Here()]
            let from = p.a
            if (p.y === 2) {
                if (p.a === last) {
                    steps.push(new look.Towards(back, 0, new move.Dir(back, 1)))
                    from = last - 1
                }
                // sneaking, to the middle of the plank and kept there: standing partly over the
                // next block, it would stay up on that one when this one breaks. Then mine down
                // until it's on the floor: going on after a fixed time could leave it walking on
                // top when the plank didn't break in time
                const middle = center(from, 6, 2)
                steps.push(new input.Hold(SNEAK, new SequenceNode(
                    new move.To(middle, { eps: CENTER_EPS }),
                    new NestNode(new look.Towards(back, 90), new move.Steer(middle, null, { eps: CENTER_EPS }), new input.Hold(ATTACK), new ActionNode(function* down() {
                        if (!(yield* wait.until(() => vec.feet_y() <= state.start.y, BREAK_DOWN_TICKS)))
                            throw new Error("Couldn't break the walkway plank under it")
                    })),
                )))
            }
            steps.push(new NestNode(new look.Towards(back, 0), new input.Hold(ATTACK), new move.Dir(back, from - 1)))
            return [new inventory.Holding(item.tools.axe, 0, new SequenceNode(...steps))]
        },
    }

    /** In the order they're built. */
    const near_wall = wall("the near wall", 0)
    const parts = [floor, wall("the far wall", last), bed, near_wall, railing, pour, breaking]

    // ---- Restocking from the supply chest ----

    /**
     * The work in order, as progress counts it (see `done` below): the floor rows, then the other
     * steps. Each: what it uses (planks counted as planks, logs crafted into 4) and whether it
     * ends on the start's line (near), where it can reach the chest.
     */
    const units = [
        ...Array.from({ length: 9 }, (_, i) => ({ needs: floor.row_needs(i), near: i % 2 === 1 })),
        ...parts.slice(1),
    ]

    /**
     * What the units from `u` use: up to and with the next one that ends near the chest (all of
     * them, without `until_near`). Every placed block costs a stone, for /ctf; `spare` more to be
     * sure, as a block placed twice costs one too.
     */
    function needs_from(u, until_near = true, spare = SPARE_STONE) {
        const sum = { planks: 0, ice: 0, trapdoors: 0, gates: 0, water: 0, axe: 0, stone: 0 }
        for (let i = u; i < units.length; i++) {
            const needs = units[i].needs
            // the water buckets and the axe are kept: the most any one asks for
            for (const key in needs) sum[key] = key === "water" || key === "axe" ? Math.max(sum[key], needs[key]) : sum[key] + needs[key]
            if (until_near && units[i].near) break
        }
        sum.stone = sum.planks + sum.ice + sum.trapdoors + sum.gates
        if (sum.stone > 0) sum.stone += spare
        return sum
    }

    /** Planks carried, counting each log as the 4 planks it crafts into. */
    const wood_carried = () => inventory.count(plank) + 4 * inventory.count(log)

    /** The items besides wood that `sum` (from needs_from) asks for. */
    const others = (sum) => item.list(
        ice.times(sum.ice), trapdoor.times(sum.trapdoors), fence_gate.times(sum.gates),
        stone.times(sum.stone), water.times(sum.water), item.tools.axe.times(sum.axe),
    )

    /** What's missing for `sum`: entries with the amount short; wood as logs. */
    function shortfall(sum) {
        const short = inventory.missing(others(sum))
        const planks_short = sum.planks - wood_carried()
        if (planks_short > 0) short.unshift(log.times(Math.ceil(planks_short / 4)))
        return short
    }

    /** With the chest open: takes what's missing for `sum`, as far as the chest has it. */
    function* take(sum) {
        // stone first, so it can't be what doesn't fit; then planks, and logs for the rest
        yield* run_node(new inventory.Take(stone.times(sum.stone), { partial: true }))
        if (wood_carried() < sum.planks)
            yield* run_node(new inventory.Take(plank.times(inventory.count(plank) + sum.planks - wood_carried()), { partial: true }))
        if (wood_carried() < sum.planks)
            yield* run_node(new inventory.Take(log.times(inventory.count(log) + Math.ceil((sum.planks - wood_carried()) / 4)), { partial: true }))
        yield* run_node(new inventory.Take(others(sum), { partial: true }))
    }

    /**
     * The chest seen from the start's line: its top, at the side away from the floor. From the
     * near wall's top, 2 up, a look at the chest's middle would hit the wall under its feet.
     */
    const chest_point = () => center(-1.4, 0, 0.8)

    /** The stone carried and the units done at the last look, for log_stone. */
    let last_stone = null

    /** With debug on: the stone used since the last look against the blocks done, to find what uses more. */
    function log_stone(needed) {
        const carried = inventory.count(stone)
        let since = ""
        if (last_stone && done() > last_stone.done) {
            const expected = needs_from(last_stone.done, false, 0).stone - needs_from(done(), false, 0).stone
            since = `, used ${last_stone.carried - carried} for ${expected} blocks`
        }
        logger.debug(`stone at step ${done()}: ${carried} carried, ${needed} needed${since}`)
    }

    /**
     * Where to walk back to along the start's line after the chest: where it stood, or one block
     * less when it's still building there: it may only have hung over the edge.
     */
    function solid_s(p) {
        const building = p.y === 0 ? state.step === 0 && p.s >= state.rows : parts[state.step] === near_wall
        return building ? Math.max(p.s - 1, 0) : p.s
    }

    /**
     * When it stands on the start's line (the floor, or the near wall's top) and the work until
     * the next time it's there needs more than it carries: walks against push to the start's
     * row, takes what's missing from the chest, says what the chest didn't have either, and walks
     * back, all without sneaking. Without `chest`, or anywhere else, nothing.
     */
    function* restock() {
        if (!chest) return
        const p = where()
        if (p.a !== 0 || (p.y !== 0 && p.y !== 2) || p.s < 0 || p.s > 8) return
        const sum = needs_from(done())
        log_stone(sum.stone)
        last_stone = { carried: inventory.count(stone), done: done() }
        if (shortfall(sum).length === 0) return

        const walk_to = (s) => new look.Forward(new move.To(center(0, s, p.y)))
        if ((yield* run_node(walk_to(0))) === Status.FAILURE) throw new Error("Couldn't walk to the supply chest")

        // not sneaking: sneaking, the click would place the held block on the chest
        const opened = yield* run_node(new look.At(chest_point, new menu.Using(menu.CHESTS, new ActionNode(() => take(sum)))))
        last_stone.carried = inventory.count(stone)
        const short = shortfall(needs_from(done(), true, 0)) // (without the spare stone)
        if (opened === Status.FAILURE) logger.info(`§eCouldn't open the supply chest; going on without${short.length > 0 ? `: ${short.join(", ")}` : ""}`)
        else if (short.length > 0) logger.info(`§eThe supply chest is short of: ${short.join(", ")}; going on anyway`)

        if ((yield* run_node(walk_to(solid_s(p)))) === Status.FAILURE) throw new Error("Couldn't walk back from the supply chest")
    }

    // ---- Deciding what to do from where the player is ----

    /** The nodes of the step chosen by choose, then marking it done. */
    let chosen = null

    /**
     * From the position: the step it expects, or a later one that fits (skipping ahead: the ones
     * before count as done). Fails (asking for help, through the job) when none does, saying where
     * to stand: where it last stood in this step, or else where the step begins.
     */
    function choose() {
        const p = where()
        for (let i = state.step; i < parts.length; i++) {
            if (!parts[i].fits(p)) continue
            if (i !== state.step) logger.debug(`water catchment: skipping ahead to ${parts[i].name}`)
            state.step = i
            chosen = new SequenceNode(...parts[i].rest(p), new ActionNode(() => { state.step = i + 1 }))
            return Status.SUCCESS
        }
        const step = parts[state.step]
        const to = state.stood?.step === state.step ? state.stood.p : step.first()
        help.failed(null, `stand at ${help.coordinates(cell(to.a, to.s, to.y))} to go on with ${step.name}`)
        return Status.FAILURE
    }

    // each round: a step done (or the start, or a resume), restock when near the chest, choose the next
    const build_all = new BehaviourNode({ goal: () => state.step >= parts.length, goal_first: true, repeat: true }, new SequenceNode(
        new ActionNode(restock),
        new ActionNode(choose),
        new DynamicNode(() => chosen),
    ))

    // progress: each floor row, then each other step
    const total = 9 + parts.length - 1
    const done = () => state.step === 0 ? state.rows : 9 + state.step - 1

    const below_floor = () => {
        const player = Player.getPlayer()
        if (!player) return null
        const y = player.getPos().y
        return y < state.start.y - 0.5 ? "fell below the floor" : null
    }

    // after a pause (asking for help, or you paused it) it chooses again from where the player is
    const work = new SequenceNode(
        new citadel.Fortify(),
        new FreshAfterPauseNode(new help.Guard("NoFall", below_floor, new ReactiveSequenceNode(
            new progress.Set(done, total, "Step"),
            new ActionNode(remember),
            build_all,
        ))),
    )

    return new SequenceNode(
        new move.Here(),
        new ActionNode(() => { state.start = vec.player().floor().with({ y: vec.feet_y() }) }),
        new ActionNode(print_requirements),
        new ui.Confirm(plan, "§eThe water catchment goes in the yellow box, the water pushes items "
            + `along the blue arrow.${chest ? " The supply chest goes in the green box." : ""}`
            + "\n§ePress the key to build, hold it to cancel."),
        // bypass left as it is: breaking the walkway may need it
        tasks.job("Water catchment", work, { announce: false, bypass: null, named: false }),
    )
}
