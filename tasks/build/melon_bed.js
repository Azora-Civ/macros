/**
 * Builds a melon (or pumpkin) bed: 4 strips `length` long, the outer two dirt, tilled and seeded,
 * the middle two planks of any wood. Start standing on the bed's first block (placed by you, dirt):
 * a corner. The bed runs `length` blocks in `long_dir` from there and 4 wide in `short_dir`.
 *
 *   tasks.build_melon_bed(NORTH, WEST, { length: 20, seed: "melon_seeds" })
 *
 * Across the bed, from the start's strip (0) to the far one (3): dirt with stems, planks, planks,
 * dirt with stems.
 *
 * First it prints what it needs to chat, shows the outline (and, with `chest`, the spot for a
 * supply chest: one block back from the start, against `long_dir`, at foot height) and pauses:
 * resume to build.
 *
 * It builds in steps: the strips one by one, then four passes along the bed that each work one
 * outer strip while walking the middle strip beside it, looking sideways down at it (PASS_PITCH)
 * and pressing use every other tick: tilling the far strip (walking strip 2) and the near one
 * (back along strip 1), then seeding the near strip and the far one the same way. It keeps
 * track of what it has done. It runs as
 * a job: when something fails it asks for help, and after you resume it decides from where the
 * player stands what to do: the step it expected, or a later one (what came before counts as
 * done). Bridging places a block only where it stops at an edge, so going over a part already
 * built places nothing; working a block again does nothing (a hoe on farmland, seeds on a stem).
 *
 * With `chest`, it restocks from the supply chest: at the start, at the end of every second
 * strip, and before seeding (each on the start's line, `a` 0). It takes what it needs until the next such point; what the
 * chest doesn't have either, it names in chat, and it goes on anyway.
 *
 * Needs dirt, planks of any wood (or logs to craft them), the seeds, a hoe, and stone for /ctf.
 *
 * @param {number} long_dir the way the bed runs from the start, `length` blocks
 * @param {number} short_dir the way its 4 strips follow each other (at right angles to `long_dir`)
 * @param {{ length?: number, seed?: string, chest?: boolean }} [options]
 */
