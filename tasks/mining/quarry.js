/**
 * Digs out a rectangle, in layers 2 high, down to `bottom` (the y of the lowest blocks it digs). Start
 * standing in a corner of it, in a hole 2 deep: the first layer is the one the player stands in. From
 * there it's `forward` blocks in `forward_dir` and `right` in `right_dir`, that corner included.
 *
 *   tasks.quarry(NORTH, EAST, { forward: 16, right: 16, bottom: -59 })
 *
 * First it shows the outline and what's carried, and pauses: resume to dig.
 *
 * Each layer goes back and forth and ends beside where it began (direction.loop); the next one goes the same
 * way back. Sneaking, two blocks at a time (step):
 *   - it can't walk on, and stands before the next block: something's there, so it mines
 *   - it can't walk on, and hangs over the edge: a hole, which it bridges
 * Near the end of a row it only mines while it can't walk on, and stops as soon as it can: what it hits
 * next is outside the quarry.
 *
 * Down to the next layer (descend), in the last block of the layer (the "corner"). There may be a cave or lava
 * below, so from the block beside it, it digs that corner's floor away and drops gravel or sand in until
 * no more fits: then it stands on something all the way down. It walks onto that, and digs down through it.
 *
 * With `chests`, it takes what it digs up to a wall of chests (trip): when there's no room for another layer, when
 * the inventory fills up halfway one, and at the end. The start block has a lodestone (placed by you) straight above
 * it, and it carries another one: it puts that on the start block, rides up, stores all it doesn't need itself
 * (tasks.deposit_wall), rides down and takes the lodestone along again. After the last layer it stays up there. Level
 * with the lodestone above there's a floor 1 wide behind the quarry, and the chests are behind that.
 *
 * It runs as a job: when something fails (out of tools, inventory full, on fire, ...) it asks for help, and
 * after you resume it goes on from the block you stand on, in that layer or a lower one.
 *
 * @param {number} forward_dir
 * @param {number} right_dir at right angles to `forward_dir`
 * @param {{ forward: number, right: number, bottom: number, tool?: "pickaxe" | "shovel", enchant?: "fortune" | "silk_touch", drop_junk?: boolean, chests?: boolean,
 *   spot?: { start: InstanceType<typeof vec.Vec> | null, top: number | null }, on_confirm?: () => void }} options
 *   enchant: tools with this go first (default silk_touch);
 *   drop_junk: throw the junk away when the inventory fills up (default true);
 *   chests: store what it digs in chests (default false: it asks for help when the inventory is full);
 *   spot: where it is, kept by the caller to plan another quarry in the same place: `start` the corner (feet height;
 *   null: where the player stands when it starts), `top` how far above it the chests are drawn;
 *   on_confirm: called when it starts digging
 */
