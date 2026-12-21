/**
 * Builds an item catcher: a 9 wide floor `length` long that catches falling items, and a water
 * stream along one side that washes them across the floor and over its edge, in `push`. Start
 * standing on the floor's first block (placed by you): the corner on the edge the items leave from.
 * The floor runs `length` blocks `along` from there and 9 blocks away from `push`.
 *
 *   tasks.build_item_catcher(NORTH, EAST, { length: 3, wood: "oak" })
 *
 * Across the floor, from the edge the items leave (0) to the far side (8): planks, with packed ice
 * under the stream (7). A 2 high plank wall closes both ends. On 7, a trapdoor bed holds the water,
 * between fence gate railings on 5 and 8.
 *
 * First it prints what it needs to chat, shows the outline (and, with `chest`, the spot for a
 * supply chest: one block back from the start, against `along`, at foot height) and pauses:
 * resume to build.
 *
 * Needs planks (or logs to craft them), trapdoors and fence gates of `wood`, packed ice, two water
 * buckets (it fills them again at the end), an axe, and stone for /ctf.
 *
 * @param {number} along the way the floor runs from the start, `length` blocks
 * @param {number} push the way the water pushes the items (at right angles to `along`)
 * @param {{ length?: number, wood?: string, chest?: boolean }} [options]
 */
