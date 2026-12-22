const snake_grid = require("./snake_grid")
const woods = require("./woods")

/** Axe uses more than a tree is expected to take, before starting it. */
const SPARE_AXE_USES = 3

/**
 * How long after its harvest a row is walked again (setting tree revisit_rows). In vanilla a leaf
 * decays after 68 s on average, so by 3 minutes about 93% are gone; items despawn after 5.
 */
const REVISIT_MS = 180_000
/** How old another row must be to walk back over that one (by then about 73% are gone). */
const REVISIT_BACK_MS = 90_000

/**
 * Harvests one layer of a tree farm: trees in a grid, walked as a snake (see snake_grid.js), each
 * chopped and replanted with tasks.tree_basic.
 *
 *   tasks.tree_farm(start, {
 *       wood: "oak", logs: 4,
 *       rows: 21, row_offset: 5, row_dir: NORTH,   // rows follow each other north, 5 apart
 *       cols: 13, col_offset: 5, col_dir: EAST,    // the trees of a row east, 5 apart
 *   })
 *
 * It tracks up to which tree it has farmed. Each tree:
 *   - presumed done (before that tree): tested by walking into it while hitting with an empty
 *     hand; getting stuck on its first log means it isn't mined after all
 *   - otherwise mined: walking into it with the axe, mining the bottom logs on the way (enough to
 *     aim by direction rather than block position), then tasks.tree_basic for the rest
 * At the start or end of a row it skips straight across to the next row when that saves
 * snaking through one. At the end of a row, or when the inventory is full, it drops the logs,
 * leaves, sticks and apples (uncompacted, unnamed).
 *
 * With the setting tree revisit_rows it walks harvested rows again, for the saplings that fell on
 * the walkways as the leaves decayed: at the end of a row, when the oldest one is due
 * (REVISIT_MS), it walks that one and comes back over another; after the last tree it walks the
 * ones left, oldest first, however fresh.
 *
 * When mining fails (most likely out of axes, saplings or blocks: farm.needs() says what the
 * rest of the harvest takes) it comes down to the ground at that tree and fails there. After a
 * pause it plans again from wherever the player is: standing in a tree that isn't done, it does
 * that tree again (not the one before: walking back from up a tree could get stuck on the way
 * and take a done tree for one still standing).
 *
 * Out of something a tree takes (saplings, axes, hoes) it doesn't fail at that tree but walks back to the start first (walk_home) and
 * fails there. The next run walks out again over the done trees, and replants the one it stopped at.
 *
 * @param {any} start where the layer starts, below the first tree of row 0
 * @param {{ wood: string, axe?: any, logs?: number, rows: number, row_offset: number, row_dir: number, cols: number, col_offset: number, col_dir: number, chop?: (() => BaseNode) | null, plant?: (() => BaseNode) | null, trunk?: [number, number] | null }} options
 *   wood: the kind of tree, e.g. "oak" (see woods.js: acacia and dark_oak chop their own way);
 *   axe: what to chop with (default item.tools.axe); logs: how many logs a tree has above the
 *   head, standing in it (where the straight chop stops; also what a harvest needs); rows, cols: how many, `*_offset` blocks apart, rows following each other
 *   in row_dir, the trees of a row in col_dir; chop, plant: functions building the nodes that
 *   chop and replant one tree, instead of the wood's own (see tasks.tree_basic); trunk: for
 *   dark_oak, the two directions from a tree's spot to the rest of its 2x2
 */
