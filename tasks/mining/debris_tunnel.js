/**
 * Digs a tunnel for ancient debris, until it's out of pickaxes. On CivMC breaking netherrack sometimes
 * makes debris spawn close by ("You sense debris nearby"), so what counts is breaking a lot of it: from
 * every block of the tunnel it clears all it can reach, straight up, down and to both sides. It doesn't
 * mine the debris: it saves where it was found (lib/debris.js), for /bot dig debris show.
 *
 *   tasks.debris_tunnel(NORTH)
 *
 * It starts from the block the player stands on. First it shows what's carried, with warnings (no fire
 * resistance, no food, ...), and pauses: resume to dig.
 *
 * Block by block, in slices one block thick:
 *   sweep   sneaking, attack held, the camera turns from steeply down up to straight up on one side, and
 *           down again on the other. Not further down: that leaves a ridge one block wide to walk on.
 *   step    attack held and sneaking on, through the two blocks ahead. When it doesn't get on, where it
 *           stands tells why: over the edge there's a hole, which it bridges; before it there's a
 *           hard block, which it keeps mining.
 *
 * It ends:
 *   out of pickaxes           walks back to the start, and is done
 *   on fire, or low health    when burning it drinks a fire resistance potion; it puts the next one in
 *                             hand, for when you come back, logs out and pauses
 *   anything else it can't do (no food, fell off, stuck): asks for help, as every job
 * After a pause it goes on from the tunnel; elsewhere it says where to stand.
 *
 * @param {number} dir the way it digs
 */