module.exports = function build_item_catcher(along, push, { length = 3, wood = "oak", chest = true } = {}) {
    const plank = item(`${wood}_planks`)
    const trapdoor = item(`${wood}_trapdoor`)
    const fence_gate = item(`${wood}_fence_gate`)
    const ice = item("packed_ice")
    const water = item("water_bucket")
    const bucket = item("bucket").exact()
    const back = direction.back(along)
    const across = direction.back(push) // the way the floor grows from the start
    const ICE_ROW = 7
    const REFILL_TICKS = 20 // between filling the buckets at the end
    const state = { done: 0, total: 0 }
    /** A step of the progress shown (the total is counted as the steps are made). */
    const step_done = () => {
        state.total++
        return new ActionNode(() => { state.done++ })
    }

    const planks = (n) => new inventory.Craft(plank, { until: n, stack: true })

    /** What it places, as [description, count]. */
    function requirements() {
        const planks_needed = 9 * length + 34 // the floor (with the start block), the walls, the walkway to pour from
        const placed = planks_needed - 1 + length + 3 * (length - 2) // all but the start block, reinforced
        return [
            [`${wood}_log (crafted into ${item.amount(planks_needed)} planks)`, Math.ceil(planks_needed / 4)],
            ["packed_ice", length],
            [`${wood}_trapdoor`, length - 2],
            [`${wood}_fence_gate`, 2 * (length - 2)],
            ["stone (for /ctf)", placed],
            ["water_bucket", 2],
            ["axe", 1],
        ]
    }

    function print_requirements() {
        const name = (id) => id[0].toUpperCase() + id.slice(1).replace(/_/g, " ")
        logger.info("§6Build Requirements:")
        for (const [id, count] of requirements()) logger.info(`§e${name(id)}: §f${item.amount(count)}`)
    }

    /** What it will build, from the start block: its bounding box, the chest, and an arrow the way the water pushes. */
    function plan() {
        const start = vec.player().floor().with({ y: vec.feet_y() })
        // the block `a` along, `s` across and `y` up from the start (fractions give points within)
        const cell = (a, s, y) => direction.cell(start, [along, across], a, s).add(vec(0, y, 0))
        const box = vec.box(cell(0, 0, -1), cell(length - 1, 8, 1))
        // through the middle of the length, from the stream to just past the edge
        const middle = (s) => cell((length - 1) / 2, s, 0.5).add(vec(0.5, 0, 0.5))
        const boxes = [{ box, color: 0xFFFF00 }]
        if (chest) boxes.push({ box: vec.box(cell(-1, 0, 0)), color: 0x00FF00 })
        return {
            boxes,
            arrows: [{ from: middle(7), to: middle(-1), color: 0x3F76E4 }],
        }
    }

    function floor() {
        const steps = []
        for (let i = 0; i < 9; i++) {
            const is_ice = i === ICE_ROW
            const block = is_ice ? ice : plank
            const slot = is_ice ? 3 : 0
            if (!is_ice) steps.push(planks(length))
            if (i !== 0) steps.push(new build.Bridge(across, 1, block, { slot }))
            steps.push(new build.Bridge(i % 2 === 0 ? along : back, length - 1, block, { slot }))
            steps.push(step_done())
        }
        // sneaking the whole time, also while crafting planks between bridges at the edge
        return [new input.Hold(SNEAK, new SequenceNode(...steps))]
    }

    function wall() {
        return [
            planks(18),
            new build.Pillar(1, plank, { slot: 0 }),
            new build.Bridge(push, 8, plank, { slot: 0 }),
            new build.Pillar(1, plank, { slot: 0 }),
            new build.Bridge(across, 8, plank, { slot: 0 }),
            step_done(),
        ]
    }

    function water_bed() {
        return [
            tasks.walk([push, 1], [back, 2]),
            new build.Place(trapdoor, 1, () => build.at(along, 0, 0.9, 1.5)),
            new build.StepUp(along),
            new input.Hold(SNEAK, new build.Bridge(back, length - 3, trapdoor, { slot: 1, pitch: 78 })),
            step_done(),
            tasks.walk([across, 1], [back, 1]),
            new wait.Ticks(10),
        ]
    }

    function railing() {
        const sign = direction.right(push) === back ? 1 : -1
        const at = (right, up, forward) => () => build.at(push, right, up, forward)
        // a fence gate on each side: placed sneaking, then used (opened) without
        const gate = (forward) => [
            new build.Place(fence_gate, 2, at(sign * 0.5, 0.5, forward), { sneak: true }),
            new wait.Ticks(2),
            new inventory.Holding(fence_gate, 2, new build.Use(at(sign * 0.5, 0.5, forward))),
            new wait.Ticks(2),
        ]

        const steps = [tasks.walk([push, 1], [along, 1])]
        const gates = length - 2
        for (let i = 0; i < gates; i++) {
            steps.push(...gate(2.05), ...gate(-1.05))
            if (i === Math.floor(gates / 2)) steps.push(step_done())
            steps.push(new input.Hold(SNEAK, new look.Towards(push, 0,
                i !== gates - 1 ? new move.Dir(along, 1) : new build.StepUp(along))))
        }
        steps.push(step_done())
        return steps
    }

    function place_water() {
        const spot = () => build.at(across, 0, -1, 1)
        const steps = [
            new move.Dir(push, 1),
            planks(length - 2),
            new build.Bridge(back, length - 2, plank, { slot: 0 }),
            step_done(),
        ]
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
        const pours = []
        for (let i = 0; i < length - 2; i++) {
            pours.push(...use_once(water), new wait.Ticks(10))
            // pick the water up again in between: only the ends stay sources; after the last one,
            // fill the buckets again (from the one before it: none with only one)
            if (i !== 0) pours.push(...(i === length - 3 ? [new ActionNode(refill)] : use_once(bucket)))
            pours.push(new look.Towards(across, 64, new move.Dir(along, 1)))
        }
        steps.push(new input.Hold(SNEAK, new SequenceNode(...pours)))
        // break the planks it stood on to pour from
        steps.push(new inventory.Holding(item.tools.axe, 0, new SequenceNode(
            new look.Towards(back, 0, new move.Dir(back, 1)),
            new NestNode(new look.Towards(back, 90), new input.Hold(ATTACK), new wait.Ticks(10)),
            new NestNode(new look.Towards(back, 0), new input.Hold(ATTACK), new move.Dir(back, length - 3)),
        )))
        steps.push(step_done())
        return steps
    }

    const guarded = [...floor(), ...wall(), ...water_bed(), ...wall(), ...railing()]
    const pour = place_water() // goes down to pour: no fall guard
    return new SequenceNode(
        new move.Here(),
        new ActionNode(print_requirements),
        new ui.Confirm(plan, "§eThe item catcher goes in the yellow box, the water pushes items "
            + `along the blue arrow.${chest ? " The supply chest goes in the green box." : ""}`
            + "\n§ePress the key to build, hold it to cancel."),
        new citadel.Fortify(),
        new ReactiveSequenceNode(
            new progress.Set(() => state.done, state.total, "Step"),
            new SequenceNode(new help.NoFall(0.5, new SequenceNode(...guarded)), ...pour),
        ),
    )
}
