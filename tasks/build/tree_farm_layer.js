/**
 * Builds one layer of a tree farm for tasks.tree_farm: dirt for each tree, joined by glass-pane
 * walkways, laid out the way that farm walks it (see trees/snake_grid.js). Start standing on the
 * layer's start (placed by you; on a layered farm, its lodestone): the same start as the farm's,
 * `col_offset` before the first tree. So the farm's own numbers build it:
 *
 *   tasks.build_tree_farm_layer(NORTH, EAST, { rows: 21, row_offset: 5, cols: 13, col_offset: 5 })
 *       for tasks.tree_farm(start, { rows: 21, row_offset: 5, row_dir: NORTH, cols: 13, col_offset: 5, col_dir: EAST })
 *
 * Rows follow each other `row_offset` apart in `row_dir`, the trees of a row `col_offset` apart in
 * `col_dir` (odd rows run back). Neighbouring rows are joined at both ends, as the farm skips
 * across there. With `big`, each tree gets 2x2 dirt: its spot and the cells towards `row_dir` and
 * `col_dir` (trunk: [row_dir, col_dir] in the farm).
 *
 * First it prints what it needs to chat, shows the outline (the dirt, and with `chest` the spot
 * for a supply chest: one block back from the start, against `col_dir`, at foot height) and
 * pauses: resume to build. At the end it walks back to the start.
 *
 * It builds in steps: for each tree, the walkway to it and its dirt (a leg); at the end of each row
 * from the second on, the walkway back to the row before (that row's other end); then home. It
 * keeps track of the step, and runs as a job: when something fails it asks for help, and after you
 * resume it decides from where the player stands what to do: the step it expected, or a later one
 * (what came before counts as done), carrying on from where on that step the player is. Bridging
 * places a block only where it stops at an edge, so going over a part already built places nothing.
 * Panes are thin, so it bridges with build.Bridge's `center`. It never sneaks on the start (on a
 * lodestone, that rides the elevator down): it steps just over its edge and places the first pane
 * standing.
 *
 * With `chest`, at the start of each row it checks it carries what the row takes; if not, it walks
 * back over the walkways to the chest, takes as many rows' worth as fit in its inventory, and
 * walks back. Short of panes, it takes glass from the chest instead (6 make 16 panes) and crafts
 * them at a crafting table beside the chest, if there is one: one block back from the start, and
 * one against `row_dir` (away from the layer). What it still doesn't have, it names in chat, and it
 * goes on anyway.
 *
 * Needs dirt or moss blocks (mixed is fine; "dirt" here means either), glass panes (or glass, with
 * the crafting table) and stone for /ctf.
 *
 * @param {number} row_dir the way rows follow each other
 * @param {number} col_dir the way the trees of the first row follow each other (and the first tree is from the start)
 * @param {{ rows?: number, cols?: number, row_offset?: number, col_offset?: number, big?: boolean, chest?: boolean }} [options]
 */