module.exports = function debris_tunnel(dir) {
    // Silk Touch can keep debris from spawning. Most Efficiency first, then the most worn
    const pickaxe = item("_pickaxe").compacted(false).durability(item.RESERVE)
        .where(stack => !stack.getEnchantment("minecraft:silk_touch"), "without Silk Touch")
        .prefer(item.by.enchant("efficiency"), item.by.durability.lowest)
    /** What it digs up: thrown away, but for one stack to fill holes with. */
    const junk = item.any("netherrack", "basalt", "blackstone").plain()
    // a splash potion first: it works at once
    const potion = item.any("potion", "splash_potion")
        .where(stack => /fire resistance/i.test(stack.getName().getString()), "of Fire Resistance")
        .prefer(stack => String(stack.getItemId()).includes("splash") ? 1 : 0)

    const PICKAXE_SLOT = 0
    const JUNK_SLOT = 1
    const POTION_SLOT = 2
    const POTIONS = 2 // one now, one for when you come back

    const MIN_HEALTH = 14
    /** Eats below this: sooner than the job would (it'd stop the check for fire meanwhile). */
    const EAT_BELOW = 14
    /** With fewer free slots than this it throws the junk away. */
    const MIN_FREE_SLOTS = 3

    /** The sweep's lowest pitch: any steeper and it digs the ridge away. */
    const LOWEST = 60
    /** Ticks for one side of the sweep, for each tick it takes to break netherrack. */
    const SIDE_TICKS = 45
    /** Looking this far down, the ray goes through both blocks ahead, and never reaches the floor. */
    const STEP_PITCH = 14
    /** Not moving for this long, there's something in the way. */
    const STILL_TICKS = 10
    /** Past the middle of its block by more than this it's over the edge: walls stop it at 0.2. */
    const OVER_EDGE = 0.5
    /** How long it mines each block of a wall at least. */
    const MIN_WALL_TICKS = 100
    const CENTER_EPS = 0.1
    const USE_TICKS = 60 // drinking takes 32, and the server has to answer

    /** `start`: the middle of the start block (feet height). `at`: how many blocks on it is. `found`: debris this run. */
    const state = { start: null, at: 0, found: 0 }

    const ahead = direction.to_vec(dir)
    const center = (i) => state.start.add(ahead.scale(i))
    /** Where the player is: blocks along the tunnel, beside its middle, and up from its floor. */
    function where() {
        const rel = vec.player().sub(state.start)
        return { along: rel.dot(ahead), beside: rel.dot(direction.to_vec(direction.right(dir))), up: rel.y }
    }

    const player = () => Player.getPlayer()
    const pickaxes = () => inventory.find(pickaxe).length
    const resistant = () => Array.from(player().getStatusEffects()).some(e => String(e.getId()) === "minecraft:fire_resistance")
    const stand_at = () => `stand at ${help.coordinates(center(state.at).floor())} to go on`

    // ---- Digging ----

    /** Runs `run` with a pickaxe in hand. */
    const with_pickaxe = (run) => run_node(new inventory.Holding(pickaxe, PICKAXE_SLOT, new ActionNode(run)))

    function* sweep() {
        // slower pickaxes turn slower
        const ticks = SIDE_TICKS * Math.max(1, mining.block_ticks(mining.hardness.NETHERRACK))
        for (const [yaw, from, to] of [[direction.left(dir), LOWEST, -90], [direction.right(dir), -90, LOWEST]]) {
            for (let i = 0; i <= ticks; i++) {
                look.want({ yaw, pitch: from + (to - from) * i / ticks })
                move.steer(center(state.at), CENTER_EPS)
                input.want(SNEAK, ATTACK)
                yield
            }
        }
    }

    /** One block on. Gives (through `result`) whether there's a hole: then it's at the edge of it. */
    function* step(result) {
        const target = center(state.at + 1)
        let last = where().along
        let still_since = runner.ticks()
        // two blocks, each as hard as debris or obsidian, and some more
        const wall_ticks = 2 * Math.max(MIN_WALL_TICKS, 1.5 * mining.block_ticks(mining.hardness.ANCIENT_DEBRIS))
        while (!move.reached(target, CENTER_EPS)) {
            look.want({ yaw: dir, pitch: STEP_PITCH })
            move.steer(target, CENTER_EPS)
            input.want(SNEAK, ATTACK)
            yield
            const { along } = where()
            if (Math.abs(along - last) > 0.02) {
                last = along
                still_since = runner.ticks()
            } else if (runner.ticks() - still_since >= STILL_TICKS) {
                if (along - state.at > OVER_EDGE) {
                    result.hole = true
                    return
                }
                // a wall: it's mining it all along, but not everything breaks at once
                if (runner.ticks() - still_since >= wall_ticks) throw new Error(`Can't get through at ${help.coordinates(target.floor())}`)
            }
        }
    }

    const free_slots = () => inventory.slots("main", "hotbar").filter(slot => inventory.open().getSlot(slot).isEmpty()).length

    /** Between blocks: throws the junk behind it, and eats. */
    function* upkeep() {
        if (free_slots() < MIN_FREE_SLOTS && inventory.find(junk, ["main", "hotbar"]).length > 1) {
            yield* run_node(new look.Towards(direction.back(dir), 0, new SequenceNode(
                new wait.Ticks(look.AIM_TICKS + 1),
                new inventory.DropStacksBut(junk, 1, ["main", "hotbar"]),
            )))
        }
        if (inventory.food_level() < EAT_BELOW && inventory.count(item.food) > 0)
            yield* run_node(new inventory.Eat(item.food, { below: EAT_BELOW }))
    }

    /** Digs on from where the player stands in the tunnel. Succeeds when it's out of pickaxes. */
    function* dig() {
        const { along, beside, up } = where()
        // (it may hang over the edge of the next block)
        if (Math.abs(up) > 0.5 || Math.abs(beside) > 0.8 || along < -0.8 || along > state.at + 1.5) {
            help.failed(null, stand_at())
            return Status.FAILURE
        }
        if (pickaxes() === 0) return
        // back to where it got; sneaking when that's close, as it may be at an edge
        const walk = new move.To(center(state.at), { eps: CENTER_EPS })
        const near = Math.abs(along - state.at) < 2
        if ((yield* run_node(near ? new input.Hold(SNEAK, walk) : new look.Forward(walk))) === Status.FAILURE) return Status.FAILURE

        while (pickaxes() > 0) {
            const result = { hole: false }
            const status = yield* with_pickaxe(function* dig_block() {
                yield* sweep()
                yield* step(result)
            })
            if (status === Status.FAILURE) {
                if (pickaxes() === 0) return // the last one wore out
                return status
            }
            if (result.hole) {
                move.set_origin(center(state.at))
                if ((yield* run_node(new build.Bridge(dir, 1, junk, { slot: JUNK_SLOT }))) === Status.FAILURE) return Status.FAILURE
            }
            state.at++
            yield* upkeep()
        }
    }

    // ---- Danger ----

    const danger = () => {
        const p = player()
        if (!p) return null
        if (p.isOnFire()) return "on fire"
        return p.getHealth() < MIN_HEALTH ? `low health (${Math.ceil(p.getHealth())}/${Math.round(p.getMaxHealth())})` : null
    }

    const fell = () => player() && where().up < -0.5 ? `fell off the path; ${stand_at()}` : null

    /** Drinks (or throws at its feet) a potion; whether it's used. */
    function* use_potion() {
        const had = inventory.count(potion)
        if ((yield* run_node(new inventory.MoveTo(potion, POTION_SLOT, { select: true }))) === Status.FAILURE) return false
        const used = () => inventory.count(potion) < had
        const until = runner.ticks() + USE_TICKS
        for (let i = 0; !used() && runner.ticks() < until; i++) {
            look.want({ yaw: dir, pitch: 90 })
            if (i >= look.AIM_TICKS) input.want(USE)
            yield
        }
        return used()
    }

    /** Burning: a potion. Then the next one in hand, and it fails: the job logs out and pauses. */
    function* escape() {
        for (let i = 0; i < 2 && player().isOnFire() && !resistant() && inventory.count(potion) > 0; i++) {
            if (yield* use_potion()) break
        }
        if (inventory.count(potion) > 0) yield* run_node(new inventory.MoveTo(potion, POTION_SLOT, { select: true }))
        return Status.FAILURE
    }

    const show_state = () => {
        ui.line(`§7Dug: §f${state.at} blocks`)
        ui.line(`§7Debris found: §f${state.found}`)
        ui.line(`§7Pickaxes left: §f${pickaxes()}`)
    }

    // after a pause it goes on from where the player is
    const work = new FreshAfterPauseNode(new SelectorNode(
        new help.Guard("Danger", danger, new help.Guard("NoFall", fell, new ReactiveSequenceNode(
            new debris.Record(() => center(state.at).floor(), () => { state.found++ }),
            new ActionNode(show_state),
            new SequenceNode(
                new ActionNode(dig),
                new look.Forward(new move.To(() => center(0))), // out of pickaxes: back to the start
            ),
        )), { urgent: true }),
        new SequenceNode(new ConditionNode(help.in_emergency), new ActionNode(escape)),
    ))

    // ---- Before it starts ----

    /** What's carried, and what's missing in red. */
    function checks() {
        const p = player()
        const armor = [p.getHeadArmor(), p.getChestArmor(), p.getLegArmor(), p.getFootArmor()]
            .filter(stack => String(stack.getItemId()).startsWith("minecraft:netherite_")).length
        const potions = inventory.count(potion)
        const lines = [
            "§6Debris tunnel",
            `§ePickaxes: §f${pickaxes()}`,
            `§eFood: §f${inventory.count(item.food)}`,
            `§eFire resistance potions: §f${potions}`,
        ]
        if (potions < POTIONS && armor < 4)
            lines.push(`§cNo fire resistance: carry ${POTIONS} potions, or wear full netherite armor (${armor}/4). Lava can kill you!`)
        if (inventory.count(item.food) === 0) lines.push("§cNo food")
        if (inventory.count(junk) === 0) lines.push("§cNo netherrack to fill the first holes with")
        lines.push("§eIt digs along the arrow until it's out of pickaxes.", "§ePress the key to dig, hold it to cancel.")
        return lines.join("\n")
    }

    const plan = () => ({ arrows: [{ from: center(0).add(vec(0, 1, 0)), to: center(5).add(vec(0, 1, 0)), color: 0xFFAA00 }] })

    return new SequenceNode(
        new move.Here(),
        new ActionNode(() => { state.start = vec.player().center().with({ y: vec.feet_y() }) }),
        new ui.Confirm(plan, checks),
        // min_health 0: the check here lets it drink first
        tasks.job("Debris tunnel", work, { announce: false, min_health: 0 }),
    )
}
