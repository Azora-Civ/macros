/**
 * Builds one layer of a crop farm: a plank walkway from the start, and off it strips of farmland
 * two wide with wall blocks around them, tilled and planted. Start standing on the layer's start
 * (placed by you: its lodestone).
 *
 *   tasks.build_crop_layer(WEST, NORTH, { rows: 2, depth: 3, seed: "wheat_seeds" })
 *
 *   wwwwwww     w wall, f farmland, p planks, l the start; all at the same height
 *   wffwffw
 *   wffwffw     the walkway runs `row_dir` (here left), 3 blocks for each strip;
 *   wffwffw     the strips run `depth` blocks `col_dir` (here up)
 *   ppppppl
 *         w   and behind the start a column of walls 3 high (from the layer's height up), with a
 *             row of walls on top of it as long as the walkway: the back wall
 *
 * First it prints what it needs to chat, shows the outline (and, with `chest`, the spot for a
 * supply chest: one block back from the start, against `row_dir`, at foot height) and pauses:
 * resume to build. At the end it walks back to the start.
 *
 * It builds in steps: the walkway; the dirt, strip by strip from the far end (out along one half,
 * back along the other); the walls, two columns a step (out along one, across, back along the
 * next, and joined to the walls before); then for each strip four passes along it, walking one
 * half and working the other: till, till, seed, seed. Last the back wall, and down from its far end
 * onto the walkway. It doesn't jump or drop onto farmland, so it tramples nothing.
 *
 * It keeps track of the step, and runs as a job: when something fails it asks for help, and after
 * you resume it carries on with that step from where the player stands: on what the step was
 * building, or else over the walkway. Bridging places a block only where it stops at an edge, so
 * going over a part already built places nothing: run again from the start, it repairs a layer
 * (all but the back wall: with its column there it can't get up, and skips it).
 *
 * It never sneaks on the start (on a lodestone, that rides the elevator down).
 *
 * With `chest`, before a step it doesn't carry enough for it walks to the start and takes as many
 * steps' worth as fit in its inventory. What the chest doesn't have either, it names in chat, and
 * it goes on anyway.
 *
 * Needs planks, dirt, wall blocks (planks and walls of any kind), the seeds, a hoe, and stone for /ctf.
 *
 * @param {number} row_dir the way the walkway runs from the start, and the strips follow each other
 * @param {number} col_dir the way the strips run from the walkway (at right angles to `row_dir`)
 * @param {{ rows: number, depth: number, seed: string, chest?: boolean }} options
 */