module.exports = function build_melon_bed(long_dir, short_dir, { length = 20, seed = "melon_seeds", chest = true } = {}) {
    const dirt = item("dirt").exact()
    // any wood: planks of one kind, or logs (stripped too) crafted into them
    const plank = item("_planks")
    const log = item("_log")
    const seeds = item(seed).exact()
    const hoe = item.tools.hoe
    const stone = item("stone").exact()
    const back = direction.back(long_dir)
    const last = length - 1 // the far end, along
    const HOE_SLOT = 0
    const DIRT_SLOT = 1
    const SEED_SLOT = 2
    const PLANK_SLOT = 3
    /**
     * The pitch of a pass, looking sideways from the middle of a strip: from eye height (1.62) it
     * hits the floor about 0.75 out, a quarter into the strip beside it.
     */
    const PASS_PITCH = 65
    /** Ticks it keeps using at the end of a pass, standing on the last block. */
    const END_TICKS = 4

    /**
     * What it thinks it has done: `step` indexes `parts` (below), and the strips done. `start`:
     * the start block (feet height), set before the confirmation.
     */
    const state = { start: null, step: 0, rows: 0 }

    const is_wood = (strip) => strip === 1 || strip === 2
    const planks = (n) => new inventory.Craft(plank, { until: n, stack: true })

    /** The block `a` along, `s` across and `y` up from the start (fractions give points within). */
    const cell = (a, s, y) => direction.cell(state.start, [long_dir, short_dir], a, s).add(vec(0, y, 0))
    /** The middle of that block's floor: where to stand on it. */
    const center = (a, s, y) => cell(a, s, y).add(vec(0.5, 0, 0.5))

    /** Where the player is: { a, s, y } as for cell; y 0 on the bed. */
    function where() {
        const rel = vec.player().floor().sub(state.start)
        return {
            a: rel.dot(direction.to_vec(long_dir)),
            s: rel.dot(direction.to_vec(short_dir)),
            y: vec.feet_y() - state.start.y,
        }
    }

    const on_bed = (p) => p.y === 0 && p.a >= 0 && p.a <= last && p.s >= 0 && p.s <= 3

    // ---- The steps. Each: where it can carry on from (fits), and the nodes doing the rest of it from there (rest). ----

    /** The strips, one by one: from the start of the first one not done (the end of the one before). */
    const strips = {
        name: "the bed",
        fits: on_bed,
        rest(p) {
            // standing on a strip: the ones before it are there
            state.rows = Math.max(state.rows, Math.min(p.s, 3))
            const r = state.rows
            // to the strip's start over strips that are done: onto the one before, then along it
            const steps = r === 0
                ? [new move.To(center(0, 0, 0))]
                : [new move.To(center(p.a, r - 1, 0)), new move.To(center((r - 1) % 2 === 0 ? last : 0, r - 1, 0))]
            for (let i = r; i < 4; i++) {
                const block = is_wood(i) ? plank : dirt
                const slot = is_wood(i) ? PLANK_SLOT : DIRT_SLOT
                if (is_wood(i)) steps.push(planks(length))
                if (i !== 0) steps.push(new build.Bridge(short_dir, 1, block, { slot }))
                steps.push(new build.Bridge(i % 2 === 0 ? long_dir : back, last, block, { slot }))
                steps.push(new ActionNode(() => { state.rows = i + 1 }))
                if (i % 2 === 1) steps.push(new ActionNode(restock)) // ends at the near end, on the start's line
            }
            // Bridge sneaks itself: walking to a strip, crafting and restocking go unsneaked
            return steps
        },
        /** Per strip, as for each step's needs (below). Strip 0: the start block is there. */
        strip_needs: (i) => is_wood(i) ? { planks: length } : { dirt: i === 0 ? last : length },
    }

    /**
     * A pass: walks strip `walk` in `dir` from end to end, holding `tool` (hotbar `slot`), looking
     * sideways at the strip beside it in `side` at PASS_PITCH and pressing use every other tick;
     * at the end it keeps using for END_TICKS. It fits on `walk`, carrying on from where it stands
     * (the blocks behind count as done), and where the step before ends (`from_before`): from
     * there it starts at the beginning.
     */
    function pass(name, walk, side, dir, tool, slot, needs, from_before) {
        const first_a = dir === long_dir ? 0 : last
        const end_a = last - first_a
        return {
            name,
            needs,
            fits: (p) => (on_bed(p) && p.s === walk) || (p.y === 0 && p.a === from_before.a && p.s === from_before.s),
            rest(p) {
                const from_a = p.s === walk ? p.a : first_a
                return [new inventory.Holding(tool, slot, new SequenceNode(
                    new move.To(center(from_a, walk, 0)),
                    new look.Towards(side, PASS_PITCH, new SequenceNode(
                        new wait.Ticks(look.AIM_TICKS + 1), // turned before the first use
                        new input.Keys({ [USE]: input.ALTERNATE }, new SequenceNode(
                            new move.To(center(end_a, walk, 0)),
                            new wait.Ticks(END_TICKS),
                        )),
                    )),
                ))]
            },
        }
    }

    const far = short_dir
    const near = direction.back(short_dir)
    const seed_needs = { seeds: length }
    /**
     * In the order they're built: the bed (ends at a 0 on strip 3), tilling the far strip (ends at
     * the far end) and the near one (ends at a 0, by the chest), seeding the near strip (ends at
     * the far end) and the far one (ends by the chest).
     */
    const parts = [
        strips,
        pass("tilling the far strip", 2, far, long_dir, hoe, HOE_SLOT, { hoe: 1 }, { a: 0, s: 3 }),
        pass("tilling the near strip", 1, near, back, hoe, HOE_SLOT, { hoe: 1 }, { a: last, s: 2 }),
        pass("seeding the near strip", 1, near, long_dir, seeds, SEED_SLOT, seed_needs, { a: 0, s: 1 }), // on its strip already
        pass("seeding the far strip", 2, far, back, seeds, SEED_SLOT, seed_needs, { a: last, s: 1 }),
    ]

    // ---- What it needs, and restocking from the supply chest ----

    /**
     * The work in order: the strips, then the passes. Each: what it uses (planks counted as
     * planks, logs crafted into 4) and whether it ends on the start's line (near), where it can
     * reach the chest.
     */
    const units = [
        ...Array.from({ length: 4 }, (_, i) => ({ needs: strips.strip_needs(i), near: i % 2 === 1 })),
        ...parts.slice(1).map((part, i) => ({ needs: part.needs, near: i % 2 === 1 })),
    ]
    /** The unit it's on. */
    const unit = () => state.step === 0 ? state.rows : 4 + state.step - 1

    /**
     * What the units from `u` use: up to and with the next one that ends near the chest (all of
     * them, without `until_near`). Every placed block costs a stone, for /ctf.
     */
    function needs_from(u, until_near = true) {
        const sum = { dirt: 0, planks: 0, seeds: 0, hoe: 0, stone: 0 }
        for (let i = u; i < units.length; i++) {
            const needs = units[i].needs
            // the hoe is kept: the most any one asks for
            for (const key in needs) sum[key] = key === "hoe" ? Math.max(sum[key], needs[key]) : sum[key] + needs[key]
            if (until_near && units[i].near) break
        }
        sum.stone = sum.dirt + sum.planks
        return sum
    }

    function print_requirements() {
        const all = needs_from(0, false)
        logger.info(`§6Build Requirements §7(4 x ${length} blocks)§6:`)
        logger.info(`§eDirt: §f${item.amount(all.dirt)}`)
        logger.info(`§eLogs of any wood: §f${item.amount(Math.ceil(all.planks / 4))} §7(crafted into ${all.planks} planks; planks do too)`)
        logger.info(`§e${seed[0].toUpperCase() + seed.slice(1).replace(/_/g, " ")}: §f${item.amount(all.seeds)}`)
        logger.info(`§eHoe: §f${all.hoe}`)
        logger.info(`§eStone (for /ctf): §f${item.amount(all.stone)}`)
    }

    /** What it will build: its bounding box, the strips it plants, and the chest. */
    function plan() {
        const boxes = [
            { box: vec.box(cell(0, 0, -1), cell(last, 3, 0)), color: 0xFFFF00 },
            { box: vec.box(cell(0, 0, -1), cell(last, 0, -1)), color: 0x8B5A2B },
            { box: vec.box(cell(0, 3, -1), cell(last, 3, -1)), color: 0x8B5A2B },
        ]
        if (chest) boxes.push({ box: vec.box(cell(-1, 0, 0)), color: 0x00FF00 })
        return { boxes }
    }

    /** Planks carried, counting each log as the 4 planks it crafts into. */
    const wood_carried = () => inventory.count(plank) + 4 * inventory.count(log)

    /** The items besides wood that `sum` (from needs_from) asks for. */
    const others = (sum) => item.list(dirt.times(sum.dirt), seeds.times(sum.seeds), stone.times(sum.stone), hoe.times(sum.hoe))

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

    const chest_point = () => center(-1, 0, 0.5)

    /**
     * When it stands on the start's line on the bed and the work until the next time it's there
     * needs more than it carries: walks to the start, takes what's missing from the chest, says
     * what the chest didn't have either, and walks back, all without sneaking. Without `chest`, or
     * anywhere else, nothing.
     */
    function* restock() {
        if (!chest) return
        const p = where()
        if (!on_bed(p) || p.a !== 0) return
        const sum = needs_from(unit())
        if (shortfall(sum).length === 0) return

        const walk_to = (s) => new look.Forward(new move.To(center(0, s, 0)))
        if ((yield* run_node(walk_to(0))) === Status.FAILURE) throw new Error("Couldn't walk to the supply chest")

        // not sneaking: sneaking, the click would place the held block on the chest
        const opened = yield* run_node(new look.At(chest_point, new menu.Using(menu.CHESTS, new ActionNode(() => take(sum)))))
        const short = shortfall(sum)
        if (opened === Status.FAILURE) logger.info(`§eCouldn't open the supply chest; going on without: ${short.join(", ")}`)
        else if (short.length > 0) logger.info(`§eThe supply chest is short of: ${short.join(", ")}; going on anyway`)

        if ((yield* run_node(walk_to(p.s))) === Status.FAILURE) throw new Error("Couldn't walk back from the supply chest")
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
            if (i !== state.step) logger.debug(`melon bed: skipping ahead to ${parts[i].name}`)
            state.step = i
            chosen = new SequenceNode(...parts[i].rest(p), new ActionNode(() => { state.step = i + 1 }))
            return Status.SUCCESS
        }
        const at = `${p.a} along, ${p.s} across, ${p.y} up`
        const done = parts.slice(0, state.step).reverse().find(step => step.fits(p))
        help.failed("melon_bed", done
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

    // progress: each strip, then each pass
    const total = 4 + parts.length - 1
    const done = () => state.step === 0 ? state.rows : 4 + state.step - 1

    const below_bed = () => {
        const player = Player.getPlayer()
        if (!player) return null
        const y = player.getPos().y
        return y < state.start.y - 0.5 ? `fell off the bed, to y ${Math.floor(y)}` : null
    }

    // after a pause (asking for help, or you paused it) it chooses again from where the player is
    const work = new SequenceNode(
        new citadel.Fortify(),
        new FreshAfterPauseNode(new help.Guard("NoFall", below_bed, new ReactiveSequenceNode(
            new progress.Set(done, total, "Step"),
            build_all,
        ))),
    )

    return new SequenceNode(
        new move.Here(),
        new ActionNode(() => { state.start = vec.player().floor().with({ y: vec.feet_y() }) }),
        new ActionNode(print_requirements),
        new ui.Confirm(plan, "§eThe melon bed goes in the yellow box, the stems in the brown ones."
            + `${chest ? " The supply chest goes in the green box." : ""}`
            + "\n§ePress the key to build, hold it to cancel."),
        tasks.job("Melon bed", work, { announce: false }),
    )
}
