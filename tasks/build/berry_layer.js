/**
 * Builds one layer of a sweet berry farm: two floors of moss with berry bushes on them, fences between
 * them to walk on, and planks along the front. From the fences both floors can be picked. Start standing on the layer's start (placed by you: its lodestone).
 *
 *   tasks.build_berry_layer(EAST, NORTH, { lanes: 3, depth: 4 })
 *
 *   p                  ppppppppp       b b     f fence, l the start, p planks, b berry bush
 *   mfmmfmmfm          m mm mm m       m m     m moss, or dirt, rooted or coarse dirt, podzol or grass blocks
 *   mfmmfmmfm          m mm mm m       b b
 *   mfmmfmmfm          m mm mm m       mfm     the lanes ("mfm") follow each other `row_dir` from the
 *   mfmmfmmfm          m mm mm m               start (here right), and run `depth` blocks `col_dir`
 *   lpppppppp                         a lane   (here up)
 *   f                  fffffffff
 *   the start's height 2 higher
 *
 * The planks at the far end and the fences behind the start are columns 3 high, with a row on top: those
 * planks carry the upper moss, the fences keep you from falling off.
 *
 * First it shows what it needs on the HUD panel, and the outline (and, with `chest`, the spot for a
 * supply chest: one block back from the start, against `row_dir`, at foot height) and pauses:
 * resume to build. At the end it walks back to the start.
 *
 * The order: the front planks, the lanes' fences (before the moss: beside it, it can slip off a fence onto
 * it), the lower moss, the back fences (from their end it drops onto the front planks), then up the planks
 * column, the far planks and the upper moss, column by column back towards the start: from the last one it
 * drops onto the start. Then it plants from the lanes' fences: each lane four times over, a side of a floor at a
 * time, so that the camera stays where it is.
 *
 * It keeps track of the step, and runs as a job: when something fails it asks for help, and after
 * you resume it carries on with that step from where the player stands. Bridging places a block only where
 * it stops at an edge, so going over a part already built places nothing. There's no way up once the
 * planks column is there: for the upper moss, resume standing on the far planks, on top.
 *
 * It never sneaks with its middle on the start (on a lodestone, that rides the elevator down).
 *
 * With `chest`, before a step it doesn't carry enough for it walks to the start and takes as many
 * steps' worth as fit in its inventory (everything on top counts as one step: it can't get back up).
 * What the chest doesn't have either, it names in chat, and it goes on anyway.
 *
 * Needs moss (or dirt, mixed is fine), fences (any wood; nether brick ones don't join to wooden ones), planks,
 * sweet berries, and stone for /ctf.
 *
 * @param {number} row_dir the way the lanes follow each other from the start
 * @param {number} col_dir the way the lanes run (at right angles to `row_dir`)
 * @param {{ lanes: number, depth: number, chest?: boolean }} options
 */
