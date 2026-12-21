/**
 * Builds a water catchment: a 9 wide floor `length` long that catches falling items, and a water
 * stream along one side that washes them across the floor and over its edge, in `push`. Start
 * standing on the floor's first block (placed by you): the corner on the edge the items leave from.
 * The floor runs `length` blocks `along` from there and 9 blocks away from `push`.
 *
 *   tasks.build_water_catchment(NORTH, EAST, { length: 3, wood: "oak" })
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
 * It runs as a job: when something fails it asks for help, and after you resume it decides from
 * where the player stands what to do (see `parts` below): the step it expected, or a later one
 * (what came before counts as done). Standing on a step it already did, or nowhere it knows, it
 * asks for help again; on the floor while the floor isn't done, it walks to the unfinished row.
 *
 * Needs planks (or logs to craft them), trapdoors and fence gates of `wood`, packed ice, two water
 * buckets (it fills them again at the end), an axe, and stone for /ctf.
 *
 * With `chest`, it restocks from the supply chest: at the start, and whenever a step (or a floor
 * row) ends on the start's line (`a` 0: from there it only walks against `push` to reach the
 * chest). It takes what it needs until the next such point; what the chest doesn't have either,
 * it names in chat, and it goes on anyway.
 *
 * @param {number} along the way the floor runs from the start, `length` blocks
 * @param {number} push the way the water pushes the items (at right angles to `along`)
 * @param {{ length?: number, wood?: string, chest?: boolean }} [options]
 */
