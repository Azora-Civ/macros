/**
 * Builds a box of full blocks, of one kind: a floor (1 high), a wall (1 wide), a bridge, a pillar, or a
 * room. Start standing on its first block (placed by you): a corner of its lowest layer. From there it's
 * `forward` blocks in `forward_dir`, `right` in `right_dir` and `up` high, that first block included.
 *
 *   tasks.build_box(NORTH, EAST, { forward: 10, up: 5, right: 8, mode: "shell", block: item("stone_bricks").exact().plain() })
 *
 * Modes:
 *   shell   all six sides
 *   solid   filled
 *   walls   the four sides, without floor and roof
 *   open    the floor and the four sides, without roof
 *
 * First it shows what it needs on the HUD panel, and the outline, and pauses: resume to build.
 *
 * It builds layer by layer, each a path of blocks it bridges: back and forth for a full layer, round
 * for only the sides. At the end of one it pillars up a block, which is the first one of the next. So it
 * ends on top. Bridging places a block only where it stops at an edge, so going over a part already
 * built (or over the ground) places nothing.
 *
 * It runs as a job: when something fails it asks for help, and after you resume it carries on from the
 * block you stand on: that layer, from that block of its path (what came before counts as done). It can
 * be a higher layer, but not a lower one: what's on top would be in the way.
 *
 * Needs the blocks, and a stone for each, for /ctf.
 *
 * @param {number} forward_dir
 * @param {number} right_dir at right angles to `forward_dir`
 * @param {{ forward: number, up: number, right: number, mode?: "shell" | "solid" | "walls" | "open", block: any }} options
 */