module.exports = function build_berry_layer(row_dir, col_dir, { lanes, depth, chest = true }) {
    const moss = item.any("moss_block", "dirt", "rooted_dirt", "coarse_dirt", "podzol", "grass_block").plain()
    const fence = item.fence
    const plank = item("_planks").plain()
    const berries = item("sweet_berries").exact().plain()
    const stone = item("stone").exact().plain()
    const MOSS_SLOT = 1
    const FENCE_SLOT = 2
    const PLANK_SLOT = 3
    const BERRY_SLOT = 4
    const STACK = 64

    const width = 3 * lanes
    /** The upper floor (and the rows of planks and fences) is this much above the lower one. */
    const UP = 2
    /** Standing higher than this above a floor is standing on a fence (0.5 up). */
    const ON_FENCE = 0.25
    /** How far beside the middle of a block it hangs (sneaking) to work beside it; past 0.8 it'd fall. */
    const HANG = 0.72
    /** Where a block's side is clicked for the first fence: this far from the middle (missing a fence already there), and down from its top. */
    const FIRST_SIDE = 0.28
    const FIRST_DOWN = 0.35
    const FIRST_TRIES = 3
    const DROP_TICKS = 60
    /** Where a bush is planted, sideways from the middle of the fence it stands on: the near side of the moss. Looking at the lower one it has to see under the upper one. */
    const LOWER_AIM = 0.7
    const UPPER_AIM = 0.8
    const PLANT_TRIES = 3
    /** How long the berry may take to be gone after a click. */
    const PLANT_TICKS = 10
    /** Ticks without moving that count as standing still. */
    const STILL_TICKS = 2

    /** The start block (feet height), set before the confirmation; the step it's on; the bushes it's done with; and how many of those took no berry. */
    const state = { start: null, step: 0, planted: new Set(), unplanted: 0 }

    // ---- Layer space: cells { s, c }, `s` blocks along row_dir and `c` along col_dir from the start ----

    const cell = (s, c) => ({ s, c })
    const START = cell(0, 0)
    const same = (p, q) => p.s === q.s && p.c === q.c
    /** The middle of a cell's floor, `y` up from the start: where to stand. The cell may have fractions. */
    const center = ({ s, c }, y = 0) => direction.cell(state.start, [row_dir, col_dir], s, c).add(vec(0.5, y, 0.5))
    /** The block of a cell, `y` up from the start (-1: the lower floor's blocks). */
    const block = (p, y = 0) => center(p, y).floor()
    const walk = (p) => new look.Forward(new move.To(center(p)))
    const sneak_to = (p) => new input.Hold(SNEAK, new move.To(center(p), { eps: 0.05 }))

    /** Where the player is: a cell, and y above the start (0 on moss, 0.5 on the fences beside it, UP on the upper floor). */
    function where() {
        const pos = vec.player()
        const rel = pos.floor().sub(state.start)
        return {
            s: rel.dot(direction.to_vec(row_dir)),
            c: rel.dot(direction.to_vec(col_dir)),
            y: pos.y - state.start.y,
        }
    }

    const on_lower = (p) => p.y > -0.2 && p.y < 0.7
    const on_upper = (p) => p.y > UP - 0.2 && p.y < UP + 0.2

    /** The cells from `from` to `to`, straight. */
    function line(from, to) {
        const ds = Math.sign(to.s - from.s)
        const dc = Math.sign(to.c - from.c)
        const n = Math.abs(to.s - from.s) + Math.abs(to.c - from.c)
        return Array.from({ length: n + 1 }, (_, k) => cell(from.s + k * ds, from.c + k * dc))
    }
    const index_in = (path, p) => path.findIndex(q => same(q, p))

    /** The direction from a cell to the one after it. */
    const dir_of = (from, to) => to.s > from.s ? row_dir : to.s < from.s ? direction.back(row_dir)
        : to.c > from.c ? col_dir : direction.back(col_dir)

    /** Bridges `path` (each cell beside the one before) from cell `k` on, each straight part in one go. */
    function bridge(path, k, what, slot, options) {
        const nodes = []
        for (let from = Math.max(0, k), to; from < path.length - 1; from = to) {
            const first = path[from]
            const dir = dir_of(first, path[from + 1])
            to = from + 1
            while (to + 1 < path.length && dir_of(path[to], path[to + 1]) === dir) to++
            nodes.push(
                new ActionNode(() => move.set_origin(center(first))),
                new build.Bridge(dir, to - from, what, { slot, ...options }),
            )
        }
        return nodes
    }
    const fences = (path, k) => bridge(path, k, fence, FENCE_SLOT, { post: "fence" })
    const planks = (path, k) => bridge(path, k, plank, PLANK_SLOT, { thin: true })
    const floor = (path, k) => bridge(path, k, moss, MOSS_SLOT, { thin: true })

    /** The way over the lower floor to `to`: over the front planks. Null when the player isn't on it. */
    function route(p, to) {
        if (!on_lower(p) || p.s < 0 || p.s >= width || p.c < -1 || p.c > depth) return null
        // (also when it hangs over the front's edge, on either side: straight back onto it)
        return p.s === to.s ? [walk(to)] : [walk(cell(p.s, 0)), walk(cell(to.s, 0)), walk(to)]
    }

    /** Steers onto `to` (on the lower floor) while dropping from the upper one, then stands there. */
    const drop_to = (to) => [
        new move.Steer(() => center(to), new ActionNode(function* drop() {
            const deadline = runner.ticks() + DROP_TICKS
            while (!on_lower(where())) {
                if (runner.ticks() > deadline) throw new Error("Didn't land on the lower floor")
                yield
            }
        })),
        new move.To(() => center(to)),
    ]

    /**
     * Places the first fence against the side of front block `base` in `dir`, and gets onto it. The way
     * of the crop layer's back wall: it hangs (sneaking) over the edge of `beside`, the block to the
     * right of it along the front. There it sees that side, and is out of the fence's way (it's half a block
     * higher than the front). Then it sneaks along the edge onto the fence; without one there it
     * stays hanging on that edge. Never with its middle on `base`, which may be the start.
     * Gives false when it can't get there at all.
     */
    function* onto_first_fence(base, dir) {
        const beside = cell(base.s + 1, 0)
        const out = dir === col_dir ? 1 : -1
        const aim = center(base).add(direction.to_vec(dir).scale(0.5))
            .add(direction.to_vec(row_dir).scale(FIRST_SIDE)).add(vec(0, -FIRST_DOWN, 0))
        for (let i = 0; i < FIRST_TRIES; i++) {
            if ((yield* run_node(walk(beside))) === Status.FAILURE) throw new Error("Couldn't walk to beside the first fence")
            if ((yield* run_node(sneak_to(cell(beside.s, out * HANG)))) === Status.FAILURE) return false
            const placed = yield* run_node(new input.Hold(SNEAK, new SequenceNode(
                new inventory.MoveTo(fence, FENCE_SLOT, { select: true }),
                new look.At(aim, new wait.Ticks(look.AIM_TICKS + 1)),
                new build.Use(aim),
            )))
            if (placed === Status.FAILURE) throw new Error("Couldn't place the first fence")
            if ((yield* run_node(sneak_to(cell(base.s, out * HANG)))) === Status.FAILURE) return false
            const on = yield* run_node(sneak_to(cell(base.s, out)))
            if (on === Status.SUCCESS && where().y > ON_FENCE) return true
        }
        throw new Error("Couldn't get onto the first fence")
    }

    // ---- The steps. Each: what it uses (needs), the nodes doing the rest when the player is in the  ----
    // ---- middle of it (rest), else null; and the way to it and all of it from there (all), or null  ----
    // ---- when it can't get there. `top`: it's on the upper floor, without a way back to the chest.   ----

    /** A strip from the start (path[0]): off it without sneaking, then `build_from(path, k)`. */
    function from_start(name, path, needs, what, slot, build_from) {
        return {
            name,
            needs,
            // from one back: the player may hang over the edge, its middle above a block that isn't there yet
            rest: (p) => on_lower(p) && index_in(path, p) > 0 ? build_from(path, index_in(path, p) - 1) : null,
            all: (p) => {
                const way = same(p, START) && on_lower(p) ? [] : route(p, START)
                return way && [...way, new build.OffStart(center(START), dir_of(path[0], path[1]), what, slot), ...build_from(path, 0)]
            },
        }
    }

    const front = () => from_start("the front planks", line(START, cell(width - 1, 0)), { planks: width - 1 }, plank, PLANK_SLOT, planks)
    /** The moss beside the start, up to where the planks column goes. */
    const first_moss = () => from_start("the moss beside the start", line(START, cell(0, depth)), { moss: depth }, moss, MOSS_SLOT, floor)

    const walk_back = (to, y = 0) => () => [new look.Forward(new move.To(() => center(to, y)))]

    /** The s of each lane's fences. */
    const lane_fences = Array.from({ length: lanes }, (_, l) => 3 * l + 1)

    /** The fences of a lane, from the front planks, and back. */
    function lane(s, l) {
        const path = line(cell(s, 1), cell(s, depth))
        const front = cell(s, 0)
        return {
            name: `the fences of lane ${l + 1}`,
            needs: { fences: depth },
            rest: (p) => on_lower(p) && p.y > ON_FENCE && index_in(path, p) >= 0 ? [...fences(path, index_in(path, p) - 1), walk(front)] : null,
            all: (p) => {
                const way = route(p, cell(s + 1, 0))
                return way && [...way, new ActionNode(function* lane_fences() {
                    if (!(yield* onto_first_fence(front, col_dir))) throw new Error("Couldn't step over the edge of the front planks")
                }), ...fences(path, 0), walk(front)]
            },
        }
    }

    /** A strip of the lower moss from the front planks (path[0]), and back to them. */
    function lower(name, path) {
        const back = walk_back(cell(path[path.length - 1].s, 0))
        return {
            name,
            needs: { moss: path.length - 1 },
            rest: (p) => on_lower(p) && index_in(path, p) > 0 ? [...floor(path, index_in(path, p) - 1), ...back()] : null,
            all: (p) => {
                const way = route(p, path[0])
                return way && [...way, ...floor(path, 0), ...back()]
            },
        }
    }

    /** The two columns of moss between lane `l` and the next: out over the first, back over the second. */
    const lower_pair = (l) => lower(`the lower moss between lanes ${l + 1} and ${l + 2}`,
        [...line(cell(3 * l + 2, 0), cell(3 * l + 2, depth)), ...line(cell(3 * l + 3, depth), cell(3 * l + 3, 1))])

    /** The fences behind the start: a column, and the row on top of it; then down onto the end of the front planks. */
    function back_fences() {
        const path = line(cell(0, -1), cell(width - 1, -1))
        const end = cell(width - 1, 0)
        const row = (k) => [...fences(path, k), ...drop_to(end)]
        const column = (height) => [
            new build.Pillar(height, fence, { slot: FENCE_SLOT, post: true }),
            ...row(0),
        ]
        return {
            name: "the back fences",
            needs: { fences: UP + path.length },
            rest: (p) => {
                if (p.y > 0.7 && p.c >= 0 && p.c <= 1 && p.s === end.s) return drop_to(end)
                if (p.c !== -1 || p.y < ON_FENCE || index_in(path, p) < 0) return null
                if (p.y > UP + ON_FENCE) return row(p.s - 1)
                return p.s === 0 ? column(UP - Math.floor(p.y)) : null
            },
            all: (p) => {
                const beside = cell(1, 0)
                const way = route(p, beside)
                return way && [...way, new ActionNode(function* back_fences() {
                    if (yield* onto_first_fence(START, direction.back(col_dir))) return yield* run_node(new SequenceNode(...column(UP)))
                    logger.info("§eCouldn't step onto the fence behind the start: taking the back fences as built already")
                    return yield* run_node(walk(beside))
                })]
            },
        }
    }

    /** The planks: up a column behind the first moss, then the row on top of it. */
    function planks_row() {
        const foot = [cell(0, depth), cell(0, depth + 1)]
        const path = line(cell(0, depth + 1), cell(width - 1, depth + 1))
        const up = (height) => [new build.Pillar(height, plank, { slot: PLANK_SLOT }), ...planks(path, 0)]
        return {
            name: "the far planks",
            needs: { planks: UP + path.length },
            rest: (p) => {
                if (on_upper(p) && index_in(path, p) >= 0) return planks(path, index_in(path, p) - 1)
                if (!same(p, path[0]) || p.y < -0.2) return null
                // at the bottom it may hang over the edge, the first one not there yet
                return p.y < 0.7 ? [...planks(foot, 0), ...up(UP)] : p.y < UP - 0.2 ? up(UP - Math.floor(p.y + 0.01)) : null
            },
            all: (p) => {
                const way = route(p, foot[0])
                return way && [...way, ...planks(foot, 0), ...up(UP)]
            },
        }
    }

    /** A strip of the upper floor from the planks (path[0]), then what `after` gives. */
    function upper(name, path, after) {
        return {
            name,
            top: true,
            needs: { moss: path.length - 1 },
            rest: (p) => on_upper(p) && index_in(path, p) > 0 ? [...floor(path, index_in(path, p) - 1), ...after()] : null,
            all: (p) => on_upper(p) && p.s >= 0 && p.s < width && p.c >= 1 && p.c <= depth + 1
                ? [walk(cell(p.s, depth + 1)), walk(path[0]), ...floor(path, 0), ...after()] : null,
        }
    }

    /** The columns of the upper moss, from the end of the planks back to the start. */
    function upper_floor() {
        const far = depth + 1
        const last = width - 1
        const first = upper("the upper moss beside the start", line(cell(0, far), cell(0, 1)), () => drop_to(START))
        return [
            upper(`the upper moss of lane ${lanes}`, line(cell(last, far), cell(last, 1)), walk_back(cell(last, far), UP)),
            ...Array.from({ length: lanes - 1 }, (_, i) => {
                const l = lanes - 2 - i
                const [out, back] = [3 * l + 3, 3 * l + 2]
                return upper(`the upper moss between lanes ${l + 1} and ${l + 2}`,
                    [...line(cell(out, far), cell(out, 1)), ...line(cell(back, 1), cell(back, depth))], walk_back(cell(back, far), UP))
            }),
            // dropped off its end already: only onto the start
            { ...first, rest: (p) => same(p, START) && p.y < UP + 0.2 ? drop_to(START) : first.rest(p) },
        ]
    }

    // ---- Planting ----

    /** Waits until the player stands still. */
    function* stand_still() {
        let last = vec.player()
        yield* wait.until(() => {
            const pos = vec.player()
            const still = pos.distance(last) < 0.002
            last = pos
            return still
        }, STILL_TICKS * 10)
        yield* wait.ticks(STILL_TICKS)
    }

    /**
     * Plants a bush `side` (1 or -1 along row_dir) of the fence cell it stands on, on the floor `y` up. It
     * doesn't walk meanwhile, and looks exactly sideways from where it stands: at the next cell the
     * camera is right already.
     */
    function* plant(p, side, y) {
        const key = `${p.s + side},${p.c},${y}`
        if (state.planted.has(key)) return
        if ((yield* run_node(new move.To(center(p)))) === Status.FAILURE) return Status.FAILURE
        yield* stand_still()
        const aim = sideways(side, y)
        const had = inventory.count(berries)
        const took = () => inventory.count(berries) < had
        for (let i = 0; i < PLANT_TRIES && !took(); i++) {
            const used = yield* run_node(new SequenceNode(
                new inventory.MoveTo(berries, BERRY_SLOT, { select: true }),
                new look.At(aim, new wait.Ticks(look.AIM_TICKS)),
                new build.Use(aim),
            ))
            if (used === Status.FAILURE) return Status.FAILURE
            yield* wait.until(took, PLANT_TICKS)
        }
        state.planted.add(key)
        if (!took()) state.unplanted++
    }

    /** Where it looks to plant on the floor `y` up, straight to `side` of the player. */
    const sideways = (side, y) => vec.player().add(direction.to_vec(row_dir).scale(side * (y === 0 ? LOWER_AIM : UPPER_AIM)))
        .with({ y: state.start.y + y - 0.01 })

    /** Both floors on both sides of a lane, from its fences, a side of a floor at a time: out, back, out and back. */
    function planting(s, l) {
        const stands = line(cell(s, 1), cell(s, depth))
        const passes = [[-1, 0], [-1, UP], [1, UP], [1, 0]]
        return {
            name: `planting lane ${l + 1}`,
            needs: { berries: 4 * depth },
            rest: () => null,
            all: (p) => {
                const way = route(p, cell(s, 0))
                return way && [...way, walk(stands[0]), ...passes.map(([side, y], i) =>
                    // also while it walks from one to the next
                    new look.At(() => sideways(side, y), new ActionNode(function* plant_side() {
                        for (const stand of i % 2 === 0 ? stands : [...stands].reverse())
                            if ((yield* plant(stand, side, y)) === Status.FAILURE) return Status.FAILURE
                    }))), walk(cell(s, 0))]
            },
        }
    }

    const steps = [
        front(),
        ...lane_fences.map(lane), // before the moss beside them: nothing to slip off onto
        first_moss(),
        ...Array.from({ length: lanes - 1 }, (_, l) => lower_pair(l)),
        lower(`the lower moss of lane ${lanes}`, line(cell(width - 1, 0), cell(width - 1, depth))),
        back_fences(), // after the moss: it catches a drop that goes too far
        planks_row(),
        ...upper_floor(),
        ...lane_fences.map(planting),
        {
            name: "the walk back to the start",
            needs: {},
            rest: () => null,
            all: (p) => {
                const way = route(p, START)
                return way && [...way, new ActionNode(() => {
                    if (state.unplanted > 0) logger.info(`§e${state.unplanted} spots took no berry: planted already, or missed`)
                })]
            },
        },
    ]

    // ---- What it needs ----

    /** What it uses: the item, its name on the panel, and whether it's reinforced (a stone each, for /ctf). */
    const MATERIALS = {
        moss: { item: moss, name: "Moss (or dirt, rooted, coarse, podzol, grass)", placed: true },
        fences: { item: fence, name: "Fences", placed: true },
        planks: { item: plank, name: "Planks", placed: true },
        berries: { item: berries, name: "Sweet berries", placed: false },
        stone: { item: stone, name: "Stone (for /ctf)", placed: false },
    }

    /** What `list` (steps) uses, summed. */
    function needs_of(list) {
        const sum = Object.fromEntries(Object.keys(MATERIALS).map(key => [key, 0]))
        for (const { needs } of list) for (const key in needs) {
            sum[key] += needs[key]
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
        const lines = [`§6Build Requirements §7(${lanes} lanes, ${width} x ${depth} blocks)§6:`]
        for (const key in all) lines.push(`§e${MATERIALS[key].name}: §f${all[key]} (${item.stacks(all[key])})`)
        return lines
    }

    /** What it will build: the moss of both floors, the fences, the planks, and the chest. */
    function plan() {
        const box = (from, y, to = from, to_y = y) => vec.box(block(from, y), block(to, to_y))
        const [GREEN, BROWN, ORANGE] = [0x55FF55, 0x8B5A2B, 0xFF8800]
        const boxes = []
        for (const s of lane_fences) {
            for (const side of [s - 1, s + 1]) for (const y of [-1, UP - 1])
                boxes.push({ box: box(cell(side, 1), y, cell(side, depth)), color: GREEN })
            boxes.push({ box: box(cell(s, 1), -1, cell(s, depth)), color: BROWN })
        }
        boxes.push({ box: box(cell(1, 0), -1, cell(width - 1, 0)), color: ORANGE })
        for (const [c, color] of [[-1, BROWN], [depth + 1, ORANGE]]) {
            boxes.push({ box: box(cell(0, c), -1, cell(0, c), UP - 1), color })
            boxes.push({ box: box(cell(0, c), UP - 1, cell(width - 1, c)), color })
        }
        if (chest) boxes.push({ box: box(CHEST, 0), color: 0xFFFF00 })
        return { boxes }
    }

    // ---- Restocking from the supply chest ----

    /** Beside the start, away from the lanes. */
    const CHEST = cell(-1, 0)

    /** Inventory slots that are free or hold what it builds with. */
    function room() {
        const inv = inventory.open()
        return inventory.slots("main", "hotbar").filter(slot => {
            const stack = inv.getSlot(slot)
            return stack.isEmpty() || Object.values(MATERIALS).some(material => material.item.matches(stack))
        }).length
    }

    /** The step after step `i` that it can restock before: not one on top. */
    function next_stop(i) {
        do i++
        while (steps[i]?.top)
        return i
    }

    /** What to carry from the current step on: as many steps' worth as fit in room() (at least up to the next stop). */
    function load() {
        const slots = room()
        let end = next_stop(state.step)
        while (end < steps.length && stacks(needs_of(steps.slice(state.step, next_stop(end)))) <= slots) end = next_stop(end)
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
        if (!chest || !step || step.top || step.rest(p)) return
        const wanted = items(needs_of(steps.slice(state.step, next_stop(state.step))))
        if (inventory.has(wanted)) return
        const way = same(p, START) && on_lower(p) ? [] : route(p, START)
        if (!way) return // choose asks for help

        if ((yield* run_node(new SequenceNode(...way, new move.To(center(START))))) === Status.FAILURE) throw new Error("Couldn't walk to the supply chest")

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

    /** The step it's on, from the player's position. Fails (asking for help, through the job) when it can't get to it from there. */
    function choose() {
        const p = where()
        const step = steps[state.step]
        const nodes = step.rest(p) ?? step.all(p)
        if (!nodes) {
            const spot = step.top ? "the far planks, on top" : "the start"
            help.failed(null, `at ${p.s} along the front, ${p.c} out, ${p.y.toFixed(1)} up: `
                + `can't go on with ${step.name} from there; stand on ${spot}`)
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
        new ui.Confirm(plan, () => [...requirements(), "§eThe moss goes in the green boxes, the fences in the brown ones, the planks in the orange ones."
            + `${chest ? " The supply chest goes in the yellow box." : ""}`
            + "\n§ePress the key to build, hold it to cancel."].join("\n")),
        tasks.job("Berry layer", work, { announce: false }),
    )
}
