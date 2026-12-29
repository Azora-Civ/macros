/**
 * Builds one layer of a crop farm: a full floor of farmland, tilled and planted, with skylights spread
 * through it, a raised back wall, and a border of planks on the other sides. Start standing on the layer's start (placed by you: its lodestone).
 *
 *   tasks.build_crop_layer(WEST, NORTH, { width: 13, depth: 13, seed: "wheat_seeds" })
 *
 *   sffffffffffff      f farmland, s skylight, l the start; all at the same height
 *   ffffffffsffff
 *   ...                the floor runs `width` blocks `row_dir` from the start (here left)
 *   ffffffffffsff      and `depth` blocks `col_dir` (here up), the start's row included
 *   fffffsfffffffl
 *                w     and behind the start a column of walls 3 high (from the floor's height up), with
 *                      a row of walls on top of it, to the far side of the border: the back wall
 *
 * The border is a row of planks (any wood) one above the floor, just outside it, along the three sides
 * without the back wall. It's open at the start. Only beside the start is there a plank under it, at the
 * floor's height: from that one it goes up, and then around.
 *
 * A skylight is a closed trapdoor in the top half of its block, with a carpet on it. They're a
 * knight's move and a bit apart (every 13th block of a row, each row 8 further), so that every block is
 * at most 2 steps from one. Only along the edges, where that one would be outside, some are 3 or 4.
 *
 * First it shows what it needs on the HUD panel, and the outline (and, with `chest`, the spot for a
 * supply chest: one block back from the start, against `row_dir`, at foot height) and pauses:
 * resume to build. At the end it walks back to the start.
 *
 * First it builds the floor, row by row, back and forth: dirt and trapdoors, and on each trapdoor it
 * jumps to lay the carpet under itself. The back wall comes after the first row: from its far end it
 * drops onto the floor, right where the second row begins, and that would trample farmland. The border
 * comes after the floor, before the planting, as it drops off its end too. Then it walks
 * the rows back to the start, with the hoe in its main hand and the seeds in its off hand: use
 * tills a block, and then plants it.
 *
 * It keeps track of the step, and runs as a job: when something fails it asks for help, and after
 * you resume it carries on with that step from where the player stands: in the row it was on, or else
 * from that row's beginning. Bridging places a block only where it stops at an edge, and a carpet only
 * where it stands too low for one, so run again from the start it repairs a layer (all but the
 * back wall and the border: with their beginning there it can't get up, and skips them).
 *
 * It never sneaks on the start (on a lodestone, that rides the elevator down).
 *
 * With `chest`, before a step it doesn't carry enough for it walks to the start and takes as many
 * steps' worth as fit in its inventory. What the chest doesn't have either, it names in chat, and
 * it goes on anyway.
 *
 * Needs dirt (rooted or coarse dirt and grass blocks do too, mixed is fine), trapdoors, carpets, planks and walls or fences (of any kind), the seeds, a hoe, and stone for /ctf.
 *
 * @param {number} row_dir the way the rows run from the start
 * @param {number} col_dir the way the rows follow each other (at right angles to `row_dir`)
 * @param {{ width: number, depth: number, seed: string, wall_kind?: "wall" | "fence", chest?: boolean }} options
 */