module.exports = function build_box(forward_dir, right_dir, { forward, up, right, mode = "shell", block }) {
    const stone = item("stone").exact().plain()
    const BLOCK_SLOT = 1

    /**
     * `start`: the start block (feet height), set before the confirmation. `layer`: the layer it's on;
     * `at`: how far along its path it got; `built`: how many layers are done.
     */
    const state = { start: null, layer: 0, at: 0, built: 0 }

    // ---- Cells { f, r }: `f` blocks forward and `r` right of the start ----

    const same = (p, q) => p.f === q.f && p.r === q.r
    /** Where the feet are, standing on cell `p` of layer `y`. */
    const above = ({ f, r }, y) => direction.cell(state.start, [forward_dir, right_dir], f, r).add(vec(0, y, 0))
    const center = (p, y) => above(p, y).add(vec(0.5, 0, 0.5))

    /** Where the player is: a cell, and the layer it stands on. */
    function where() {
        const rel = vec.player().floor().sub(state.start)
        return {
            f: rel.dot(direction.to_vec(forward_dir)),
            r: rel.dot(direction.to_vec(right_dir)),
            y: vec.feet_y() - state.start.y,
        }
    }

    // ---- The layers: each a path of cells, every one beside the one before ----

    /** 0 .. n - 1, or back when starting from the far end. */
    const span = (n, from) => Array.from({ length: n }, (_, i) => from === 0 ? i : n - 1 - i)

    /** A full layer from `corner`: back and forth, in rows along the longest side. */
    function full(corner) {
        const along_forward = forward >= right
        const rows = along_forward ? span(right, corner.r) : span(forward, corner.f)
        const row = along_forward ? span(forward, corner.f) : span(right, corner.r)
        return rows.flatMap((across, i) => (i % 2 === 0 ? row : [...row].reverse())
            .map(along => along_forward ? { f: along, r: across } : { f: across, r: along }))
    }

    /** Only the sides, round from `corner` and back onto it. */
    function ring(corner) {
        const [f, r] = [forward - 1, right - 1]
        const round = [
            ...span(f, 0).map(i => ({ f: i, r: 0 })),
            ...span(r, 0).map(i => ({ f, r: i })),
            ...span(f, 0).map(i => ({ f: f - i, r })),
            ...span(r, 0).map(i => ({ f: 0, r: r - i })),
        ]
        const first = round.findIndex(p => same(p, corner))
        return [...round.slice(first), ...round.slice(0, first), corner]
    }

    function is_full(y) {
        if (mode === "solid" || forward === 1 || right === 1) return true
        if (y === 0 && mode !== "walls") return true
        return y === up - 1 && mode === "shell"
    }

    /** The path of each layer; it begins above the end of the one below. Always a corner. */
    const paths = []
    for (let y = 0, corner = { f: 0, r: 0 }; y < up; y++) {
        const path = is_full(y) ? full(corner) : ring(corner)
        paths.push(path)
        corner = path[path.length - 1]
    }

    const total = paths.reduce((sum, path) => sum + path.length, 0)
    /** Blocks passed so far, for the progress. */
    const passed = () => paths.slice(0, state.layer).reduce((sum, path) => sum + path.length, 0) + state.at

    // ---- Building ----

    const dir_of = (from, to) => to.f > from.f ? forward_dir : to.f < from.f ? direction.back(forward_dir)
        : to.r > from.r ? right_dir : direction.back(right_dir)

    /** Bridges the path of layer `y` from its cell `k` on, each straight part in one go. */
    function bridge_from(y, k) {
        const path = paths[y]
        const nodes = []
        for (let from = Math.max(0, k), to; from < path.length - 1; from = to) {
            const first = path[from]
            const dir = dir_of(first, path[from + 1])
            to = from + 1
            while (to + 1 < path.length && dir_of(path[to], path[to + 1]) === dir) to++
            nodes.push(
                new ActionNode(() => move.set_origin(center(first, y))),
                new build.Bridge(dir, to - from, block, { slot: BLOCK_SLOT }),
            )
        }
        return nodes
    }

    /** The rest of layer `y` from its cell `k`, and then up onto the next one. */
    function finish(y, k) {
        const path = paths[y]
        // from one back: the player may hang over the edge, its middle above a block that isn't there yet
        const nodes = [...bridge_from(y, k - 1), new ActionNode(() => { state.built = y + 1 })]
        if (y + 1 < up) nodes.push(
            new move.To(center(path[path.length - 1], y), { eps: 0.08 }),
            new build.Pillar(1, block, { slot: BLOCK_SLOT }),
            new ActionNode(() => {
                state.layer = y + 1
                state.at = 0
            }),
        )
        return new SequenceNode(...nodes)
    }

    /** What to do from where the player stands. Fails (asking for help, through the job) when it can't go on from there. */
    function choose() {
        const p = where()
        const path = paths[p.y]
        // a ring ends where it began: which of the two shows from whether it's done
        const k = !path || p.y < state.layer ? -1
            : p.y < state.built && same(p, path[path.length - 1]) ? path.length - 1
            : path.findIndex(q => same(q, p))
        if (k < 0) {
            const to = paths[state.layer][Math.max(0, state.at - 1)]
            help.failed(null, `stand at ${help.coordinates(above(to, state.layer))} to go on`)
            return null
        }
        if (p.y > state.layer) state.at = 0
        state.layer = p.y
        return finish(p.y, k)
    }

    /** Keeps `at` up to date. */
    function remember() {
        const p = where()
        if (p.y === state.layer) state.at = Math.max(state.at, paths[p.y].findIndex(q => same(q, p)))
    }

    const fell = () => {
        const player = Player.getPlayer()
        if (!player) return null
        const y = player.getPos().y
        return y < state.start.y + state.layer - 0.5 ? `fell off the box, to y ${Math.floor(y)}` : null
    }

    const build_all = new BehaviourNode({ goal: () => state.built >= up, goal_first: true, repeat: true },
        new DynamicNode(() => {
            const work = choose()
            return work && new help.Guard("NoFall", fell, work)
        }))

    // after a pause (asking for help, or you paused it) it chooses again from where the player is
    const work = new SequenceNode(
        new citadel.Fortify(),
        new FreshAfterPauseNode(new ReactiveSequenceNode(
            new ActionNode(remember),
            new progress.Set(passed, total, "Block"),
            build_all,
        )),
    )

    // ---- The plan ----

    const compass = (dir) => ["north", "east", "south", "west"].find(name => direction[name.toUpperCase()] === dir)

    /** What the whole build needs, as lines for the HUD panel. */
    function requirements() {
        const blocks = paths.reduce((sum, path) => sum + new Set(path.map(p => `${p.f},${p.r}`)).size, 0) - 1 // the start block is there
        return [
            `§6Build Requirements §7(${forward} ${compass(forward_dir)}, ${up} up, ${right} ${compass(right_dir)}, ${mode})§6:`,
            `§e${block}: §f${item.stacks(blocks)}`,
            `§eStone (for /ctf): §f${item.stacks(blocks)}`,
        ]
    }

    const plan = () => ({
        boxes: [{ box: vec.box(above({ f: 0, r: 0 }, -1), above({ f: forward - 1, r: right - 1 }, up - 2)), color: 0xFFFF00 }],
    })

    return new SequenceNode(
        new move.Here(),
        new ActionNode(() => { state.start = vec.player().floor().with({ y: vec.feet_y() }) }),
        new ui.Confirm(plan, () => [...requirements(), "§eThe box goes in the yellow outline."
            + "\n§ePress the key to build, hold it to cancel."].join("\n")),
        tasks.job("Box", work, { announce: false }),
    )
}