module.exports = function build_tree_farm_layer(row_dir, col_dir, {
    rows = 5, cols = 5, row_offset = 5, col_offset = 5, big = false, chest = true,
} = {}) {
    const dirt = item.any("dirt", "moss_block") // what the trees stand on: either will do
    const pane = item("glass_pane")
    const stone = item("stone").exact()
    const glass = item("glass").exact()
    const plain_pane = item("glass_pane").exact() // the one glass crafts into
    const PANES_PER_CRAFT = 16 // from 6 glass
    const GLASS_PER_CRAFT = 6
    const size = big ? 2 : 1 // of a tree's dirt, each way
    const DIRT_SLOT = 0
    const PANE_SLOT = 1
    const STACK = 64
    /**
     * How far past the middle of the start block it stands to place the first pane: its middle
     * off the block (sneaking with its middle on a lodestone rides the elevator down), its back
     * edge still on it (past 0.8 it falls). A tap of the key moves it about 0.22 from standing.
     */
    const OVER_EDGE = 0.52
    const MAX_TAPS = 10
    /** Ticks without moving that count as standing still, after a tap. */
    const STILL_TICKS = 2
    /** Where the first pane is clicked: on the start block's end, this far to the side of the middle (missing a pane already there, whose post is in the middle) and down from its top. */
    const FIRST_SIDE = 0.25
    const FIRST_DOWN = 0.3

    if (row_offset < size + 1 || col_offset < size + 1)
        throw new Error(`the offsets must be at least ${size + 1}${big ? " for big trees" : ""}: one walkway block between trees`)

    /** The start block (feet height), set before the confirmation; and the step it's on. */
    const state = { start: null, step: 0 }

    // ---- Layer space: cells { a, s }, `a` blocks along col_dir and `s` along row_dir from the start ----

    const same = (c, p) => c.a === p.a && c.s === p.s
    const plus = (c, d, k = 1) => ({ a: c.a + k * d.a, s: c.s + k * d.s })
    const ALONG = { a: 1, s: 0 }
    const ACROSS = { a: 0, s: 1 }

    /** The world direction of a unit step in layer space. */
    const world_dir = (d) => d.a === 1 ? col_dir : d.a === -1 ? direction.back(col_dir)
        : d.s === 1 ? row_dir : direction.back(row_dir)

    /** Panes and dirt sit on thin posts: every bridge aims at the end of what it stands on. */
    const bridge = (dir, blocks, what) => new build.Bridge(dir, blocks, what, { slot: what === dirt ? DIRT_SLOT : PANE_SLOT, center: true })

    /** The block of cell `c`, `y` up from the start (-1: the layer's blocks). */
    const block = (c, y = 0) => direction.cell(state.start, [col_dir, row_dir], c.a, c.s).add(vec(0, y, 0))
    /** The middle of that block's floor: where to stand on it. */
    const center = (c, y = 0) => block(c, y).add(vec(0.5, 0, 0.5))

    /** Where the player is: a cell, and y: feet height above the start (0 on the layer). */
    function where() {
        const rel = vec.player().floor().sub(state.start)
        return {
            a: rel.dot(direction.to_vec(col_dir)),
            s: rel.dot(direction.to_vec(row_dir)),
            y: vec.feet_y() - state.start.y,
        }
    }

    /** The row and column of tree `id`, numbered along the snake as tree_farm does (odd rows run back). */
    function tree_cell(id) {
        const row = Math.floor(id / cols)
        const k = id % cols
        return { row, col: row % 2 === 0 ? k : cols - 1 - k }
    }
    /** The spot of the tree in `row` and `col`: one col_offset past the start for the first. */
    const spot = ({ row, col }) => ({ a: (col + 1) * col_offset, s: row * row_offset })
    /** The cells of a tree's dirt: its spot, and with big the rest of its 2x2. */
    const square = (c) => big ? [c, plus(c, ALONG), plus(c, ACROSS), plus(plus(c, ALONG), ACROSS)] : [c]

    /**
     * Off the start without sneaking (see OVER_EDGE): walks backwards in taps, one tick of the key
     * each and then standing still, until its middle is past the edge in `dir`, and places the
     * first pane against the start block's end there. Whether it went down shows when bridging
     * from there: sneaking, it stops at the edge and places it again.
     */
    function off_start(dir) {
        const start = center({ a: 0, s: 0 })
        const ahead = direction.to_vec(dir)
        const back = { yaw: direction.back(dir), pitch: 78 }
        return [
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
            new build.Place(pane, PANE_SLOT, () => start.add(ahead.scale(0.5))
                .add(direction.to_vec(direction.right(dir)).scale(FIRST_SIDE))
                .add(vec(0, -FIRST_DOWN, 0))),
        ]
    }

    // ---- The steps. Each: the cells it can carry on from (fits), and the nodes doing the rest from there (rest). ----

    /**
     * The walkway from the tree before (or the start) to tree `id`, then its dirt: along the line
     * through both spots, panes up to the dirt, the dirt on that line, and with big the two beside
     * it. Ends on the tree's spot.
     */
    function leg(id) {
        const to = tree_cell(id)
        const from = id === 0 ? { a: 0, s: 0 } : spot(tree_cell(id - 1))
        const target = spot(to)
        const d = { a: Math.sign(target.a - from.a), s: Math.sign(target.s - from.s) }
        const dir = world_dir(d)
        const distance = Math.abs(target.a - from.a) + Math.abs(target.s - from.s)
        // going towards col_dir or row_dir, a 2x2 lies past the spot; going back, before it
        const n = d.a + d.s > 0 ? distance + size - 1 : distance
        /** The cells along the way, from the one it starts on (0) to the far side of the dirt (n). */
        const line = Array.from({ length: n + 1 }, (_, k) => plus(from, d, k))
        const dirt_from = n - size + 1 // the first dirt cell on the line
        const own = id === 0 ? [from] : square(from) // already there
        const dest = square(target)
        const side = d.a !== 0 ? ACROSS : ALONG // from the line to the other half of a 2x2

        return {
            name: `tree ${id + 1} (row ${to.row + 1}, column ${to.col + 1})`,
            tree: true,
            row: to.row,
            row_start: id % cols === 0,
            from,
            needs: {
                panes: line.filter((c, k) => k > 0 && k < dirt_from && !own.some(o => same(o, c))).length,
                dirt: size * size,
            },
            fits: (p) => p.y === 0 && (line.some(c => same(c, p)) || dest.some(c => same(c, p))),
            rest(p) {
                const first = [] // before sneaking
                const steps = []
                let i = line.findIndex(c => same(c, p))
                // on the start: off it before sneaking
                if (i === 0 && id === 0) first.push(...off_start(dir))
                // from that cell's middle (the player may be past it: off the start)
                if (i >= 0) steps.push(new ActionNode(() => move.set_origin(center(line[i]))))
                else {
                    // in the 2x2 beside the line: onto the line next to it (that one went down first)
                    i = [n - 1, n].find(k => same(plus(line[k], side), p))
                    steps.push(new move.To(center(line[i])))
                }
                steps.push(
                    bridge(dir, Math.max(0, dirt_from - 1 - i), pane),
                    bridge(dir, n - Math.max(i, dirt_from - 1), dirt),
                )
                if (big) {
                    // the other half: beside the far one, then back beside the near one; then onto the spot
                    steps.push(
                        bridge(world_dir(side), 1, dirt),
                        bridge(direction.back(dir), 1, dirt),
                        new move.To(center(target)),
                    )
                }
                return [...first, new input.Hold(SNEAK, new SequenceNode(...steps))]
            },
        }
    }

    /**
     * At the end of `row` (from the second on), the walkway back to the row before, at this end:
     * panes from its last tree against row_dir up to that row's dirt, then back onto the tree.
     */
    function back_walkway(row, id) {
        const from = spot(tree_cell(id))
        const m = row_offset - size // the panes
        const line = Array.from({ length: m + 1 }, (_, k) => ({ a: from.a, s: from.s - k }))
        return {
            name: `the walkway back from row ${row + 1}`,
            row,
            needs: { panes: m, dirt: 0 },
            fits: (p) => p.y === 0 && line.some(c => same(c, p)),
            rest(p) {
                const i = line.findIndex(c => same(c, p))
                return [
                    new input.Hold(SNEAK, new SequenceNode(
                        new move.Here(),
                        bridge(direction.back(row_dir), m - i, pane),
                    )),
                    new look.Forward(new move.To(center(from))),
                ]
            },
        }
    }

    /**
     * The way over the walkways from `c` (the start of row 0, or a spot at the end of a row) to the
     * start: back to row 0 along the walkways joining the rows at that end, then along row 0. The
     * nodes, and the cells walked through (to walk it back).
     */
    function to_start(c) {
        const corner = { a: c.a, s: 0 }
        return {
            there: [new look.Forward(new move.To(center(corner))), new look.Forward(new move.To(center({ a: 0, s: 0 })))],
            back: [new look.Forward(new move.To(center(corner))), new look.Forward(new move.To(center(c)))],
        }
    }

    const steps = []
    for (let id = 0; id < rows * cols; id++) {
        steps.push(leg(id))
        const { row } = tree_cell(id)
        if (id % cols === cols - 1 && row > 0 && cols > 1) steps.push(back_walkway(row, id))
    }
    const last_spot = spot(tree_cell(rows * cols - 1))
    steps.push({
        name: "the walk back to the start",
        row: -1,
        needs: { panes: 0, dirt: 0 },
        fits: (p) => p.y === 0 && same(last_spot, p),
        rest: () => to_start(last_spot).there,
    })

    // ---- What it needs ----

    const add = (x, y) => ({ panes: x.panes + y.panes, dirt: x.dirt + y.dirt })
    /** What `list` (steps) uses, summed. */
    const needs_of = (list) => list.reduce((sum, step) => add(sum, step.needs), { panes: 0, dirt: 0 })
    const row_needs = Array.from({ length: rows }, (_, r) => needs_of(steps.filter(step => step.row === r)))

    /** The items for `sum`: every placed block also costs a stone, for /ctf. */
    const items = (sum) => item.list(pane.times(sum.panes), dirt.times(sum.dirt), stone.times(sum.panes + sum.dirt))
    /** The inventory slots `sum` takes, in full stacks. */
    const stacks = (sum) => Math.ceil(sum.panes / STACK) + Math.ceil(sum.dirt / STACK) + Math.ceil((sum.panes + sum.dirt) / STACK)

    function print_requirements() {
        const all = needs_of(steps)
        const width = cols * col_offset + size
        const depth = (rows - 1) * row_offset + size
        logger.info(`§6Build Requirements §7(${rows} x ${cols} trees, ${width} x ${depth} blocks)§6:`)
        logger.info(`§eGlass panes: §f${item.amount(all.panes)}`
            + (chest ? ` §7(or glass in the chest: ${GLASS_PER_CRAFT} make ${PANES_PER_CRAFT} at the crafting table)` : ""))
        logger.info(`§eDirt or moss blocks: §f${item.amount(all.dirt)}`)
        logger.info(`§eStone (for /ctf): §f${item.amount(all.panes + all.dirt)}`)
        const slots = stacks(all)
        if (slots > 30) logger.info(`§7That's ${slots} stacks: ${chest ? "it restocks from the supply chest as it goes" : "more than it can carry at once"}.`)
    }

    /** What it will build: its bounding box, each tree's dirt, and the chest. */
    function plan() {
        const far = { a: cols * col_offset + size - 1, s: (rows - 1) * row_offset + size - 1 }
        const boxes = [{ box: vec.box(block({ a: 0, s: 0 }, -1), block(far, 0)), color: 0xFFFF00 }]
        for (let id = 0; id < rows * cols; id++) {
            const c = spot(tree_cell(id))
            const corner = plus(plus(c, ALONG, size - 1), ACROSS, size - 1)
            boxes.push({ box: vec.box(block(c, -1), block(corner, -1)), color: 0x8B5A2B })
        }
        if (chest) {
            boxes.push({ box: vec.box(block(CHEST)), color: 0x00FF00 })
            boxes.push({ box: vec.box(block(TABLE)), color: 0xFF8800 })
        }
        return { boxes }
    }

    // ---- Restocking from the supply chest ----

    /** Inventory slots that are free or hold what it builds with. */
    function room() {
        const inv = inventory.open()
        return inventory.slots("main", "hotbar").filter(slot => {
            const stack = inv.getSlot(slot)
            return stack.isEmpty() || [pane, dirt, stone, glass].some(wanted => wanted.matches(stack))
        }).length
    }

    /** What to carry from row `r` on: as many rows' worth as fit in room() (at least that row). */
    function load_from(r) {
        const slots = room()
        let sum = row_needs[r]
        for (let row = r + 1; row < rows; row++) {
            const more = add(sum, row_needs[row])
            if (stacks(more) > slots) break
            sum = more
        }
        return sum
    }

    /** The chest's middle, from the start. */
    const CHEST = { a: -1, s: 0 }
    const chest_point = () => center(CHEST, 0.5)
    /** The crafting table: beside the chest, away from the layer. */
    const TABLE = { a: -1, s: -1 }
    const table_point = () => center(TABLE, 0.5)

    /** The glass to carry for the panes `load` (items) is still short of, counting the glass carried. */
    function glass_for(load) {
        const short = inventory.missing(load).find(entry => entry.item === pane)?.amount ?? 0
        return inventory.count(glass) + Math.ceil(short / PANES_PER_CRAFT) * GLASS_PER_CRAFT
    }

    /**
     * When it's about to start a row, standing where that row's first leg starts, and doesn't
     * carry what the row takes: walks back to the start, takes a load from the chest, says what
     * the chest didn't have either, and walks back. Without `chest`, or anywhere else, nothing.
     */
    function* restock() {
        if (!chest) return
        const step = steps[state.step]
        const p = where()
        if (!step?.row_start || p.y !== 0 || !same(step.from, p)) return
        const row = items(row_needs[step.row])
        if (inventory.has(row)) return

        const way = to_start(step.from)
        if ((yield* run_node(new SequenceNode(...way.there))) === Status.FAILURE) throw new Error("Couldn't walk to the supply chest")

        // not sneaking: sneaking, the click would place the held block on the chest
        const load = items(load_from(step.row))
        // what it has of the load, then glass for the panes the chest didn't have (taking less
        // room than those panes would: the load fits)
        const opened = yield* run_node(new look.At(chest_point, new menu.Using(menu.CHESTS, new SequenceNode(
            new inventory.Take(load, { partial: true }),
            new DynamicNode(() => new inventory.Take(glass.times(glass_for(load)), { partial: true })),
        ))))

        // the glass into panes: all of it (what was taken, and any carried already)
        let crafted = null
        if (inventory.missing(load).some(entry => entry.item === pane) && inventory.count(glass) >= GLASS_PER_CRAFT) {
            crafted = yield* run_node(new look.At(table_point, new menu.Using("Crafting Table",
                new inventory.Craft(plain_pane, { stack: true, all: true }))))
            if (crafted === Status.FAILURE) logger.info("§eCouldn't craft glass into panes at the crafting table beside the chest")
        }

        const short = inventory.missing(row)
        if (opened === Status.FAILURE) logger.info(`§eCouldn't open the supply chest; going on without: ${short.join(", ")}`)
        else if (short.length > 0) logger.info(`§eThe supply chest is short of: ${short.join(", ")}${crafted === null ? "" : " (glass included)"}; going on anyway`)

        if ((yield* run_node(new SequenceNode(...way.back))) === Status.FAILURE) throw new Error("Couldn't walk back from the supply chest")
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
        for (let i = state.step; i < steps.length; i++) {
            if (!steps[i].fits(p)) continue
            if (i !== state.step) logger.debug(`tree farm layer: skipping ahead to ${steps[i].name}`)
            state.step = i
            chosen = new SequenceNode(...steps[i].rest(p), new ActionNode(() => { state.step = i + 1 }))
            return Status.SUCCESS
        }
        const at = `${p.a} along, ${p.s} across, ${p.y} up`
        const done = steps.slice(0, state.step).reverse().find(step => step.fits(p))
        help.failed("tree_farm_layer", done
            ? `at ${at}, ${done.name}, which is done; expected ${steps[state.step].name}`
            : `at ${at}, nowhere to go on with ${steps[state.step].name} from`)
        return Status.FAILURE
    }

    // each round: a step done (or the start, or a resume), restock at a row's start, choose the next
    const build_all = new BehaviourNode({ goal: () => state.step >= steps.length, goal_first: true, repeat: true }, new SequenceNode(
        new ActionNode(restock),
        new ActionNode(choose),
        new DynamicNode(() => chosen),
    ))

    const trees_done = () => steps.slice(0, state.step).filter(step => step.tree).length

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
            new progress.Set(trees_done, rows * cols, "Tree base"),
            build_all,
        ))),
    )

    return new SequenceNode(
        new move.Here(),
        new ActionNode(() => { state.start = vec.player().floor().with({ y: vec.feet_y() }) }),
        new ActionNode(print_requirements),
        new ui.Confirm(plan, "§eThe tree farm layer goes in the yellow box, the dirt or moss in the brown ones."
            + `${chest ? " The supply chest goes in the green box, a crafting table (for glass into panes) may go in the orange one." : ""}`
            + "\n§ePress the key to build, hold it to cancel."),
        tasks.job("Tree farm layer", work, { announce: false }),
    )
}