module.exports = function quarry(forward_dir, right_dir, { forward, right, bottom, tool: kind = "pickaxe", enchant = "silk_touch", drop_junk = true, chests = false,
    spot = { start: null, top: null }, on_confirm = () => {} }) {
    // the enchantment asked for first, then the most Efficiency, the best material, and the most worn
    const tool = item(`_${kind}`).compacted(false).durability(item.RESERVE)
        .prefer(item.by.enchant(enchant), item.by.enchant("efficiency"), item.by.tier, item.by.durability.lowest)
    /** What it fills holes with, the first ones first; then any other junk. */
    const FILL_FIRST = [["calcite"], ["stone"], ["granite", "diorite", "andesite"], ["cobblestone"], ["deepslate", "cobbled_deepslate"]]
    /** Thrown away, but for a few stacks to fill holes with: all full blocks. */
    const junk = item.any(...FILL_FIRST.flat(), "dirt", "tuff", "smooth_basalt", "moss_block", "netherrack", "basalt", "blackstone").plain()
        .prefer(stack => {
            const tier = FILL_FIRST.findIndex(ids => ids.includes(String(stack.getItemId()).replace("minecraft:", "")))
            return tier < 0 ? -FILL_FIRST.length : -tier
        })
    /** Falls down a hole until it's on something. */
    const falling = item.any("gravel", "sand", "red_sand").plain()
    const torch = item("torch").exact().plain()

    const lodestone = item("lodestone").exact().plain()
    /** What it takes its lodestone away with: with anything else it would be gone. */
    const pickaxe = kind === "pickaxe" ? tool : item("_pickaxe").compacted(false).durability(item.RESERVE)

    const TOOL_SLOT = 0
    const JUNK_SLOT = 1
    const FALLING_SLOT = 2
    const TORCH_SLOT = 3
    const LODESTONE_SLOT = 4

    const LAYER_HEIGHT = 2
    /** A torch on every so many blocks, both ways. */
    const TORCH_EVERY = 6
    const KEEP_STACKS = 2
    /** With fewer free slots than this it throws the junk away. */
    const MIN_FREE_SLOTS = 3
    /** How many blocks away a thrown item lands, about. */
    const THROW_FAR = 3
    /** Eats below this: sooner than the job would, which could be while it hangs over an edge. */
    const EAT_BELOW = 14

    const CENTER_EPS = 0.1
    /** Looking this far down (sneaking), the ray goes through both blocks ahead, and never reaches the floor. */
    const STEP_PITCH = 14
    /** How far ahead that ray mines. */
    const REACH = 4.4
    /** Past the middle of its block by more than this it's over the edge: walls stop it at 0.2. */
    const OVER_EDGE = 0.5
    /** Not moving for this long, there's something in the way: it mines. */
    const BLOCKED_TICKS = 3
    /** Not moving for this long over an edge, there's a hole. */
    const HOLE_TICKS = 10
    /** Going down, not moving for this long over the edge it's at the hole: the floor there was just dug away. */
    const EDGE_TICKS = 3
    /** Drops gravel from this far past the middle of its block: over the edge (0.5), but well before it falls off (0.8). */
    const FILL_FROM = 0.65
    /** How long it takes to stand still after letting go of the keys. */
    const STOP_TICKS = 6
    /** How long it mines each block at least before giving up. */
    const MIN_BLOCK_TICKS = 100
    /** With a tool that breaks blocks at once it first clicks, this often and this far apart: holding goes through too many. */
    const CLICKS = 3
    const CLICK_TICKS = 4

    /** How long a dropped block gets to fall out of the way of the next one. */
    const FALL_TICKS = 15
    /**
     * No more fits for this long since the last one: it's full. Not sooner: with lag the last one floats
     * for a while before it falls, which looks just like full, and stepping on it then is a fall.
     */
    const SETTLE_TICKS = 40
    const OPEN_TRIES = 3
    const LAND_TICKS = 8

    /** Free slots it wants for a layer, besides the ones for all its blocks (for ores: for this part of them). */
    const SPARE_SLOTS = 5
    const ORE_PART = 0.05
    const LODESTONE_TRIES = 3
    /** At one height for this long (ms), you stand there. */
    const STAND_MS = 250
    /** How long a placed lodestone gets to leave the inventory, or a mined one to come back. */
    const LODESTONE_TICKS = 40

    /**
     * `start`: the start block (feet height), set before the confirmation. `layer`: the layer it's on;
     * `at`: how far along its path it got; `floor`: the lowest its feet should be now.
     *
     * For the chests: `trip`: while it's on its way to them or back, how far it is (`had`: how many lodestones it had before placing one); `emptied`: the last layer it went
     * up at the end of; `opened`: cells it dug before their turn, to get to the start block; `top`: the height of the
     * floor up there; `carried`: how many of each item (id) it had at the start.
     */
    const state = {
        start: null, layer: 0, at: 0, floor: 0,
        /** @type {{ stored: boolean, had: number | null, beside: { f: number, r: number } | null } | null} */
        trip: null,
        emptied: -1,
        /** @type {{ f: number, r: number }[]} */
        opened: [],
        /** @type {number | null} */
        top: null,
        /** @type {Map<string, number>} */
        carried: new Map(),
    }

    // ---- Layers: a floor (feet height), and a path of cells { f, r }: `f` blocks forward and `r` right of the start ----

    const same = (p, q) => p.f === q.f && p.r === q.r
    const last_of = (path) => path[path.length - 1]

    const floor_of = (layer) => Math.max(bottom, state.start.y - LAYER_HEIGHT * layer)
    const layers = () => Math.ceil((state.start.y - bottom) / LAYER_HEIGHT) + 1

    /** The path of each layer: it begins where the one above ended, so they go there and back in turns. */
    const there = direction.loop(forward, right)
    const back = [...there].reverse()
    const path_of = (layer) => layer % 2 === 0 ? there : back

    /** The middle of a cell, at the feet in `layer`. */
    const center = ({ f, r }, layer = state.layer) => direction.cell(state.start, [forward_dir, right_dir], f, r)
        .with({ y: floor_of(layer) }).add(vec(0.5, 0, 0.5))

    const dir_of = (from, to) => to.f > from.f ? forward_dir : to.f < from.f ? direction.back(forward_dir)
        : to.r > from.r ? right_dir : direction.back(right_dir)

    /** The cell the player is in (it may be outside the quarry). */
    function player_cell() {
        const rel = vec.player().floor().sub(state.start)
        return { f: rel.dot(direction.to_vec(forward_dir)), r: rel.dot(direction.to_vec(right_dir)) }
    }

    /** Where in the quarry the player stands: { layer, at }, or null when it can't go on from there. */
    function find() {
        const cell = player_cell()
        const y = vec.feet_y()

        for (let layer = state.layer; layer < layers(); layer++) {
            const path = path_of(layer)
            if (y === floor_of(layer)) {
                const at = path.findIndex(p => same(p, cell))
                if (at < 0) return null
                // it may hang over the edge of the next one, with nothing below it
                return { layer, at: layer === state.layer && at === state.at + 1 ? state.at : at }
            }
            // on its way down to the next layer
            if (y < floor_of(layer) && layer + 1 < layers() && y > floor_of(layer + 1))
                return same(cell, last_of(path)) ? { layer, at: path.length - 1 } : null
        }
        return null
    }

    // ---- Digging ----

    /** Runs `node` to its end; whether it succeeded. */
    function* did(node) {
        return (yield* run_node(node)) !== Status.FAILURE
    }
    const sneaking = (node) => new input.Hold(SNEAK, node)
    const with_tool = (run, held = tool) => new inventory.Holding(held, TOOL_SLOT, new ActionNode(run))

    /** Whether the tool held breaks what's usually here at once. */
    function is_instant() {
        const { DIRT, NETHERRACK, STONE } = mining.hardness
        const usual = kind === "shovel" ? DIRT : String(World.getDimension()).includes("nether") ? NETHERRACK : STONE
        return mining.block_ticks(usual) === 0
    }

    /** Attacks what's in the way, having done so for `ticks`: carefully, to not go through what's behind it. */
    function attack(ticks, instant) {
        if (!instant || ticks >= CLICKS * CLICK_TICKS) input.want(ATTACK)
        else if (ticks % CLICK_TICKS === 0) input.want_state(ATTACK, input.ONCE)
    }

    /** How long a block may take: as hard as debris, and some more. */
    const max_block_ticks = () => Math.max(MIN_BLOCK_TICKS, 1.5 * mining.block_ticks(mining.hardness.ANCIENT_DEBRIS))

    /** From cell `at` of `path` into the next one. Gives (through `result`) whether there's a hole: then it's at the edge of it. */
    function* step(path, at, result) {
        const from = center(path[at])
        const target = center(path[at + 1])
        const dir = dir_of(path[at], path[at + 1])
        const ahead = direction.to_vec(dir)
        /** How many blocks it goes on straight. */
        let straight = 1
        while (at + straight + 1 < path.length && dir_of(path[at + straight], path[at + straight + 1]) === dir) straight++

        const instant = is_instant()
        const max_ticks = 2 * max_block_ticks()
        const get_along = () => vec.player().sub(from).dot(ahead)
        let last = get_along()
        let still_since = runner.ticks()
        while (!move.reached(target, CENTER_EPS)) {
            const along = get_along()
            if (Math.abs(along - last) > 0.02) {
                last = along
                still_since = runner.ticks()
            }
            const still = runner.ticks() - still_since
            if (still >= HOLE_TICKS && along > OVER_EDGE) {
                result.hole = true
                return
            }
            if (still >= max_ticks) throw new Error(`Can't get through at ${help.coordinates(target.floor())}`)

            look.want({ yaw: dir, pitch: STEP_PITCH })
            move.steer(target, CENTER_EPS)
            input.want(SNEAK)
            if (along + REACH < straight + 0.5) input.want(ATTACK) // all it can reach is in the quarry
            else if (still >= BLOCKED_TICKS && along < OVER_EDGE) attack(still - BLOCKED_TICKS, instant)
            yield
        }
    }

    /** From cell `at` of `path` into the next one, digging what's in the way and bridging a hole, with `held` in hand. Whether it got there. */
    function* advance(path, at, held = tool) {
        const result = { hole: false }
        if (!(yield* did(with_tool(function* dig_block() { yield* step(path, at, result) }, held)))) return false
        if (!result.hole) return true
        move.set_origin(center(path[at]))
        return yield* did(new build.Bridge(dir_of(path[at], path[at + 1]), 1, junk, { slot: JUNK_SLOT }))
    }

    const free_slots = () => inventory.slots("main", "hotbar").filter(slot => inventory.open().getSlot(slot).isEmpty()).length

    /**
     * Where to throw things away: over what's dug already in this layer, to where it comes near again as late as
     * possible (or it would pick them up).
     */
    function throw_dir() {
        const path = path_of(state.layer)
        const here = path[state.at]
        let best = { dir: forward_dir, after: -1, far: 0 }
        for (const [f, r] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            /** The cell it lands in, `far` away: against the first block that isn't dug yet. */
            const cell = (far) => ({ f: here.f + f * far, r: here.r + r * far })
            let far = 0
            while (far < THROW_FAR && path.slice(0, state.at).some(p => same(p, cell(far + 1)))) far++
            if (far === 0) continue
            const lands = cell(far)
            const near = path.findIndex((p, i) => i > state.at && Math.abs(p.f - lands.f) <= 1 && Math.abs(p.r - lands.r) <= 1)
            const after = near < 0 ? Infinity : near
            if (after > best.after || (after === best.after && far > best.far)) best = { dir: dir_of(here, lands), after, far }
        }
        return best.dir
    }

    /** Throws the junk away, but for what it needs itself. Whether that worked. */
    function* throw_junk() {
        return yield* did(new look.Towards(throw_dir(), 0, new SequenceNode(
            new wait.Ticks(look.AIM_TICKS + 1),
            new inventory.DropStacksBut(junk, KEEP_STACKS, ["main", "hotbar"]),
            new inventory.DropStacksBut(falling, KEEP_STACKS, ["main", "hotbar"]),
        )))
    }

    /** Between blocks, standing in the middle of one: a torch, throwing the junk away, storing, eating. */
    function* upkeep() {
        const path = path_of(state.layer)
        const { f, r } = path[state.at]
        // (not where it goes down)
        if (f % TORCH_EVERY === 0 && r % TORCH_EVERY === 0 && state.at < path.length - 1 && inventory.count(torch) > 0) {
            const pos = center(path[state.at])
            if (!(yield* did(mining.settled(pos, new build.Place(torch, TORCH_SLOT, pos))))) return Status.FAILURE
        }
        if (drop_junk && free_slots() < MIN_FREE_SLOTS && !(yield* throw_junk())) return Status.FAILURE
        // (at the end of the layer dig_on sees to it)
        if (chests && free_slots() < MIN_FREE_SLOTS && state.at < path.length - 1) {
            if ((yield* trip()) === Status.FAILURE) return Status.FAILURE
            if (free_slots() < MIN_FREE_SLOTS) throw new Error("the inventory is full of what the quarry doesn't store (tools, food, what you had with you): make room")
        }
        if (free_slots() === 0 && !(chests && state.at === path.length - 1)) throw new Error("the inventory is full, empty it")
        if (inventory.food_level() < EAT_BELOW && inventory.count(item.food) > 0)
            return yield* run_node(new inventory.Eat(item.food, { below: EAT_BELOW }))
    }

    // ---- Up to the chests and back ----

    const START = { f: 0, r: 0 }
    const last_layer = () => state.layer + 1 >= layers()
    /** Whether it's up at the chests: down here it's never higher than on its lodestone in the first layer. */
    const on_top = () => vec.player().y > state.start.y + 2
    const on_lodestone = () => same(player_cell(), START) && vec.feet_y() === floor_of(state.layer) + 1

    /** The cells of this layer it can walk in. */
    const dug = () => [...path_of(state.layer).slice(0, state.at + 1), ...state.opened]

    /** The shortest way over `cells` from one to another, both included; null when there's none. */
    function route(from, to, cells) {
        const key = ({ f, r }) => `${f},${r}`
        const open = new Set(cells.map(key))
        const came_from = new Map([[key(from), null]])
        const queue = [from]
        for (const cell of queue) { // (it grows)
            if (same(cell, to)) {
                const way = []
                for (let c = cell; c; c = came_from.get(key(c))) way.unshift(c)
                return way
            }
            for (const [f, r] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
                const next = { f: cell.f + f, r: cell.r + r }
                if (!open.has(key(next)) || came_from.has(key(next))) continue
                came_from.set(key(next), cell)
                queue.push(next)
            }
        }
        return null
    }

    /** Walks to a cell over what's dug, sneaking. Around the start block if it can: the lodestone may be there. Whether it got there. */
    function* walk(to) {
        const from = player_cell()
        const way = route(from, to, dug().filter(cell => !same(cell, START))) ?? route(from, to, dug())
        if (!way) throw new Error(`No way to ${help.coordinates(center(to).floor())}`)
        for (let i = 0; i < way.length; i++) {
            // only where it turns
            if (i > 0 && i < way.length - 1 && dir_of(way[i - 1], way[i]) === dir_of(way[i], way[i + 1])) continue
            if (!(yield* did(sneaking(new move.To(center(way[i]), { eps: CENTER_EPS }))))) return false
        }
        return true
    }

    /** Digs to the start block, from where this layer began: it does that one last. Whether it got there. */
    function* open_start() {
        const from = path_of(state.layer)[0]
        const line = [from]
        while (!same(last_of(line), START)) {
            const { f, r } = last_of(line)
            line.push({ f: f - Math.sign(f), r: r - Math.sign(r) }) // (they're in one line)
        }
        const cells = dug()
        let at = line.filter(cell => cells.some(c => same(c, cell))).length - 1
        if (!(yield* walk(line[at]))) return false
        for (; at < line.length - 1; at++) {
            if (!(yield* advance(line, at))) return false
            state.opened.push(line[at + 1])
        }
        return true
    }

    /** Whether its lodestone is on the start block. */
    const placed = () => state.trip.had !== null && inventory.count(lodestone) < state.trip.had

    /** From the cell beside it: puts the lodestone on the start block. */
    function* place_lodestone() {
        const pos = center(START)
        state.trip.had = inventory.count(lodestone)
        if (state.trip.had === 0) throw new Error("no lodestone left to ride up to the chests")
        for (let tries = 0; tries < LODESTONE_TRIES; tries++) {
            if (!(yield* did(mining.settled(pos, new build.Place(lodestone, LODESTONE_SLOT, pos))))) return Status.FAILURE
            if (yield* wait.until(placed, LODESTONE_TICKS)) return
        }
        throw new Error(`Couldn't place the lodestone at ${help.coordinates(pos.floor())}`)
    }

    /** From the cell beside it: walks into the lodestone, mining for as long as it's in the way, and picks it up there. */
    function* take_lodestone() {
        if (!(yield* advance([state.trip.beside, START], 0, pickaxe))) return Status.FAILURE
        if (!(yield* wait.until(() => !placed(), LODESTONE_TICKS)))
            throw new Error(`Couldn't get the lodestone back at ${help.coordinates(center(START).floor())}`)
    }

    /** Up to the chests, from anywhere in the layer. */
    function* ride_up() {
        if (!on_lodestone()) {
            if (!dug().some(cell => same(cell, START)) && !(yield* open_start())) return Status.FAILURE
            state.trip.beside ??= last_of(dug().filter(({ f, r }) => f + r === 1))
            if (!(yield* walk(state.trip.beside))) return Status.FAILURE
            if (!placed() && (yield* run_node(sneaking(new ActionNode(place_lodestone)))) === Status.FAILURE) return Status.FAILURE
            const dir = dir_of(state.trip.beside, START)
            move.set_origin(center(state.trip.beside))
            if (!(yield* did(new look.Towards(dir, 0, new build.StepUp(dir))))) return Status.FAILURE
            yield* wait.ticks(LAND_TICKS)
            if (!on_top() && !on_lodestone()) throw new Error(`Couldn't get onto the lodestone at ${help.coordinates(center(START).floor())}`)
        }
        if (!on_top() && !(yield* did(new move.Elevator(1)))) return Status.FAILURE
        yield* wait.ticks(LAND_TICKS)
        if (!on_top()) throw new Error("the lodestone above is too low: 3 free blocks between it and the floor of the hole")
        state.top = vec.feet_y()
    }

    /** The middle of a cell up there. */
    const up_there = (cell) => center(cell).with({ y: state.top })

    /** The stacks it doesn't need itself: not tools and such, food, torches, some to fill holes with, or what you had with you. */
    function storable() {
        const stack_in = (slot) => inventory.open().getSlot(slot)
        const biggest = (wanted) => inventory.find(wanted, ["main", "hotbar"])
            .sort((a, b) => stack_in(b).getCount() - stack_in(a).getCount()).slice(0, KEEP_STACKS)
        const needed = [...biggest(junk), ...biggest(falling)]
        const others = inventory.slots("main", "hotbar").filter(slot => {
            const stack = stack_in(slot)
            return !stack.isEmpty() && stack.getMaxCount() === 64 && !needed.includes(slot)
                && ![item.food, torch, lodestone].some(wanted => wanted.matches(stack))
        })

        const left = new Map()
        const id = (slot) => String(stack_in(slot).getItemId())
        for (const slot of others) left.set(id(slot), (left.get(id(slot)) ?? 0) + stack_in(slot).getCount())
        return others.filter(slot => {
            const after = left.get(id(slot)) - stack_in(slot).getCount()
            if (after < (state.carried.get(id(slot)) ?? 0)) return false
            left.set(id(slot), after)
            return true
        })
    }

    /** What you had with you at the start, but for what the quarry gives as well. */
    function note_carried() {
        for (const slot of inventory.slots("main", "hotbar")) {
            const stack = inventory.open().getSlot(slot)
            if (stack.isEmpty() || junk.matches(stack) || falling.matches(stack)) continue
            const id = String(stack.getItemId())
            state.carried.set(id, (state.carried.get(id) ?? 0) + stack.getCount())
        }
    }

    const deposit = tasks.deposit_wall(() => ({
        stand: up_there({ f: -1, r: 0 }), facing: direction.back(forward_dir), along: right_dir, columns: right,
    }), storable)

    /** Up there, never sneaking (on the lodestone that rides down): stores all it can. */
    function* store() {
        state.top ??= vec.feet_y() // you may have brought it up
        // something in hand that does nothing where there's no chest
        if (!(yield* did(new inventory.MoveTo(pickaxe, TOOL_SLOT, { select: true })))) return Status.FAILURE
        const { r } = player_cell()
        const back = direction.back(forward_dir)
        if (!(yield* did(new look.Towards(back, 0, new move.To(up_there({ f: -1, r })))))) return Status.FAILURE
        return yield* run_node(deposit)
    }

    /** Down again, and off the lodestone. */
    function* ride_down() {
        if (on_top()) {
            const back = direction.back(forward_dir)
            for (const cell of [{ f: -1, r: 0 }, START]) {
                if (same(player_cell(), START)) continue
                if (!(yield* did(new look.Towards(back, 0, new move.To(up_there(cell)))))) return Status.FAILURE
            }
            if (!(yield* did(new look.Towards(back, 0, new move.To(up_there(START), { eps: CENTER_EPS }))))) return Status.FAILURE
            if (!(yield* did(new move.Elevator(-1)))) return Status.FAILURE
            yield* wait.ticks(LAND_TICKS)
            if (!on_lodestone()) throw new Error(`Didn't come down on the lodestone at ${help.coordinates(center(START).floor())}`)
        }
        if (!on_lodestone()) return (yield* walk(state.trip.beside)) ? Status.SUCCESS : Status.FAILURE
        const off = dir_of(START, state.trip.beside)
        if (!(yield* did(new look.Towards(off, 0, new move.To(center(state.trip.beside)))))) return Status.FAILURE
        yield* wait.ticks(LAND_TICKS)
    }

    /**
     * Takes what it carries to the chests, and comes back to where it was (at the end of a layer: to the cell before
     * the last one, where descend starts). After the last layer it stays up there. Stopped halfway, it goes on from
     * where the player is.
     */
    function* trip() {
        const path = path_of(state.layer)
        const at_end = state.at === path.length - 1
        if (!state.trip) {
            if (drop_junk && !(yield* throw_junk())) return Status.FAILURE
            state.trip = { stored: false, had: null, beside: null }
        }
        if (!state.trip.stored) {
            if (!on_top() && (yield* run_node(new ActionNode(ride_up))) === Status.FAILURE) return Status.FAILURE
            if ((yield* run_node(new ActionNode(store))) === Status.FAILURE) return Status.FAILURE
            state.trip.stored = true
        }
        if (at_end) state.emptied = state.layer
        if (at_end && last_layer()) return
        if ((yield* run_node(new ActionNode(ride_down))) === Status.FAILURE) return Status.FAILURE
        if (placed() && (yield* run_node(new ActionNode(take_lodestone))) === Status.FAILURE) return Status.FAILURE
        if (!(yield* walk(path[at_end ? state.at - 1 : state.at]))) return Status.FAILURE
        state.trip = null
    }

    /** At the end of a layer: goes up first if another layer may not fit, and always after the last one. */
    function* store_layer() {
        if (!chests || state.emptied === state.layer) return
        const blocks = LAYER_HEIGHT * forward * right * (drop_junk ? ORE_PART : 1)
        const fits = () => free_slots() >= SPARE_SLOTS + Math.ceil(blocks / 64)
        if (!last_layer()) {
            if (fits()) return
            if (drop_junk) { // it may be only that
                if (!(yield* throw_junk())) return Status.FAILURE
                if (fits()) return
            }
        }
        return yield* trip()
    }

    // ---- Down to the next layer ----

    /**
     * From `before`, the cell before the last one: sneaks to the edge of the last one, and lets go as soon as it
     * hangs there. Whether there's a hole (else it's on it, or something's in the way).
     */
    function* to_edge(before, corner, dir) {
        const ahead = direction.to_vec(dir)
        let last = vec.player()
        let still_since = runner.ticks()
        while (runner.ticks() - still_since < HOLE_TICKS) {
            if (move.reached(corner, CENTER_EPS)) return false
            const over_edge = vec.player().sub(before).dot(ahead) > OVER_EDGE
            if (over_edge && runner.ticks() - still_since >= EDGE_TICKS) return true
            look.want({ yaw: dir, pitch: STEP_PITCH })
            move.steer(corner, CENTER_EPS)
            yield
            if (vec.player().distance(last) > 0.02) {
                last = vec.player()
                still_since = runner.ticks()
            }
        }
        return false
    }

    /**
     * At the edge: drops gravel or sand into the hole until no more fits. First a bit back from the edge, and
     * standing still: a block is solid for a moment before it falls, so sneaking doesn't stop the player from
     * drifting onto it, and falling with it.
     */
    function* fill(before, dir) {
        const ahead = direction.to_vec(dir)
        if (!(yield* did(new move.To(before.add(ahead.scale(FILL_FROM)), { eps: 0.03 })))) return Status.FAILURE
        yield* wait.ticks(STOP_TICKS)
        // the side of the block it stands on, halfway down
        const side = before.add(ahead.scale(0.49)).sub(vec(0, 0.5, 0))
        for (let last_placed = runner.ticks(); runner.ticks() - last_placed < SETTLE_TICKS;) {
            if (!(yield* did(new inventory.MoveTo(falling, FALLING_SLOT, { select: true })))) return Status.FAILURE
            const had = inventory.count(falling)
            for (let i = 0; i < FALL_TICKS; i++) {
                look.want(side)
                if (i === look.AIM_TICKS) input.want_state(USE, input.ONCE)
                yield
            }
            // full, it would go where the player is, which the game refuses
            if (inventory.count(falling) < had) last_placed = runner.ticks()
        }
    }

    /** Digs down where it stands, a block at a time, to the next layer. */
    function* dig_down() {
        const at = center(last_of(path_of(state.layer)))
        const max_ticks = max_block_ticks()
        yield* wait.ticks(LAND_TICKS) // after a pause it may still be falling
        while (vec.feet_y() > state.floor) {
            const from = vec.feet_y()
            const since = runner.ticks()
            while (vec.feet_y() === from) {
                const ticks = runner.ticks() - since
                if (ticks > max_ticks) throw new Error(`Can't dig down at ${help.coordinates(vec.player().floor())}`)
                look.want({ yaw: forward_dir, pitch: 90 })
                move.steer(at, CENTER_EPS)
                if (ticks >= look.AIM_TICKS) attack(ticks - look.AIM_TICKS, true) // always carefully: a block too far may be a long fall
                yield
            }
            yield* wait.ticks(LAND_TICKS)
        }
    }

    /** Makes the corner safe to dig down in, and stands on it. */
    function* prepare_corner() {
        const path = path_of(state.layer)
        const corner = center(last_of(path))
        const before = path[path.length - 2]
        const dir = dir_of(before, last_of(path))
        const ahead = direction.to_vec(dir)
        const beside = center(before).add(ahead.scale(0.2))
        // steep, just over the edge: through the two blocks below the corner, hardly further
        const aim = center(before).add(ahead.scale(0.6))

        state.at = path.length - 2 // until it's filled there's no standing on the corner: after a pause it goes on from here
        for (let tries = 0; ; tries++) {
            if (tries >= OPEN_TRIES) throw new Error(`Can't dig the floor away at ${help.coordinates(corner.floor())}`)
            if (!(yield* did(new move.To(beside, { eps: 0.05 })))) return Status.FAILURE
            if (!(yield* did(new NestNode(
                new inventory.Holding(tool, TOOL_SLOT),
                new move.Steer(beside, undefined, { eps: 0.05 }),
                new look.At(aim),
                new input.Hold(ATTACK),
                new wait.Ticks(() => mining.time(2, { hardness: mining.hardness.DEEPSLATE })),
            )))) return Status.FAILURE
            if (yield* to_edge(center(before), corner, dir)) break
        }
        if ((yield* fill(center(before), dir)) === Status.FAILURE) return Status.FAILURE
        if (!(yield* did(new move.To(corner, { eps: CENTER_EPS })))) return Status.FAILURE
        state.at = path.length - 1
    }

    function* descend() {
        if (vec.feet_y() === floor_of(state.layer)) { // (else it's on its way down already)
            if (!(yield* did(sneaking(new ActionNode(prepare_corner))))) return Status.FAILURE
        }
        state.floor = floor_of(state.layer + 1)
        if (!(yield* did(with_tool(dig_down)))) return Status.FAILURE
        state.layer++
        state.at = 0
        state.opened = []
    }

    // ---- The whole quarry ----

    /** Digs all that's left, from state. */
    function* dig_on() {
        if (state.trip) {
            if ((yield* trip()) === Status.FAILURE) return Status.FAILURE
        } else {
            const at = center(path_of(state.layer)[state.at]).with({ y: vec.feet_y() })
            if (!(yield* did(sneaking(new move.To(at, { eps: CENTER_EPS }))))) return Status.FAILURE // it may be at an edge
        }

        for (;;) {
            const path = path_of(state.layer)
            while (state.at < path.length - 1) {
                if (!(yield* advance(path, state.at))) return Status.FAILURE
                state.at++
                if ((yield* upkeep()) === Status.FAILURE) return Status.FAILURE
            }
            // (not on its way down already)
            if (vec.feet_y() === floor_of(state.layer) && (yield* store_layer()) === Status.FAILURE) return Status.FAILURE
            if (last_layer()) return
            if ((yield* descend()) === Status.FAILURE) return Status.FAILURE
        }
    }

    const fell = () => Player.getPlayer() && vec.player().y < state.floor - 0.5
        ? `fell to y ${vec.feet_y()}; ${stand_at()}` : null
    const stand_at = () => `stand at ${help.coordinates(center(path_of(state.layer)[state.at]).floor())} to go on`

    /** Digs on from where the player stands. */
    function* dig() {
        // reinforced gravel wouldn't fall, and what it fills holes with needn't be (again after a pause: you may have turned it on)
        // (sneaking on the lodestone at the chests would ride down)
        if (!(yield* did(state.trip ? new citadel.Off() : sneaking(new citadel.Off())))) return Status.FAILURE
        const found = find()
        if (state.trip && (found?.layer === state.layer || on_top() || on_lodestone())) {
            state.floor = floor_of(state.layer)
            return yield* run_node(new help.Guard("NoFall", fell, new ActionNode(dig_on)))
        }
        if (!found) {
            help.failed(null, stand_at())
            return Status.FAILURE
        }
        if (found.layer !== state.layer) state.opened = []
        state.trip = null
        state.layer = found.layer
        state.at = found.at
        state.floor = Math.min(floor_of(found.layer), vec.feet_y())
        return yield* run_node(new help.Guard("NoFall", fell, new ActionNode(dig_on)))
    }

    const on_fire = () => Player.getPlayer()?.isOnFire() ? "on fire" : null

    const area = forward * right
    // after a pause it goes on from where the player is
    const work = new FreshAfterPauseNode(new help.Guard("Danger", on_fire, new ReactiveSequenceNode(
        new progress.Set(() => state.layer * area + state.at, () => layers() * area, "Block"),
        new ActionNode(() => {
            ui.line(`§7Layer: §f${state.layer + 1}/${layers()} §7(y ${floor_of(state.layer)})`)
            ui.line(`§7${kind === "shovel" ? "Shovels" : "Pickaxes"} left: §f${inventory.find(tool).length}`)
        }),
        new ActionNode(dig),
    ), { urgent: true }))

    // ---- Before it starts ----

    /** What's carried, and what's missing in red. */
    function checks() {
        const lines = [
            `§6Quarry §7(${forward} ${direction.compass(forward_dir)}, ${right} ${direction.compass(right_dir)}, y ${state.start.y} to ${bottom})`,
            `§e${kind === "shovel" ? "Shovels" : "Pickaxes"}: §f${inventory.find(tool).length} §7(${inventory.find(tool.enchant(enchant)).length} with ${enchant === "fortune" ? "Fortune" : "Silk Touch"}, used first)`,
            `§eFood: §f${inventory.count(item.food)}`,
            `§eGravel or sand: §f${inventory.count(falling)}`,
            `§eTorches: §f${inventory.count(torch)}`,
        ]
        if (inventory.count(item.food) === 0) lines.push("§cNo food")
        if (layers() > 1 && inventory.count(falling) < 16) lines.push("§cCarry some gravel or sand: it can't go down without")
        if (chests) {
            lines.push("§eTakes what it digs up to the chests (blue), with the lodestone above the corner (purple). Are they higher? Stand on that lodestone, or in front of the chests, and the drawing moves there")
            if (inventory.count(lodestone) === 0) lines.push("§cCarry a lodestone: it can't go up without")
            if (inventory.count(pickaxe) === 0) lines.push("§cCarry a pickaxe: it can't take its lodestone along without")
        }
        if (inventory.count(junk) === 0) lines.push("§cNo stone or cobblestone to fill the first holes with")
        lines.push(drop_junk ? `§cThrows away stone, dirt, gravel and such, but for ${KEEP_STACKS} stacks` : "§eThrows nothing away",
            ...(chests ? [] : ["§eAsks for help when the inventory is full"]),
            "§eIt digs out the yellow outline. Wrong size? Run the command again.", "§ePress the key to dig, hold it to cancel.")
        return lines.join("\n")
    }

    /** Only for the drawing: how far above the start the floor at the chests is, at the lowest until you stand there. */
    const LOWEST_TOP = 4
    const drawn_top = () => spot.top ?? LOWEST_TOP
    /** The height you're at, and since when (ms). */
    let standing = { y: NaN, since: 0 }

    /** While you look at the drawing: gives how high they are, after setting it to where you stand if that's where the lodestone or the floor at the chests goes. */
    function follow_top() {
        if (!Player.getPlayer()) return drawn_top()
        const { y } = vec.player()
        if (y !== standing.y) standing = { y, since: Time.time() }
        // (not while you jump or fall by)
        if (Time.time() - standing.since < STAND_MS) return drawn_top()
        const { f, r } = player_cell()
        const top = vec.feet_y() - state.start.y
        if (top >= LOWEST_TOP && (same({ f, r }, START) || (f === -1 && r >= 0 && r < right))) spot.top = top
        return drawn_top()
    }

    /** Where the lodestone and the chests go. */
    function storage_boxes() {
        const up = (cell, y) => center(cell, 0).add(vec(0, drawn_top() + y, 0))
        return [
            { box: vec.box(up(START, -1)), color: 0xAA00FF },
            { box: vec.box(up({ f: -2, r: 0 }, 0), up({ f: -2, r: right - 1 }, 2)), color: 0x3F76E4 },
        ]
    }

    const plan = () => ({
        boxes: [...(chests ? storage_boxes() : []), { box: vec.box(center({ f: 0, r: 0 }, 0).add(vec.UP), center({ f: forward - 1, r: right - 1 }, layers() - 1)), color: 0xFFFF00 }],
    })

    return new SequenceNode(
        new move.Here(),
        new ActionNode(() => {
            spot.start ??= vec.player().floor().with({ y: vec.feet_y() })
            state.start = spot.start
        }),
        new ActionNode(function* confirm() {
            const node = new ui.Confirm(plan, checks, { follow: chests ? follow_top : null })
            for (;;) {
                if (!(yield* did(node))) return Status.FAILURE
                if (find()) break
                logger.info(`§c[bot] Go back to the corner first: ${stand_at()}`)
            }
            note_carried()
            on_confirm()
        }),
        tasks.job("Quarry", work, { announce: false }),
    )
}