module.exports = function build_crop_layer(row_dir, col_dir, { width, depth, seed, wall_kind = "wall", chest = true }) {
    /** Listed, as "_fence" would also match fence gates. */
    const FENCES = ["oak", "spruce", "birch", "jungle", "acacia", "dark_oak", "pale_oak", "mangrove", "cherry", "bamboo",
        "crimson", "warped", "nether_brick"].map(kind => `${kind}_fence`)
    const dirt = item.tillable // "dirt" here means any of these
    const trapdoor = item("_trapdoor").plain()
    const carpet = item("_carpet").plain()
    const wall = (wall_kind === "fence" ? item.any(...FENCES) : item("_wall")).plain()
    const plank = item("_planks").plain()
    const seeds = item(seed).exact().plain()
    const hoe = item.tools.hoe
    const stone = item("stone").exact().plain()
    const HOE_SLOT = 0
    const DIRT_SLOT = 1
    const TRAPDOOR_SLOT = 2
    const WALL_SLOT = 3
    const CARPET_SLOT = 4
    const PLANK_SLOT = 5
    const STACK = 64

    /** Standing higher than this above the start is standing on a wall (0.5 up). */
    const ON_WALL = 0.25
    /** Standing on a skylight higher than this is standing on its carpet (1/16 up). */
    const ON_CARPET = 0.03
    /** Where the first wall is clicked on the start's back side: this far from the middle (missing a wall already there), and down from its top. */
    const FIRST_SIDE = 0.28
    const FIRST_DOWN = 0.35
    const FIRST_TRIES = 3
    /** How far past the front row's edge it hangs (sneaking) to work behind it; past 0.3 it'd fall. */
    const HANG = 0.22
    /** The height of the back wall's column, in blocks above the layer's: standing on it is ON_WALL more. */
    const BACK_HEIGHT = 2
    const DROP_TICKS = 60

    /** The start block (feet height), set before the confirmation; the step it's on; the cells ("s,c") it's done planting; and how many of those took no seed. */
    const state = { start: null, step: 0, planted: new Set(), unplanted: 0 }

    // ---- Layer space: cells { s, c }, `s` blocks along row_dir and `c` along col_dir from the start ----

    const cell = (s, c) => ({ s, c })
    const same = (p, q) => p.s === q.s && p.c === q.c
    /** The block of a cell, `y` up from the start (-1: the layer's blocks). */
    const block = ({ s, c }, y = 0) => direction.cell(state.start, [row_dir, col_dir], s, c).add(vec(0, y, 0))
    /** The middle of that block's floor: where to stand on it. */
    const center = (p, y = 0) => block(p, y).add(vec(0.5, 0, 0.5))
    const walk = (p) => new move.To(center(p))
    /** The cells of row `c`, away from the start. */
    const row_cells = (c) => Array.from({ length: width }, (_, i) => cell(i + 1, c))

    /** Whether a cell of the floor is a skylight. Never the one beside the start: it's placed first, from the start. */
    const skylight = ({ s, c }) => (s + 5 * (c + 1)) % 13 === 0 // 5 back each row is 8 further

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

    const on_layer = (p) => p.y > -0.2 && p.y < 0.7 && p.c >= 0 && p.c < depth && p.s <= width && (p.s > 0 || same(p, cell(0, 0)))

    /** The way over the floor to `to`. Straight, but the start is outside it: that's left and entered over the block beside it. */
    const over = (p, to) => [
        ...(p.s === 0 || to.s === 0 ? [walk(cell(1, 0))] : []),
        walk(to),
    ]

    // ---- Paths: lists of cells, each beside the one before ----

    /** The cells from `from` to `to`, straight. */
    function line(from, to) {
        const ds = Math.sign(to.s - from.s)
        const dc = Math.sign(to.c - from.c)
        const n = Math.abs(to.s - from.s) + Math.abs(to.c - from.c)
        return Array.from({ length: n + 1 }, (_, k) => cell(from.s + k * ds, from.c + k * dc))
    }

    /** The direction from a cell to the one after it. */
    const dir_of = (from, to) => to.s > from.s ? row_dir : to.s < from.s ? direction.back(row_dir)
        : to.c > from.c ? col_dir : direction.back(col_dir)

    /**
     * Bridges the path from cell `k` of it on, each straight part in one go. `options` are build.Bridge's,
     * with functions of the cell instead of its number: `block`, `slot` and `on`.
     */
    function bridge_from(path, k, { block, slot, on = null, ...options }) {
        const nodes = []
        for (let from = Math.max(0, k), to; from < path.length - 1; from = to) {
            const first = from
            const dir = dir_of(path[from], path[from + 1])
            to = from + 1
            while (to + 1 < path.length && dir_of(path[to], path[to + 1]) === dir) to++
            nodes.push(
                new ActionNode(() => move.set_origin(center(path[first]))),
                new build.Bridge(dir, to - from, (i) => block(path[first + i]), {
                    slot: (i) => slot(path[first + i]),
                    on: on && ((i) => on(path[first + i])),
                    ...options,
                }),
            )
        }
        return nodes
    }

    // ---- The steps. Each: what it uses (needs), whether the player is in the middle of it (busy), ----
    // ---- the nodes doing the rest from there (rest), and else the way to it (leave) and all of it  ----
    // ---- from there (all).                                                                        ----

    /** The cells of row `c` in the order they're built: back and forth, each row begins beside the end of the one before. */
    const build_order = (c) => c % 2 === 0 ? row_cells(c) : row_cells(c).reverse()

    /** The carpet on a skylight it stands on, unless it's there. */
    const lay_carpet = (p) => skylight(p) && where().y < ON_CARPET ? new build.Cover(carpet, CARPET_SLOT) : null

    /** The floor of row `c`: dirt, and trapdoors with their carpet. */
    function floor(c) {
        const cells = build_order(c)
        const path = [c === 0 ? cell(0, 0) : cell(cells[0].s, c - 1), ...cells]
        const bridge = (k) => bridge_from(path, k, {
            block: (p) => skylight(p) ? trapdoor : dirt,
            slot: (p) => skylight(p) ? TRAPDOOR_SLOT : DIRT_SLOT,
            on: lay_carpet,
            thin: true,
        })
        const skylights = cells.filter(skylight).length
        return {
            name: `row ${c + 1}`,
            needs: { dirt: width - skylights, trapdoors: skylights, carpets: skylights },
            busy: (p) => p.c === c && p.s > 0,
            // from one back: the player may hang over the edge, its middle above a block that isn't there yet
            rest: (p) => bridge(path.findIndex(q => same(q, p)) - 1),
            leave: (p) => c === 0 ? [] : p.c < c ? over(p, path[0]) : null,
            all: () => c === 0 ? [new build.OffStart(center(path[0]), row_dir, dirt, DIRT_SLOT), ...bridge(0)] : bridge(0),
        }
    }

    /** Tilling and planting row `c`: the way back of building it. */
    function planting(c) {
        const cells = build_order(c).reverse()
        const dir = c % 2 === 0 ? direction.back(row_dir) : row_dir
        const key = (i) => `${cells[i].s},${cells[i].c}`
        return {
            name: `planting row ${c + 1}`,
            needs: { hoe: 1, seeds: cells.filter(p => !skylight(p)).length },
            busy: () => false,
            rest: () => [],
            leave: (p) => p.s === 0 ? [walk(cell(1, 0))] : [],
            all: () => [new build.Plant(cells.map(p => center(p)), dir, {
                hoe, seeds, slot: HOE_SLOT,
                skip: (i) => skylight(cells[i]) || state.planted.has(key(i)),
                done: (i, took) => {
                    state.planted.add(key(i))
                    if (!took) state.unplanted++
                },
            })],
        }
    }

    /** Says how many blocks took no seed: built and planted before, or missed. */
    function print_unplanted() {
        if (state.unplanted > 0) logger.info(`§e${state.unplanted} blocks took no seed: planted already, or missed`)
    }

    /** Hanging over the back edge of a front cell. */
    const over_edge = (s) => center(cell(s, 0)).add(direction.to_vec(col_dir).scale(-0.5 - HANG))
    const sneak_to = (pos, eps) => new input.Hold(SNEAK, new move.To(pos, { eps }))

    /**
     * The first wall of the back wall, behind the start, then onto it. It hangs over the back edge
     * of the dirt beside the start: from there it sees the start's back side, and is out of the
     * wall's way. Then it sneaks along that edge onto the wall; its middle stays off the start (a
     * lodestone would take it down), and with no wall there it stays hanging on the edge.
     * Gives false when it can't get over or along the edge: the row on top, or the
     * column's next wall, is already there.
     */
    function* onto_back_wall() {
        const aim = center(cell(0, 0)).add(direction.to_vec(col_dir).scale(-0.5))
            .add(direction.to_vec(row_dir).scale(FIRST_SIDE)).add(vec(0, -FIRST_DOWN, 0))
        for (let i = 0; i < FIRST_TRIES; i++) {
            if ((yield* run_node(walk(cell(1, 0)))) === Status.FAILURE) throw new Error("Couldn't walk to the block beside the start")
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

    /** Whether the player is dropping onto the end of the front row (off the back wall or the border). */
    const dropping = (p) => p.c === 0 && p.s === width && p.y > 0.1
    /** Off what it stands on beside the end of the front row, down onto it: at most 2.5, no damage. Steers until it stands there. */
    const land = () => [
        new move.To(center(cell(width, 0))),
        new move.Steer(center(cell(width, 0)), new ActionNode(function* drop() {
            const deadline = runner.ticks() + DROP_TICKS
            while (where().y > 0.1) {
                if (runner.ticks() > deadline) throw new Error("Didn't land on the front row")
                yield
            }
        })),
    ]

    /** The back wall: the column behind the start, then the row on top of it; then down onto the end of the front row (not farmland yet: it'd trample it). */
    function back_wall() {
        const end = cell(width + 1, -1) // behind the border's end
        const path = line(cell(0, -1), end)
        const top = BACK_HEIGHT + ON_WALL
        const row = (at) => [
            // from one back: it may hang over the edge
            ...bridge_from(path, at - 1, { block: () => wall, slot: () => WALL_SLOT, post: wall_kind }),
            new move.To(center(cell(width, -1)), { eps: 0.08 }), // back beside the front row's end
            ...land(),
        ]
        const column = (height) => [
            new move.To(center(cell(0, -1)), { eps: 0.08 }),
            new build.Pillar(height, wall, { slot: WALL_SLOT }),
            ...row(0),
        ]
        return {
            name: "the back wall",
            outside: true,
            needs: { walls: BACK_HEIGHT + path.length },
            // on the row, on the column, or dropping off the row's end
            busy: (p) => p.c === -1 && p.y > ON_WALL && (p.y > top ? p.s >= 0 && p.s <= end.s : p.s === 0) || dropping(p),
            rest: (p) => dropping(p) ? land() : p.y > top ? row(p.s) : column(BACK_HEIGHT - Math.floor(p.y)),
            // hanging over the back edge, or half on the first wall: along the edge past the start, then onto the floor
            leave: (p) => p.c === -1 && p.y > -0.2 && p.y < 0.7 && (p.s === 0 || p.s === 1)
                ? [sneak_to(over_edge(1), 0.05), walk(cell(1, 0))] : on_layer(p) ? [] : null,
            all: () => [new ActionNode(function* back_wall() {
                if (yield* onto_back_wall()) return yield* run_node(new SequenceNode(...column(BACK_HEIGHT)))
                logger.info("§eCouldn't step onto the wall behind the start: taking the back wall as built already")
                return yield* run_node(walk(cell(1, 0)))
            })],
        }
    }

    // ---- The border ----

    /** The border's cells, in the order they're built: from beside the start around to beside the end of the front row. */
    const ring = [
        ...line(cell(0, 1), cell(0, depth)),
        ...line(cell(0, depth), cell(width + 1, depth)).slice(1),
        ...line(cell(width + 1, depth), cell(width + 1, 0)).slice(1),
    ]
    /** The floor's block beside the border's first one. */
    const RING_FROM = cell(1, 1)

    /** The border: a plank at the floor's height, one on top of it, and from there around the floor; then down onto the end of the front row (before the planting: it'd trample it). */
    function border() {
        const planks = (path, k) => bridge_from(path, k, { block: () => plank, slot: () => PLANK_SLOT, thin: true })
        const around = (k) => [...planks(ring, k), ...land()]
        // the first plank may be there already: then it just walks onto it
        const up = () => [
            ...planks([RING_FROM, ring[0]], 0),
            new build.Pillar(1, plank, { slot: PLANK_SLOT }),
            ...around(0),
        ]
        const index = (p) => ring.findIndex(q => same(q, p))
        const on_top = (p) => p.y > 0.7 && index(p) >= 0
        const on_first = (p) => p.y > -0.2 && p.y <= 0.7 && same(p, ring[0])
        /** Hanging over the floor's edge where the first plank goes: a plank at foot height there keeps it from getting there. */
        const over_side = () => center(RING_FROM).add(direction.to_vec(row_dir).scale(-0.5 - HANG))
        return {
            name: "the border",
            outside: true,
            needs: { planks: ring.length + 1 },
            busy: (p) => on_top(p) || on_first(p) || dropping(p),
            // around from one back: it may hang over the edge
            rest: (p) => dropping(p) ? land() : on_top(p) ? around(index(p) - 1) : up(),
            leave: (p) => !on_layer(p) ? null : p.s === 0 ? [walk(cell(1, 0))] : [],
            all: () => [new ActionNode(function* border() {
                if ((yield* run_node(walk(RING_FROM))) === Status.FAILURE) throw new Error("Couldn't walk to where the border begins")
                if ((yield* run_node(sneak_to(over_side(), 0.05))) === Status.SUCCESS) return yield* run_node(new SequenceNode(...up()))
                logger.info("§eCouldn't step over the floor's edge beside the start: taking the border as built already")
                return yield* run_node(walk(RING_FROM))
            })],
        }
    }

    const back = back_wall()
    const rows = Array.from({ length: depth }, (_, c) => c)
    const [first_row, ...other_rows] = rows.map(floor)
    const steps = [
        first_row,
        back, // ends where the second row begins
        ...other_rows,
        border(), // before the planting: it ends dropping onto the front row
        ...rows.map(planting).reverse(), // from where the last row ends, back to the start
        {
            name: "the walk back to the start",
            needs: {},
            busy: () => false,
            rest: () => [],
            leave: () => [],
            all: () => [new look.Forward(new SequenceNode(walk(cell(1, 0)), walk(cell(0, 0)))), new ActionNode(print_unplanted)],
        },
    ]

    // ---- What it needs ----

    /** What it uses: the item, its name on the panel, and whether it's placed (a stone each, for /ctf). */
    const MATERIALS = {
        dirt: { item: dirt, name: "Dirt (or rooted, coarse, grass)", placed: true },
        trapdoors: { item: trapdoor, name: "Trapdoors", placed: true },
        carpets: { item: carpet, name: "Carpets", placed: true },
        walls: { item: wall, name: wall_kind === "fence" ? "Fences" : "Wall blocks", placed: true },
        planks: { item: plank, name: "Planks", placed: true },
        seeds: { item: seeds, name: seed[0].toUpperCase() + seed.slice(1).replace(/_/g, " "), placed: false },
        hoe: { item: hoe, name: "Hoe", placed: false },
        stone: { item: stone, name: "Stone (for /ctf)", placed: false },
    }

    /** What `list` (steps) uses, summed (the hoe is kept: one does). */
    function needs_of(list) {
        const sum = Object.fromEntries(Object.keys(MATERIALS).map(key => [key, 0]))
        for (const { needs } of list) for (const key in needs) {
            sum[key] = key === "hoe" ? 1 : sum[key] + needs[key]
            if (MATERIALS[key].placed) sum.stone += needs[key]
        }
        return sum
    }

    const items = (sum) => item.list(...Object.keys(sum).map(key => MATERIALS[key].item.times(sum[key])))
    /** The inventory slots `sum` takes, in full stacks. */
    const stacks = (sum) => Object.values(sum).reduce((slots, amount) => slots + Math.ceil(amount / STACK), 0)

    /** What the whole build needs, as lines for the HUD panel. */
    function requirements() {
        const all = needs_of(steps)
        const lines = [`§6Build Requirements §7(${width} x ${depth} blocks)§6:`]
        for (const key in all) lines.push(`§e${MATERIALS[key].name}: §f${key === "hoe" ? all[key] : item.stacks(all[key])}`)
        return lines
    }

    /** What it will build: the floor, the skylights, the back wall, the border, and the chest. */
    function plan() {
        const boxes = [{ box: vec.box(block(cell(1, 0), -1), block(cell(width, depth - 1), 0)), color: 0xFFFF00 }]
        for (const p of rows.flatMap(row_cells).filter(skylight)) boxes.push({ box: vec.box(block(p, -1)), color: 0x55AAFF })
        const GRAY = 0xAAAAAA
        boxes.push({ box: vec.box(block(cell(0, -1), -1), block(cell(0, -1), BACK_HEIGHT - 1)), color: GRAY })
        boxes.push({ box: vec.box(block(cell(0, -1), BACK_HEIGHT - 1), block(cell(width + 1, -1), BACK_HEIGHT - 1)), color: GRAY })
        const ORANGE = 0xFF8800
        boxes.push({ box: vec.box(block(ring[0], -1)), color: ORANGE })
        boxes.push({ box: vec.box(block(ring[0]), block(cell(0, depth))), color: ORANGE })
        boxes.push({ box: vec.box(block(cell(0, depth)), block(cell(width + 1, depth))), color: ORANGE })
        boxes.push({ box: vec.box(block(cell(width + 1, depth)), block(cell(width + 1, 0))), color: ORANGE })
        if (chest) boxes.push({ box: vec.box(block(CHEST)), color: 0x00FF00 })
        return { boxes }
    }

    // ---- Restocking from the supply chest ----

    /** Beside the start, away from the floor: behind it comes the back wall. */
    const CHEST = cell(-1, 0)

    /** Inventory slots that are free or hold what it builds with. */
    function room() {
        const inv = inventory.open()
        return inventory.slots("main", "hotbar").filter(slot => {
            const stack = inv.getSlot(slot)
            return stack.isEmpty() || Object.values(MATERIALS).some(material => material.item.matches(stack))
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
        if (!way_out(step, p) || inventory.has(wanted)) return

        const there = yield* run_node(new look.Forward(new SequenceNode(...(same(p, cell(0, 0)) ? [] : over(p, cell(0, 0))))))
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

    /** A step's busy and leave, for a player on the layer (an `outside` step, the back wall or the border, checks that itself). */
    const in_middle = (step, p) => (step.outside || on_layer(p)) && step.busy(p)
    const way_out = (step, p) => step.outside || on_layer(p) ? step.leave(p) : null

    /** The step it's on, from the player's position. Fails (asking for help, through the job) when it can't get to it from there. */
    function choose() {
        const p = where()
        const step = steps[state.step]
        const leave = way_out(step, p)
        const nodes = in_middle(step, p) ? step.rest(p) : leave && [...leave, ...step.all()]
        if (!nodes) {
            help.failed(null, `at ${p.s} along the front, ${p.c} out, ${p.y.toFixed(1)} up: `
                + `can't go on with ${step.name} from there; stand on the start`)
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
        new ui.Confirm(plan, () => [...requirements(), "§eThe crop layer goes in the yellow box, the trapdoors in the blue ones, the back wall in the gray ones, the planks border in the orange ones."
            + `${chest ? " The supply chest goes in the green box." : ""}`
            + "\n§ePress the key to build, hold it to cancel."].join("\n")),
        tasks.job("Crop layer", work, { announce: false }),
    )
}
