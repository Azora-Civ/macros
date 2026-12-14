/**
 * Builds an item collector: a 9 wide floor `length` long (planks, with two packed ice strips), a
 * plank wall on both sides, a trapdoor bed and fence gate railing for the water, and the water
 * stream itself. `long_dir` is along the stream, `short_dir` across it.
 *
 *   tasks.build_item_collect(NORTH, WEST, { length: 3, wood: "oak" })
 *
 * Needs planks (or logs to craft them), trapdoors and fence gates of `wood`, packed ice, a water
 * bucket, a bucket, an axe, and stone for /ctf.
 *
 * @param {number} long_dir
 * @param {number} short_dir
 * @param {{ length?: number, wood?: string }} [options]
 */
module.exports = function build_item_collect(long_dir, short_dir, { length = 3, wood = "oak" } = {}) {
    const plank = item(`${wood}_planks`)
    const trapdoor = item(`${wood}_trapdoor`)
    const fence_gate = item(`${wood}_fence_gate`)
    const ice = item("packed_ice")
    const water = item("water_bucket")
    const bucket = item("bucket").exact()
    const back_long = direction.back(long_dir)
    const back_short = direction.back(short_dir)
    const state = { done: 0 }

    const planks = (n) => new inventory.Craft(plank, { until: n, stack: true })
    const wait_ms = (ms) => new wait.Millis(ms)

    function floor() {
        const steps = []
        for (let i = 0; i < 9; i++) {
            const is_ice = i === 6 || i === 7
            const block = is_ice ? ice : plank
            const slot = is_ice ? 3 : 0
            if (!is_ice) steps.push(planks(length))
            if (i !== 0) steps.push(new build.Bridge(short_dir, 1, block, { slot }))
            steps.push(new build.Bridge(i % 2 === 0 ? long_dir : back_long, length - 1, block, { slot }))
            steps.push(new ActionNode(() => { state.done++ }))
        }
        return steps
    }

    function wall() {
        return [
            planks(18),
            new build.Pillar(1, plank, { slot: 0 }),
            new build.Bridge(back_short, 8, plank, { slot: 0 }),
            new build.Pillar(1, plank, { slot: 0 }),
            new build.Bridge(short_dir, 8, plank, { slot: 0 }),
            new ActionNode(() => { state.done++ }),
        ]
    }

    function water_bed() {
        return [
            tasks.walk([back_short, 1], [back_long, 2]),
            new build.Place(trapdoor, 1, () => build.at(long_dir, 0, 0.9, 1.5)),
            new build.StepUp(long_dir),
            new input.Hold(SNEAK, new build.Bridge(back_long, length - 3, trapdoor, { slot: 1, pitch: 78 })),
            new ActionNode(() => { state.done++ }),
            tasks.walk([short_dir, 1], [back_long, 1]),
            wait_ms(500),
        ]
    }

    function railing() {
        const sign = direction.right(back_short) === back_long ? 1 : -1
        const at = (right, up, forward) => () => build.at(back_short, right, up, forward)
        // a fence gate on each side: placed sneaking, then used (opened) without
        const gate = (forward) => [
            new build.Place(fence_gate, 2, at(sign * 0.5, 0.5, forward), { sneak: true }),
            wait_ms(100),
            new inventory.Holding(fence_gate, 2, new build.Use(at(sign * 0.5, 0.5, forward))),
            wait_ms(100),
        ]

        const steps = [tasks.walk([back_short, 1], [long_dir, 1])]
        const gates = length - 2
        for (let i = 0; i < gates; i++) {
            steps.push(...gate(2.05), ...gate(-1.05))
            if (i === Math.floor(gates / 2)) steps.push(new ActionNode(() => { state.done++ }))
            steps.push(new input.Hold(SNEAK, new look.Towards(back_short, 0,
                i !== gates - 1 ? new move.Dir(long_dir, 1) : new build.StepUp(long_dir))))
        }
        steps.push(new ActionNode(() => { state.done++ }))
        return steps
    }

    function place_water() {
        const spot = () => build.at(short_dir, 0, -1, 1)
        const steps = [
            new move.Dir(back_short, 1),
            planks(length - 2),
            new build.Bridge(back_long, length - 2, plank, { slot: 0 }),
            new ActionNode(() => { state.done++ }),
        ]
        const pours = []
        for (let i = 0; i < length - 2; i++) {
            pours.push(new inventory.Holding(water, 4, new build.Use(spot)), wait_ms(500))
            // pick the water up again in between: only the ends stay sources
            if (i !== 0 && i !== length - 3) pours.push(new inventory.Holding(bucket, 4, new build.Use(spot)))
            pours.push(new look.Towards(short_dir, 64, new move.Dir(long_dir, 1)))
        }
        steps.push(new input.Hold(SNEAK, new SequenceNode(...pours)))
        // break the planks it stood on to pour from
        steps.push(new inventory.Holding(item.tools.axe, 0, new SequenceNode(
            new look.Towards(back_long, 0, new move.Dir(back_long, 1)),
            new NestNode(new look.Towards(back_long, 90), new input.Hold(ATTACK), wait_ms(500)),
            new NestNode(new look.Towards(back_long, 0), new input.Hold(ATTACK), new move.Dir(back_long, length - 3)),
        )))
        steps.push(new ActionNode(() => { state.done++ }))
        return steps
    }

    return new SequenceNode(
        new move.Here(),
        new citadel.Fortify(),
        new ReactiveSequenceNode(
            new progress.Set(() => state.done, 16, "Step"),
            new SequenceNode(
                new help.NoFall(0.5, new SequenceNode(
                    ...floor(),
                    ...wall(),
                    ...water_bed(),
                    ...wall(),
                    ...railing(),
                )),
                ...place_water(), // goes down to pour: no fall guard
            ),
        ),
    )
}