module.exports = function build_water_catchment(along, push, { length = 3, wood = "oak", chest = true } = {}) {
    // exact: "oak_planks" would also match dark oak
    const plank = item(`${wood}_planks`).exact()
    const log = item(`${wood}_log`).exact()
    const trapdoor = item(`${wood}_trapdoor`).exact()
    const fence_gate = item(`${wood}_fence_gate`).exact()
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
    const CENTER_EPS = 0.05 // how near the middle of the plank to stand when mining down (the player is 0.6 wide)

    /**
     * What it thinks it has done: `step` indexes `parts` (below); within a step, the floor rows,
     * fence gates and pours done, and whether the walkway to pour from is there. `start`: the
     * start block (feet height), set before the confirmation.
     */
    const state = { start: null, step: 0, rows: 0, gates: 0, walkway: false, pours: 0 }

    const planks = (n) => new inventory.Craft(plank, { until: n, stack: true })

    /** What it uses for the whole build, as [description, count]. */
    function requirements() {
        const all = needs_from(0, false)
        return [
            [`${wood}_log (crafted into ${item.amount(all.planks)} planks)`, Math.ceil(all.planks / 4)],
            ["packed_ice", all.ice],
            [`${wood}_trapdoor`, all.trapdoors],
            [`${wood}_fence_gate`, all.gates],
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

    // ---- The steps. Each: where it can carry on from (fits), and the nodes doing the rest of it from there (rest). ----

    const on_floor = (p) => p.a >= 0 && p.a <= last && p.s >= 0 && p.s <= 8
    const on_stream = (p) => p.a >= 1 && p.a <= last - 1 // between the walls

    /** The floor, row by row: from the start of the first row not done (the end of the one before). */
    const floor = {
        name: "the floor",
        fits: (p) => p.y === 0 && on_floor(p),
        rest(p) {
            // standing on a row: the rows before it are there
            state.rows = Math.max(state.rows, Math.min(p.s, 8))
            const r = state.rows
            // to the row's start over rows that are done: onto the row before, then along it
            const steps = r === 0
                ? [new move.To(center(0, 0, 0))]
                : [new move.To(center(p.a, r - 1, 0)), new move.To(center((r - 1) % 2 === 0 ? last : 0, r - 1, 0))]
            for (let i = r; i < 9; i++) {
                const is_ice = i === ICE_ROW
                const block = is_ice ? ice : plank
                const slot = is_ice ? 3 : 0
                if (!is_ice) steps.push(planks(length))
                if (i !== 0) steps.push(new build.Bridge(across, 1, block, { slot }))
                steps.push(new build.Bridge(i % 2 === 0 ? along : back, last, block, { slot }))
                steps.push(new ActionNode(() => { state.rows = i + 1 }))
                if (i % 2 === 1) steps.push(new ActionNode(restock)) // ends at the near end, on the start's line
            }
            // sneaking the whole time, also while walking and crafting at the edge; only a restock
            // lets go, to the chest and back (sneaking, the click would place the held block on it)
            return [new DecoratorNode(() => { if (!restocking) input.want(SNEAK) }, new SequenceNode(...steps))]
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
            fits: (p) => p.a === a && ((p.y === 0 && p.s === 8) || ((p.y === 1 || p.y === 2) && p.s >= 0 && p.s <= 8)),
            rest(p) {
                const steps = [planks(18), new move.Here()]
                if (p.y === 0) steps.push(new build.Pillar(1, plank, { slot: 0 }))
                if (p.y <= 1) {
                    steps.push(
                        new build.Bridge(push, p.y === 0 ? 8 : p.s, plank, { slot: 0 }),
                        new build.Pillar(1, plank, { slot: 0 }),
                    )
                }
                steps.push(new build.Bridge(across, p.y === 2 ? 8 - p.s : 8, plank, { slot: 0 }))
                return steps
            },
        }
    }

    /** The trapdoor bed on row 7, placed from the far end back; ends on the floor at the near wall's start. */
    const bed = {
        name: "the trapdoor bed",
        needs: { trapdoors: length - 2 },
        near: true,
        fits: (p) => (p.y === 2 && p.a === last && p.s === 8) // the far wall's end
            || (p.y === 0 && p.a === length - 3 && p.s === 7) // down from it, at the first trapdoor
            || (p.y === 1 && p.s === 7 && on_stream(p)),
        rest(p) {
            const steps = [new move.Here()]
            if (p.y === 2) steps.push(tasks.walk([push, 1], [back, 2]))
            if (p.y !== 1) {
                steps.push(
                    new build.Place(trapdoor, 1, () => build.at(along, 0, 0.9, 1.5)),
                    new build.StepUp(along),
                )
            }
            const from = p.y === 1 ? p.a : last - 1
            steps.push(
                new build.Bridge(back, from - 1, trapdoor, { slot: 1, pitch: 78 }),
                tasks.walk([across, 1], [back, 1]),
                new wait.Ticks(10),
            )
            return steps
        },
    }

    /** The fence gates on rows 5 and 8, two from each trapdoor, opened; ends up on the far wall. */
    const railing = {
        name: "the railing",
        needs: { gates: 2 * (length - 2) },
        fits: (p) => (p.y === 2 && p.a === 0 && p.s === 8) // the near wall's end
            || (p.y === 1 && p.s === 7 && on_stream(p) && p.a >= 1 + Math.floor(state.gates / 2)),
        rest(p) {
            const sign = direction.right(push) === back ? 1 : -1
            const at = (right, up, forward) => () => build.at(push, right, up, forward)
            // a fence gate on either side: placed sneaking, then used (opened) without
            const gate = (side) => {
                const forward = side === 0 ? 2.05 : -1.05
                return [
                    new build.Place(fence_gate, 2, at(sign * 0.5, 0.5, forward), { sneak: true }),
                    new wait.Ticks(2),
                    new inventory.Holding(fence_gate, 2, new build.Use(at(sign * 0.5, 0.5, forward))),
                    new wait.Ticks(2),
                ]
            }

            const steps = [new move.Here()]
            let from = 1
            if (p.y === 2) steps.push(tasks.walk([push, 1], [along, 1]))
            else {
                from = p.a
                // standing ahead: the gates before were done
                state.gates = Math.max(state.gates, 2 * (from - 1))
                steps.push(new input.Hold(SNEAK, new move.To(center(from, 7, 1))))
            }
            for (let a = from; a <= last - 1; a++) {
                for (const side of [0, 1]) {
                    const id = 2 * (a - 1) + side
                    if (id < state.gates) continue
                    steps.push(...gate(side), new ActionNode(() => { state.gates = id + 1 }))
                }
                steps.push(new input.Hold(SNEAK, new look.Towards(push, 0,
                    a !== last - 1 ? new move.Dir(along, 1) : new build.StepUp(along))))
            }
            return steps
        },
    }

    /**
     * The water: a walkway of planks on row 6 (from the far wall back), then along it pouring
     * onto the trapdoors; between the ends the water is picked up again, and after the last one
     * the buckets are filled again. Ends on the far wall.
     */
    const pour = {
        name: "the water",
        needs: { planks: length - 2, water: 2 }, // the walkway
        fits: (p) => p.y === 2 && (
            (p.a === last && p.s === 7) // the railing's end
            || (p.a === last && p.s === 6 && !state.walkway)
            || (p.s === 6 && on_stream(p) && (!state.walkway || p.a >= 1 + state.pours))),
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

            const steps = [new move.Here()]
            let from = p.a
            if (p.s === 7) {
                steps.push(new move.Dir(push, 1))
                from = last
            }
            if (!state.walkway) {
                steps.push(
                    planks(from - 1),
                    new build.Bridge(back, from - 1, plank, { slot: 0 }),
                    new ActionNode(() => { state.walkway = true }),
                )
                from = 1
            } else {
                // standing ahead: the pours before were done
                state.pours = Math.max(state.pours, from - 1)
                steps.push(new input.Hold(SNEAK, new move.To(center(from, 6, 2))))
            }
            const pours = []
            for (let i = from - 1; i < length - 2; i++) {
                pours.push(...use_once(water), new wait.Ticks(10))
                // pick the water up again in between: only the ends stay sources; after the last one,
                // fill the buckets again (from the one before it: none with only one)
                if (i !== 0) pours.push(...(i === length - 3 ? [new ActionNode(refill)] : use_once(bucket)))
                pours.push(
                    new look.Towards(across, 64, new move.Dir(along, 1)),
                    new ActionNode(() => { state.pours = i + 1 }),
                )
            }
            steps.push(new input.Hold(SNEAK, new SequenceNode(...pours)))
            return steps
        },
    }

    /** Breaks the walkway: down through it from the far end, then along under it, back. */
    const breaking = {
        name: "breaking the walkway",
        needs: { axe: 1 },
        fits: (p) => p.s === 6 && ((p.y === 2 && p.a >= 1 && p.a <= last) || (p.y === 0 && on_stream(p))),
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
    const parts = [floor, wall("the far wall", last), bed, wall("the near wall", 0), railing, pour, breaking]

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
     * them, without `until_near`). Every placed block costs a stone, for /ctf.
     */
    function needs_from(u, until_near = true) {
        const sum = { planks: 0, ice: 0, trapdoors: 0, gates: 0, water: 0, axe: 0, stone: 0 }
        for (let i = u; i < units.length; i++) {
            const needs = units[i].needs
            // the water buckets and the axe are kept: the most any one asks for
            for (const key in needs) sum[key] = key === "water" || key === "axe" ? Math.max(sum[key], needs[key]) : sum[key] + needs[key]
            if (until_near && units[i].near) break
        }
        sum.stone = sum.planks + sum.ice + sum.trapdoors + sum.gates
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
        // planks first, then logs for the rest
        if (wood_carried() < sum.planks)
            yield* run_node(new inventory.Take(plank.times(inventory.count(plank) + sum.planks - wood_carried()), { partial: true }))
        if (wood_carried() < sum.planks)
            yield* run_node(new inventory.Take(log.times(inventory.count(log) + Math.ceil((sum.planks - wood_carried()) / 4)), { partial: true }))
        yield* run_node(new inventory.Take(others(sum), { partial: true }))
    }

    /** While true, the floor lets go of sneak (see floor). */
    let restocking = false

    /**
     * The chest seen from the start's line: its top, at the side away from the floor. From the
     * near wall's top, 2 up, a look at the chest's middle would hit the wall under its feet.
     */
    const chest_point = () => center(-1.4, 0, 0.8)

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
        if (shortfall(sum).length === 0) return

        const walk_to = (s) => new look.Forward(new move.To(center(0, s, p.y)))
        restocking = true
        try {
            if ((yield* run_node(walk_to(0))) === Status.FAILURE) throw new Error("Couldn't walk to the supply chest")

            const opened = yield* run_node(new look.At(chest_point, new menu.Using(menu.CHESTS, new ActionNode(() => take(sum)))))
            const short = shortfall(sum)
            if (opened === Status.FAILURE) logger.info(`§eCouldn't open the supply chest; going on without: ${short.join(", ")}`)
            else if (short.length > 0) logger.info(`§eThe supply chest is short of: ${short.join(", ")}; going on anyway`)

            if ((yield* run_node(walk_to(p.s))) === Status.FAILURE) throw new Error("Couldn't walk back from the supply chest")
        } finally {
            restocking = false
        }
    }

    // ---- Deciding what to do from where the player is ----

    /** The nodes of the step chosen by choose, then marking it done. */
    let chosen = null

    /**
     * From the position: the step it expects, or a later one that fits (skipping ahead: the ones
     * before count as done). Fails (asking for help, through the job) when only a step it did
     * already fits, or none.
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
        const at = `${p.a} along, ${p.s} across, ${p.y} up`
        const done = parts.slice(0, state.step).reverse().find(step => step.fits(p))
        help.failed("water_catchment", done
            ? `at ${at}, ${done.name}, which is done; expected ${parts[state.step].name}`
            : `at ${at}, nowhere to go on with ${parts[state.step].name} from`)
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
        return y < state.start.y - 0.5 ? `fell below the floor, to y ${Math.floor(y)}` : null
    }

    // after a pause (asking for help, or you paused it) it chooses again from where the player is
    const work = new SequenceNode(
        new citadel.Fortify(),
        new FreshAfterPauseNode(new help.Guard("NoFall", below_floor, new ReactiveSequenceNode(
            new progress.Set(done, total, "Step"),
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
        tasks.job("Water catchment", work, { announce: false, bypass: null }),
    )
}