module.exports = function build_crop_layer(row_dir, col_dir, { rows, depth, seed, chest = true }) {
    const plank = item("_planks")
    const dirt = item("dirt").exact()
    const wall = item("_wall")
    const seeds = item(seed).exact()
    const hoe = item.tools.hoe
    const stone = item("stone").exact()
    const HOE_SLOT = 0
    const DIRT_SLOT = 1
    const SEED_SLOT = 2
    const PLANK_SLOT = 3
    const WALL_SLOT = 4
    const STACK = 64
    const width = 3 * rows // the last wall column, and the end of the walkway

    /** The pitch of a pass, looking sideways: it hits the floor about 0.75 out, in the half beside it. */
    const PASS_PITCH = 65
    /** Ticks it keeps using at the end of a pass, standing on the last block. */
    const END_TICKS = 4
    /** Standing higher than this above the start is standing on a wall (0.5 up). */
    const ON_WALL = 0.25
    /** Where the first wall of a column is clicked on the walkway's side: this far from the middle towards the player (missing a wall already there), and down from its top. */
    const FIRST_SIDE = 0.28
    const FIRST_DOWN = 0.35
    const FIRST_TRIES = 3
    /** How far past the walkway's edge it hangs (sneaking) to work behind it; past 0.3 it'd fall. */
    const HANG = 0.22
    /** The height of the back wall's column, in blocks above the layer's: standing on it is ON_WALL more. */
    const BACK_HEIGHT = 2
    const DROP_TICKS = 60

    /** The start block (feet height), set before the confirmation; and the step it's on. */
    const state = { start: null, step: 0 }

    // ---- Layer space: cells { s, c }, `s` blocks along row_dir and `c` along col_dir from the start ----

    const cell = (s, c) => ({ s, c })
    const same = (p, q) => p.s === q.s && p.c === q.c
    /** The block of a cell, `y` up from the start (-1: the layer's blocks). */
    const block = ({ s, c }, y = 0) => direction.cell(state.start, [row_dir, col_dir], s, c).add(vec(0, y, 0))
    /** The middle of that block's floor: where to stand on it. */
    const center = (p, y = 0) => block(p, y).add(vec(0.5, 0, 0.5))
    const walk = (p) => new move.To(center(p))

    /** Where the player is: a cell, and y above the start (farmland a bit below 0, walls 0.5). */
    function where() {
        const pos = vec.player()
        const rel = pos.floor().sub(state.start)
        return {
            s: rel.dot(direction.to_vec(row_dir)),
            c: rel.dot(direction.to_vec(col_dir)),
            y: pos.y - state.start.y,
        }
    }

    const on_layer = (p) => p.y > -0.2 && p.y < 0.7 && p.s >= 0 && p.s <= width && p.c >= 0 && p.c <= depth + 1

    /**
     * The way to the walkway, with all the dirt there: straight back along the column it's in.
     * Null from the first wall column, which ends at the start.
     */
    const to_walkway = (p) => p.c === 0 ? [] : p.s > 0 ? [walk(cell(p.s, 0))] : null

    // ---- Paths: bridged from corner to corner ----

    /** The straight parts of a path: where each starts, its unit step, its length and direction. */
    const parts_of = (corners) => corners.slice(1).map((to, i) => {
        const from = corners[i]
        const d = cell(Math.sign(to.s - from.s), Math.sign(to.c - from.c))
        const dir = d.s === 1 ? row_dir : d.s === -1 ? direction.back(row_dir)
            : d.c === 1 ? col_dir : direction.back(col_dir)
        return { from, d, dir, n: Math.abs(to.s - from.s) + Math.abs(to.c - from.c) }
    })
    const step_along = ({ from, d }, k) => cell(from.s + k * d.s, from.c + k * d.c)

    /** The first part of a path that `p` is on, and how far along it ({ part, k }); null when on none. */
    function on_path(parts, p) {
        for (let part = 0; part < parts.length; part++)
            for (let k = 0; k <= parts[part].n; k++)
                if (same(step_along(parts[part], k), p)) return { part, k }
        return null
    }

    /**
     * Bridges the path from there on. It counts from one block back: after a pause the player may
     * hang over the edge, its middle above a block that isn't there yet.
     */
    function bridge_from(parts, { part, k }, what, options) {
        const nodes = []
        for (let i = part; i < parts.length; i++) {
            const from = i === part ? Math.max(0, k - 1) : 0
            nodes.push(
                new ActionNode(() => move.set_origin(center(step_along(parts[i], from)))),
                new build.Bridge(parts[i].dir, parts[i].n - from, what, options),
            )
        }
        return nodes
    }

    // ---- The steps. Each: what it uses (needs), whether the player is in the middle of it (busy), ----
    // ---- the nodes doing the rest from there (rest), and else the way to the walkway (leave) and  ----
    // ---- all of it from there (all).                                                              ----

    /** The walkway, from the start. */
    function walkway() {
        const parts = parts_of([cell(0, 0), cell(width, 0)])
        const bridge = (at) => bridge_from(parts, at, plank, { slot: PLANK_SLOT })
        return {
            name: "the walkway",
            needs: { planks: width },
            busy: (p) => p.c === 0 && p.s > 0,
            rest: (p) => bridge(on_path(parts, p)),
            leave: (p) => same(p, cell(0, 0)) ? [] : null,
            all: () => [new build.OffStart(center(cell(0, 0)), row_dir, plank, PLANK_SLOT), ...bridge({ part: 0, k: 0 })],
        }
    }

    /** The dirt of strip `i`: out along its far half, back along the near one onto the walkway. */
    function strip(i) {
        const near = 3 * i + 1
        const far = near + 1
        const parts = parts_of([cell(far, 0), cell(far, depth), cell(near, depth), cell(near, 0)])
        const bridge = (at) => bridge_from(parts, at, dirt, { slot: DIRT_SLOT })
        return {
            name: `the dirt of strip ${i + 1}`,
            needs: { dirt: 2 * depth },
            busy: (p) => p.c > 0 && on_path(parts, p) !== null,
            rest: (p) => bridge(on_path(parts, p)),
            leave: (p) => p.c === 0 ? [] : null, // no walking back over dirt that may not be there yet
            all: () => [walk(cell(far, 0)), ...bridge({ part: 0, k: 0 })],
        }
    }

    /**
     * The first wall of column `x`, beside the walkway: placed from the dirt next to it (`stand`;
     * a wall is 1.5 high for the player, so it can't go down while hanging over its spot), then
     * onto it. Sneaking: when it didn't go down, that gets stuck at the edge, and it tries again.
     */
    function first_wall(x, stand) {
        const towards = direction.to_vec(row_dir).scale(stand.s - x)
        const aim = center(cell(x, 0)).add(direction.to_vec(col_dir).scale(0.5))
            .add(towards.scale(FIRST_SIDE)).add(vec(0, -FIRST_DOWN, 0))
        return new ActionNode(function* first_wall() {
            for (let i = 0; i < FIRST_TRIES; i++) {
                const status = yield* run_node(new SequenceNode(
                    walk(stand),
                    new inventory.Holding(wall, WALL_SLOT, new SequenceNode(
                        // turned before the use, which else goes to what it looked at before
                        new look.At(aim, new wait.Ticks(look.AIM_TICKS + 1)),
                        new build.Use(aim),
                    )),
                    new input.Hold(SNEAK, new move.To(center(cell(x, 1)), { eps: 0.08 })),
                ))
                if (status === Status.SUCCESS) return
                if (inventory.count(wall) === 0) break
            }
            throw new Error(`Couldn't place the first wall of column ${x}`)
        })
    }

    /**
     * Wall column `x` (6 apart) from the walkway to the far side; there back to the walls of the
     * step before; and if there is a next column, across to it and along it to the walkway.
     */
    function walls(x) {
        const top = depth + 1
        const stand = cell(x === 0 ? 1 : x - 1, 1)
        const next = x + 3 <= width
        const parts = parts_of([
            cell(x, 1), cell(x, top),
            ...(x > 0 ? [cell(x - 2, top)] : []),
            ...(next ? [cell(x + 3, top), cell(x + 3, 1)] : x > 0 ? [cell(x, top)] : []),
        ])
        const bridge = (at) => bridge_from(parts, at, wall, { slot: WALL_SLOT, wall: true })
        return {
            name: `the walls from column ${x}`,
            needs: { walls: top + (x > 0 ? 2 : 0) + (next ? 2 + top : 0) },
            // beside the walkway on the dirt it's hanging over the edge at most: not on the wall yet
            busy: (p) => p.y > ON_WALL && on_path(parts, p) !== null,
            rest: (p) => bridge(on_path(parts, p)),
            // hanging over the spot of the first wall: back onto the dirt
            leave: (p) => p.c === 1 && p.s === x && p.y <= ON_WALL ? [walk(stand), walk(cell(stand.s, 0))] : to_walkway(p),
            all: () => [walk(cell(stand.s, 0)), walk(stand), first_wall(x, stand), ...bridge({ part: 0, k: 0 })],
        }
    }

    /**
     * A pass: walks column `on` from end to end (`out`: away from the walkway), looking sideways
     * at column `at` beside it and pressing use every other tick with `tool` in hand; at the end
     * it keeps using for END_TICKS. `follows`: it comes right after a pass over the strip, which
     * ended at this one's beginning, on either half.
     */
    function pass(name, on, at, out, tool, slot, needs, follows) {
        const first = out ? 1 : depth
        const last = depth + 1 - first
        const side = at > on ? row_dir : direction.back(row_dir)
        const from = (c) => [new inventory.Holding(tool, slot, new SequenceNode(
            walk(cell(on, c)),
            new look.Towards(side, PASS_PITCH, new SequenceNode(
                new wait.Ticks(look.AIM_TICKS + 1), // turned before the first use
                new input.Keys({ [USE]: input.ALTERNATE }, new SequenceNode(
                    walk(cell(on, last)),
                    new wait.Ticks(END_TICKS),
                )),
            )),
        ))]
        const in_strip = (p) => p.s === on && p.c >= 1 && p.c <= depth
        return {
            name,
            needs,
            busy: (p) => in_strip(p) || (follows && p.s === at && p.c === first),
            rest: (p) => from(in_strip(p) ? p.c : first),
            leave: to_walkway,
            all: () => [walk(cell(on, 0)), ...from(first)],
        }
    }

    /** Tilling and seeding strip `i`: up the far half, down the near one, twice. */
    function crops(i) {
        const near = 3 * i + 1
        const far = near + 1
        const n = i + 1
        return [
            // the first asks for all four: between them it doesn't pass the walkway
            pass(`tilling strip ${n}`, far, near, true, hoe, HOE_SLOT, { hoe: 1, seeds: 2 * depth }, false),
            pass(`tilling strip ${n}, back`, near, far, false, hoe, HOE_SLOT, {}, true),
            pass(`seeding strip ${n}`, near, far, true, seeds, SEED_SLOT, {}, true),
            pass(`seeding strip ${n}, back`, far, near, false, seeds, SEED_SLOT, {}, true),
        ]
    }

    /**
     * The first wall of the back wall, behind the start, then onto it. It hangs over the back edge
     * of the plank beside the start: from there it sees the start's back side, and is out of the
     * wall's way. Then it sneaks along that edge onto the wall; its middle stays off the start (a
     * lodestone would take it down), and with no wall there it stays hanging on the edge.
     * Gives false when it can't get over or along the edge: the row on top, or the
     * column's next wall, is already there.
     */
    function* onto_back_wall() {
        const over_edge = (s) => center(cell(s, 0)).add(direction.to_vec(col_dir).scale(-0.5 - HANG))
        const aim = center(cell(0, 0)).add(direction.to_vec(col_dir).scale(-0.5))
            .add(direction.to_vec(row_dir).scale(FIRST_SIDE)).add(vec(0, -FIRST_DOWN, 0))
        const sneak_to = (pos, eps) => new input.Hold(SNEAK, new move.To(pos, { eps }))
        for (let i = 0; i < FIRST_TRIES; i++) {
            if ((yield* run_node(walk(cell(1, 0)))) === Status.FAILURE) throw new Error("Couldn't walk to the plank beside the start")
            if ((yield* run_node(sneak_to(over_edge(1), 0.05))) === Status.FAILURE) return false
            const placed = yield* run_node(new input.Hold(SNEAK, new inventory.Holding(wall, WALL_SLOT, new SequenceNode(
                new look.At(aim, new wait.Ticks(look.AIM_TICKS + 1)),
                new build.Use(aim),
            ))))
            if (placed === Status.FAILURE) throw new Error("Couldn't place the wall behind the start")
            if ((yield* run_node(sneak_to(over_edge(0), 0.05))) === Status.FAILURE) return false
            const on = yield* run_node(sneak_to(center(cell(0, -1)), 0.08))
            if (on === Status.SUCCESS && where().y > ON_WALL) return true
        }
        throw new Error("Couldn't get onto the wall behind the start")
    }

    /** The back wall: the column behind the start, then the row on top of it; then down onto the walkway. */
    function back_wall() {
        const parts = parts_of([cell(0, -1), cell(width, -1)])
        const top = BACK_HEIGHT + ON_WALL
        const row = (at) => [
            ...bridge_from(parts, at, wall, { slot: WALL_SLOT, wall: true }),
            // 2.5 down: no damage. Steering until it stands there
            new move.To(center(cell(width, 0))),
            new move.Steer(center(cell(width, 0)), new ActionNode(function* drop() {
                const deadline = runner.ticks() + DROP_TICKS
                while (where().y > 0.1) {
                    if (runner.ticks() > deadline) throw new Error("Didn't land on the walkway")
                    yield
                }
            })),
        ]
        const column = (height) => [
            new move.To(center(cell(0, -1)), { eps: 0.08 }),
            new build.Pillar(height, wall, { slot: WALL_SLOT }),
            ...row({ part: 0, k: 0 }),
        ]
        return {
            name: "the back wall",
            needs: { walls: BACK_HEIGHT + 1 + width },
            // on the row, or on the column
            busy: (p) => p.c === -1 && p.y > ON_WALL && (p.y > top ? p.s >= 0 && p.s <= width : p.s === 0),
            rest: (p) => p.y > top ? row(on_path(parts, p)) : column(BACK_HEIGHT - Math.floor(p.y)),
            // hanging over the back edge: back onto the plank
            leave: (p) => p.c === -1 && p.y > -0.2 && p.y <= ON_WALL && (p.s === 0 || p.s === 1)
                ? [walk(cell(1, 0))] : on_layer(p) ? to_walkway(p) : null,
            all: () => [new ActionNode(function* back_wall() {
                if (yield* onto_back_wall()) return yield* run_node(new SequenceNode(...column(BACK_HEIGHT)))
                logger.info("§eCouldn't step onto the wall behind the start: taking the back wall as built already")
                return yield* run_node(walk(cell(1, 0)))
            })],
        }
    }

    const back = back_wall()
    const from_far = Array.from({ length: rows }, (_, i) => rows - 1 - i)
    const steps = [
        walkway(),
        ...from_far.map(strip),
        ...Array.from({ length: Math.ceil((rows + 1) / 2) }, (_, k) => walls(6 * k)),
        ...from_far.flatMap(crops),
        back,
        {
            name: "the walk back to the start",
            needs: {},
            busy: () => false,
            rest: () => [],
            leave: to_walkway,
            all: () => [new look.Forward(walk(cell(0, 0)))],
        },
    ]

    // ---- What it needs ----

    /** What `list` (steps) uses, summed (the hoe is kept: one does). Every placed block costs a stone, for /ctf. */
    function needs_of(list) {
        const sum = { planks: 0, dirt: 0, walls: 0, seeds: 0, hoe: 0, stone: 0 }
        for (const { needs } of list)
            for (const key in needs) sum[key] = key === "hoe" ? 1 : sum[key] + needs[key]
        sum.stone = sum.planks + sum.dirt + sum.walls
        return sum
    }

    const items = (sum) => item.list(plank.times(sum.planks), dirt.times(sum.dirt), wall.times(sum.walls),
        seeds.times(sum.seeds), hoe.times(sum.hoe), stone.times(sum.stone))
    /** The inventory slots `sum` takes, in full stacks. */
    const stacks = (sum) => sum.hoe + [sum.planks, sum.dirt, sum.walls, sum.seeds, sum.stone]
        .reduce((slots, amount) => slots + Math.ceil(amount / STACK), 0)

    function print_requirements() {
        const all = needs_of(steps)
        logger.info(`§6Build Requirements §7(${rows} strips of 2 x ${depth}, ${width + 1} x ${depth + 2} blocks)§6:`)
        logger.info(`§ePlanks: §f${item.amount(all.planks)}`)
        logger.info(`§eDirt: §f${item.amount(all.dirt)}`)
        logger.info(`§eWall blocks: §f${item.amount(all.walls)}`)
        logger.info(`§e${seed[0].toUpperCase() + seed.slice(1).replace(/_/g, " ")}: §f${item.amount(all.seeds)}`)
        logger.info(`§eHoe: §f${all.hoe}`)
        logger.info(`§eStone (for /ctf): §f${item.amount(all.stone)}`)
        const slots = stacks(all)
        if (slots > 30) logger.info(`§7That's ${slots} stacks: ${chest ? "it restocks from the supply chest as it goes" : "more than it can carry at once"}.`)
    }

    /** What it will build: its bounding box, the strips, the back wall, and the chest. */
    function plan() {
        const boxes = [{ box: vec.box(block(cell(0, 0), -1), block(cell(width, depth + 1), 0)), color: 0xFFFF00 }]
        for (let i = 0; i < rows; i++)
            boxes.push({ box: vec.box(block(cell(3 * i + 1, 1), -1), block(cell(3 * i + 2, depth), -1)), color: 0x8B5A2B })
        const GRAY = 0xAAAAAA
        boxes.push({ box: vec.box(block(cell(0, -1), -1), block(cell(0, -1), BACK_HEIGHT - 1)), color: GRAY })
        boxes.push({ box: vec.box(block(cell(0, -1), BACK_HEIGHT - 1), block(cell(width, -1), BACK_HEIGHT - 1)), color: GRAY })
        if (chest) boxes.push({ box: vec.box(block(CHEST)), color: 0x00FF00 })
        return { boxes }
    }

    // ---- Restocking from the supply chest ----

    /** Beside the start, away from the walkway: behind it comes the back wall. */
    const CHEST = cell(-1, 0)

    /** Inventory slots that are free or hold what it builds with. */
    function room() {
        const inv = inventory.open()
        return inventory.slots("main", "hotbar").filter(slot => {
            const stack = inv.getSlot(slot)
            return stack.isEmpty() || [plank, dirt, wall, seeds, hoe, stone].some(wanted => wanted.matches(stack))
        }).length
    }

    /** What to carry from the current step on: as many steps' worth as fit in room() (at least that step). */
    function load() {
        const slots = room()
        let end = state.step + 1
        while (end < steps.length && stacks(needs_of(steps.slice(state.step, end + 1))) <= slots) end++
        return needs_of(steps.slice(state.step, end))
    }

    /**
     * Before a step (not in the middle of one) that needs more than it carries: walks to the start,
     * takes a load from the chest, and says what the chest didn't have either. The step then
     * starts from there. Without `chest`, nothing.
     */
    function* restock() {
        const step = steps[state.step]
        const p = where()
        if (!chest || !step || in_middle(step, p)) return
        const wanted = items(needs_of([step]))
        const leave = way_out(step, p)
        if (!leave || inventory.has(wanted)) return

        const there = yield* run_node(new SequenceNode(...leave, new look.Forward(walk(cell(0, 0)))))
        if (there === Status.FAILURE) throw new Error("Couldn't walk to the supply chest")

        // not sneaking: sneaking, the click would place the held block on the chest
        const opened = yield* run_node(new look.At(center(CHEST, 0.5), new menu.Using(menu.CHESTS,
            new inventory.Take(items(load()), { partial: true }))))
        const short = inventory.missing(wanted)
        if (opened === Status.FAILURE) logger.info(`§eCouldn't open the supply chest; going on without: ${short.join(", ")}`)
        else if (short.length > 0) logger.info(`§eThe supply chest is short of: ${short.join(", ")}; going on anyway`)
    }

    // ---- Deciding what to do from where the player is ----

    /** The nodes of the step chosen by choose, then marking it done. */
    let chosen = null

    /** A step's busy and leave, for a player on the layer (the back wall's are its own: it's outside it). */
    const in_middle = (step, p) => (step === back || on_layer(p)) && step.busy(p)
    const way_out = (step, p) => step === back || on_layer(p) ? step.leave(p) : null

    /** The step it's on, from the player's position. Fails (asking for help, through the job) when it can't get to it from there. */
    function choose() {
        const p = where()
        const step = steps[state.step]
        const leave = way_out(step, p)
        const nodes = in_middle(step, p) ? step.rest(p) : leave && [...leave, ...step.all()]
        if (!nodes) {
            help.failed("crop_layer", `at ${p.s} along the walkway, ${p.c} out, ${p.y.toFixed(1)} up: `
                + `can't go on with ${step.name} from there; stand on the walkway`)
            return Status.FAILURE
        }
        chosen = new SequenceNode(...nodes, new ActionNode(() => { state.step++ }))
        return Status.SUCCESS
    }

    // each round: a step done (or the start, or a resume), restock when short, choose what to do
    const build_all = new BehaviourNode({ goal: () => state.step >= steps.length, goal_first: true, repeat: true }, new SequenceNode(
        new ActionNode(restock),
        new ActionNode(choose),
        new DynamicNode(() => chosen),
    ))

    const below_layer = () => {
        const player = Player.getPlayer()
        if (!player) return null
        const y = player.getPos().y
        return y < state.start.y - 0.5 ? `fell off the layer, to y ${Math.floor(y)}` : null
    }

    // after a pause (asking for help, or you paused it) it chooses again from where the player is
    const work = new SequenceNode(
        new citadel.Fortify(),
        new FreshAfterPauseNode(new help.Guard("NoFall", below_layer, new ReactiveSequenceNode(
            new progress.Set(() => state.step, steps.length, "Step"),
            build_all,
        ))),
    )

    return new SequenceNode(
        new move.Here(),
        new ActionNode(() => { state.start = vec.player().floor().with({ y: vec.feet_y() }) }),
        new ActionNode(print_requirements),
        new ui.Confirm(plan, "§eThe crop layer goes in the yellow box, the farmland in the brown ones, the back wall in the gray ones."
            + `${chest ? " The supply chest goes in the green box." : ""}`
            + "\n§ePress the key to build, hold it to cancel."),
        tasks.job("Crop layer", work, { announce: false }),
    )
}