module.exports = function tree_farm(start, { wood, axe = item.tools.axe, logs = 3, chop = null, plant = null, trunk = null, ...layout }) {
    start = vec.from(start).center()
    const grid = snake_grid(start, layout)
    const kind = woods(wood, { axe, trunk })
    chop ??= kind.chop
    plant ??= kind.plant

    // a tree is only started with an axe that lasts the whole tree: the axe description keeps
    // a reserve (e.g. 10 left), and an axe just above it would drop below halfway up the trunk,
    // leaving it stuck in the tree. A few uses spare, as a tree may be taller than `logs`.
    const axe_uses = () => kind.per_tree.axe_uses ?? resolve(logs) + 1
    const tree_axe = item.of(axe).durability(item.of(axe).min_durability + axe_uses() + SPARE_AXE_USES)

    const state = {
        completed_tree: -1,
        /** Harvested rows to walk again, oldest first; at: when it was done, by the real clock (leaves decay during a pause too). @type {{ row: number, at: number }[]} */
        revisits: [],
        /** What it ran out of when it failed (see out_of): back to the start before asking for help. @type {string | null} */
        out_of: null,
    }

    // where the bot may be: the walkways and tree spots, high enough for a chop that climbs, and
    // the area a chop works in (kind.area: e.g. the rest of a 2x2), at the corner trees
    const full_bounds = vec.box.union(
        vec.box(start, grid.far.add(vec(0, tasks.tree_basic.HEIGHT, 0))),
        ...(kind.area ? [kind.area(grid.first), kind.area(grid.far)] : []),
    )

    /** Whether the player is on the line (same x or same z block) through `pos`: on the walkway to it. */
    function lined_up(pos) {
        const a = vec.player().floor().sub(pos.floor())
        return a.x === 0 || a.z === 0
    }

    /**
     * lined_up for a BehaviourNode's proceed: when not (it stops), remembered as the reason, for
     * asking for help (help.failed: not said in chat, as a skip that fails has a way back).
     */
    function on_way(pos) {
        if (lined_up(pos)) return true
        help.failed("tree_farm", `Off the walkway to the tree at ${pos.floor()}, at ${vec.player().floor()}`)
        return false
    }

    /**
     * Of the cells of the tree at `spot`, the one the bot comes to first: lined up with it (on
     * its walkway), the nearest. `spot` itself when none is.
     */
    function entry_cell(spot) {
        const player = vec.player()
        const lined = kind.cells(spot).filter(lined_up)
        if (lined.length === 0) return spot
        return lined.reduce((best, cell) => cell.distance(player) < best.distance(player) ? cell : best)
    }

    // walk into a tree while hitting with an empty hand: passing means it was mined,
    // getting stuck (move.To fails) means the first log is still there
    function test_tree(target_id) {
        const local_state = {}
        return new BehaviourNode({
                condition: () => {
                    local_state.target_id = resolve(target_id)
                    local_state.target = grid.pos(local_state.target_id)
                    return true
                },
                proceed: () => on_way(local_state.target),
                goal: () => local_state.target.same_block(vec.player()),
                goal_always: true,
                retry: () => {
                    // not mined after all: everything from here on needs mining
                    if (local_state.target_id >= 0)
                        state.completed_tree = Math.min(state.completed_tree, local_state.target_id - 1)
                    return false
                },
            }, new NestNode(
                new look.Forward(),
                new inventory.Holding(null, 0),
                new input.Hold(ATTACK),
                new move.To(() => local_state.target),
            )
        )
    }

    // walk into a tree while mining between the first and second log, then mine the rest
    // (tasks.tree_basic, dropping at the end of a row or when the inventory is full), mark it done
    function mine_tree(target_id) {
        const local_state = {}
        const tree_node = tasks.tree_basic(axe, kind.sapling, {
            log: kind.log,
            logs,
            chop: chop?.() ?? null,
            plant: plant?.() ?? null,
            center: grid.bounds.center(),
            drop_dir: kind.drop_dir,
            area: kind.area,
            drop: () => local_state.target_id % grid.cols === grid.cols - 1 || inventory.full() ? kind.drops : null,
        })
        return new BehaviourNode({
                condition: () => {
                    local_state.target_id = resolve(target_id)
                    local_state.target = grid.pos(local_state.target_id)
                    local_state.reached = false
                    return true
                },
                proceed: () => local_state.reached || on_way(local_state.target),
                goal: () => state.completed_tree >= local_state.target_id,
            }, new SequenceNode(
                // into the tree's first cell on the way (a 2x2 has several: the one it comes to).
                // The bottom is mined even when the top isn't (tree do_mine off): it would block
                // the way and the planting
                new DynamicNode(() => {
                    local_state.entry = entry_cell(local_state.target)
                    kind.enter(local_state.target, local_state.entry)
                    return new NestNode(
                        new look.At(() => local_state.entry.add(vec(0, 1, 0))),
                        new inventory.Holding(entry_axe(), 0),
                        new input.Hold(ATTACK),
                        new move.To(() => local_state.entry),
                    )
                }),
                new ActionNode(() => { local_state.reached = true }),
                tree_node,
                // back onto the tree's spot (a 2x2 entered by another corner: through the sapling),
                // on the walkways for the next tree: on the way going back up a row, and where
                // the row walkways start
                new move.To(() => local_state.target),
                new ActionNode(() => {
                    state.completed_tree = local_state.target_id
                    if (is_row_end(local_state.target_id)) queue_revisit(grid.cell(local_state.target_id).row)
                }),
            )
        )
    }

    /** Whether tree `id` is the last of its row on the snake. */
    function is_row_end(id) {
        return id % grid.cols === grid.cols - 1
    }

    /** Row `row` was just harvested: walk it again later, when the settings say so. */
    function queue_revisit(row) {
        if (!config.get("tree.revisit_rows") || !config.get("tree.do_mine")) return
        drop_revisits([row])
        state.revisits.push({ row, at: Time.time() })
    }

    /** These rows needn't be walked again (any more). */
    function drop_revisits(rows) {
        state.revisits = state.revisits.filter(({ row }) => !rows.includes(row))
    }

    /** The rows to walk again, oldest first: only ones done to their last tree; none with the setting off. */
    function pending_revisits() {
        if (!config.get("tree.revisit_rows")) return []
        return state.revisits.filter(({ row }) => (row + 1) * grid.cols - 1 <= state.completed_tree)
    }

    /**
     * The rows to walk now from the end of a row: the oldest when it's due, then the one to come
     * back over (walking one row ends on the wrong side): the next oldest, or the same one when
     * that's too fresh. Null when none is due.
     */
    function due_revisit() {
        const [oldest, next] = pending_revisits()
        const age = (entry) => Time.time() - entry.at
        if (!oldest || age(oldest) < REVISIT_MS) return null
        return [oldest.row, next && age(next) >= REVISIT_BACK_MS ? next.row : oldest.row]
    }

    /**
     * The trees to walk by, one at a time, from tree `from` over the whole of each of `rows`: to
     * the nearest end of the row it's in, along the ends (where the rows are joined) to the next
     * row, and over that to its other end. With `home` (a tree at the end of a row), then along
     * the ends to there.
     */
    function revisit_route(from, rows, home = null) {
        const ids = [from]
        let { row, col } = grid.cell(from)
        const walk_to = (to_row, to_col) => {
            while (row !== to_row || col !== to_col) {
                if (col !== to_col) col += Math.sign(to_col - col)
                else row += Math.sign(to_row - row)
                ids.push(grid.id_of({ row, col }))
            }
        }
        const far_col = grid.cols - 1
        for (const next of rows) {
            const end = col < far_col - col ? 0 : far_col
            walk_to(row, end)
            walk_to(next, end)
            walk_to(next, far_col - end)
        }
        if (home !== null) {
            const { row: home_row, col: home_col } = grid.cell(home)
            walk_to(home_row, col)
            walk_to(home_row, home_col)
        }
        return ids
    }

    /** Walks to tree `id` (-1: the start) hitting with an empty hand; its status: FAILURE when stuck. */
    const hop = (id) => run_node(new NestNode(
        new look.Forward(),
        new inventory.Holding(null, 0),
        new input.Hold(ATTACK),
        new move.To(grid.pos(id)),
    ))

    /**
     * Walks `rows` again, from where the player is (see revisit_route), hitting with an empty hand
     * like test_tree (level, so over the saplings). When it can't get past a tree (grown back), it
     * gives up on these rows and goes back the way it came; that doesn't count as the tree not
     * being mined, or everything after it would be harvested again. Halted halfway (a pause), the
     * rows stay queued. Throws when it can't get back either.
     */
    function* walk_revisit(rows, home = null) {
        const ids = revisit_route(Math.max(grid.id_at(vec.player()), 0), rows, home)
        for (let i = 0; i < ids.length; i++) {
            progress.set(i, ids.length, "Revisit") // (also tells help.Watchdog it isn't stuck)
            if ((yield* hop(ids[i])) !== Status.FAILURE) continue

            logger.debug(`Can't get to tree ${ids[i]} to revisit rows ${rows.join(", ")}: going back`)
            for (const id of ids.slice(0, i).reverse()) {
                if ((yield* hop(id)) === Status.FAILURE) throw new Error(`Stuck revisiting rows, on the way back to tree ${id}`)
            }
            break
        }
        drop_revisits(rows)
    }

    /** What to walk into a tree with: an axe for the whole tree, or any when only the bottom is mined. */
    const entry_axe = () => config.get("tree.do_mine") ? tree_axe : axe

    /** What `trees` trees take, by the settings: saplings, axe uses (about logs + 1) and hoe uses. */
    // (no saplings when not planting; when not mining the top, an axe use or two per tree for the
    // bottom, and no hoe)
    function needs_for(trees) {
        const mine = config.get("tree.do_mine")
        const planting = config.get("tree.do_plant")
        const { saplings, hoe_uses } = kind.per_tree
        return item.list(
            ...(planting ? [kind.sapling.times(trees * saplings)] : []),
            item.of(axe).uses(trees * (mine ? axe_uses() : 2)),
            ...(mine && hoe_uses > 0 ? [item.tools.hoe.uses(trees * hoe_uses)] : []),
        )
    }

    /** What there's too little of to do one more tree, e.g. "Oak Sapling, Hoe"; null when there's enough. */
    function out_of() {
        // one axe has to last the whole tree: several worn ones can add up to enough uses
        if (inventory.count(entry_axe()) === 0) return String(entry_axe())
        const short = inventory.missing(needs_for(1))
        return short.length > 0 ? short.map(entry => entry.item).join(", ") : null
    }

    /**
     * The trees to walk by from where the player is to the start (-1), over harvested rows only:
     * back along its row to the end it came in by (none of it when it's at an end already), along
     * the ends to row 0, and over that to the start.
     */
    function home_route() {
        const id = grid.id_at(vec.player())
        const in_tree = kind.cells(grid.pos(id)).some(cell => vec.player().same_block(cell))
        const ids = []
        let at = in_tree ? id : id - 1 // between two trees id is the one ahead
        while (at >= 0) {
            ids.push(at)
            const { row, col } = grid.cell(at)
            const at_end = col === 0 || col === grid.cols - 1
            at = row > 0 && at_end ? grid.id_of({ row: row - 1, col }) : at - 1
        }
        return [...ids, -1]
    }

    /**
     * Walks into tree `id`, which is in the way, with the axe: only its bottom logs are mined. It
     * counts as not done from then on (and with it the ones after): the next run does the rest.
     */
    function* cut_through(id) {
        state.completed_tree = Math.min(state.completed_tree, id - 1)
        const spot = grid.pos(id)
        const cells = kind.cells(spot)
        // all the cells of a 2x2, each next to the one before, from the one it stands before
        const ring = cells.length === 4 ? [cells[0], cells[1], cells[3], cells[2]] : cells
        const entry = entry_cell(spot)
        const first = Math.max(ring.findIndex(cell => cell.same_block(entry)), 0)
        for (let i = 0; i < ring.length; i++) {
            const cell = ring[(first + i) % ring.length]
            if ((yield* run_node(new mining.MoveMine(cell, { tool: axe }))) === Status.FAILURE) return Status.FAILURE
        }
        return yield* hop(id)
    }

    /**
     * Walks back to the start without needing saplings or a fresh axe (traverse(false) would
     * harvest a tree that grew back on the way, and fail at it). Throws when it can't get past a
     * tree: cutting through takes an axe above its reserve (item.tools.axe: 10 durability).
     */
    function* walk_home() {
        const ids = home_route()
        for (let i = 0; i < ids.length; i++) {
            progress.set(i, ids.length, "Back to start") // (also tells help.Watchdog it isn't stuck)
            if ((yield* hop(ids[i])) !== Status.FAILURE) continue
            if (ids[i] < 0 || (yield* cut_through(ids[i])) === Status.FAILURE) {
                throw new Error(`Out of ${state.out_of}, and stuck on the way back to the start at ${vec.player().floor()}`)
            }
        }
    }

    /**
     * The tree to skip to from tree `id` (going `step`: 1 forward, -1 back), or null.
     * Only at the start or end of a row (col 0 or the last col, where the walkways between rows
     * are), straight across to the neighbouring row, when that saves snaking through a row, and
     * only to a tree that's done.
     */
    function skip_target(id, step) {
        if (id < 0) return null
        const { row, col } = grid.cell(id)
        if (col !== 0 && col !== grid.cols - 1) return null
        if (row + step < 0 || row + step >= grid.rows) return null

        const skip_id = grid.id_of({ row: row + step, col })
        if (Math.abs(skip_id - id) <= 1) return null // that's the next tree anyway
        if (skip_id > state.completed_tree) return null // not done yet: snake there instead
        return skip_id
    }

    // walk the snake one tree at a time: forward until every tree is done, or back to start.
    // Trees presumed done are tested, the others mined. At the start or end of a row it skips
    // straight to the next row when it can.
    function traverse(forward) {
        const local_state = {}
        return new BehaviourNode({
                condition: () => {
                    local_state.forward = resolve(forward)
                    return true
                },
                goal: () => local_state.forward
                    ? state.completed_tree === grid.last_id
                    : vec.player().same_block(start),
                goal_always: true,
                // each run of the child is one step: keep stepping while steps succeed; a failed
                // step (mining failed: most likely out of axes or saplings) ends the traverse
                repeat: true,
            }, new SequenceNode(
                // plan the step, once at its start (not per tick: while walking the position changes)
                new ActionNode(() => {
                    // id_at rounds towards the next tree: between two trees it's the one ahead
                    const id = grid.id_at(vec.player())
                    const in_tree = kind.cells(grid.pos(id)).some(cell => vec.player().same_block(cell))
                    const step = local_state.forward ? 1 : -1

                    // in a tree not done yet (a chop that failed): that tree again
                    const unfinished = in_tree && id > state.completed_tree

                    local_state.from_id = id
                    // just finished a row: the rows to walk again first, if any is due
                    local_state.revisit = local_state.forward && in_tree && id === state.completed_tree && is_row_end(id)
                        ? due_revisit() : null
                    local_state.skip_id = in_tree && !unfinished ? skip_target(id, step) : null
                    if (local_state.forward) local_state.target_id = in_tree && !unfinished ? id + 1 : id
                    else local_state.target_id = id - 1
                }),
                new SelectorNode(
                    // walk older rows again and come back here; the next step plans again
                    new SequenceNode(
                        new ConditionNode(() => local_state.revisit !== null),
                        new ActionNode(function* revisit() {
                            yield* walk_revisit(local_state.revisit, local_state.from_id)
                        }),
                    ),
                    // skip to the next row; if that tree isn't mined after all (the test lowered
                    // completed_tree, so the next step snakes instead), walk back to the tree it
                    // came from rather than stand on the walkway's edge
                    new SequenceNode(
                        new ConditionNode(() => local_state.revisit === null && local_state.skip_id !== null),
                        new SelectorNode(
                            test_tree(() => local_state.skip_id),
                            new NestNode(
                                new look.Forward(),
                                new move.To(() => grid.pos(local_state.from_id)),
                            ),
                        ),
                    ),
                    new SequenceNode(
                        new ConditionNode(() => local_state.revisit === null && local_state.target_id <= state.completed_tree),
                        test_tree(() => local_state.target_id),
                    ),
                    new SequenceNode(
                        new ConditionNode(() => local_state.revisit === null && local_state.target_id > state.completed_tree),
                        mine_tree(() => local_state.target_id),
                    ),
                ),
            )
        )
    }

    // help.Needs: when this fails, asking for help says what the rest of the harvest is missing
    // after a pause it plans again from where the player is: you can move it anywhere in the farm
    // (at the start or not) while paused, and it carries on from there
    // (left the farm's bounds: it walks back in and plans again, see move.StayIn)
    const node = new help.Needs(() => node.needs(), new FreshAfterPauseNode(new move.StayIn(full_bounds, new ReactiveSequenceNode(
        new progress.Set(() => state.completed_tree + 1, grid.last_id + 1, "Tree"),
        new SequenceNode(
            // up a tree (a dark oak chop halted halfway by a pause): come down first, then plan
            new mining.Down(Math.floor(start.y), { axe }),
            new SelectorNode(
                new SequenceNode( // the layer, then back to start
                    traverse(true),
                    new ActionNode(function* revisit_left() { // the rows not walked again yet
                        for (let left; (left = pending_revisits()).length > 0;) yield* walk_revisit([left[0].row])
                    }),
                    traverse(false),
                    new ActionNode(() => { // next run is a new harvest
                        state.completed_tree = -1
                        state.revisits = []
                    }),
                ),
                new SequenceNode( // failed (out of items): down at this tree, and fail for whoever refills
                    // (looked at before going down: that may pick up a sapling)
                    new ActionNode(() => { state.out_of = out_of() }),
                    new mining.Down(Math.floor(start.y), { axe }),
                    new ConditionNode(() => state.out_of !== null), // anything else: fail here
                    new ActionNode(function* back_to_start() {
                        yield* walk_home()
                        throw new Error(`Out of ${state.out_of}, walked back to the start`)
                    }),
                ),
            ),
        ),
    ))))

    // for whoever restocks, outside: inventory.missing(farm.needs()) is the shortfall
    /** Trees still to do this harvest (all of them once a harvest is done). */
    node.remaining = () => grid.last_id - state.completed_tree
    /** What the rest of the harvest needs (see needs_for). */
    node.needs = () => needs_for(node.remaining())
    return node
}
