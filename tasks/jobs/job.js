/**
 * The frame every job runs in (the service wraps each farm's tree in it), so a farm's tree is only
 * the work:
 *
 *   - announces "started: <name>" and "finished: <name>" in the group (config announce_jobs)
 *   - turns Citadel's bypass off (/ctb, see citadel.Bypass) before the work, so the bot can't
 *     break reinforced blocks: the farm itself
 *   - stays joined: while disconnected the work waits (suspended, not restarted) and the bot rejoins
 *   - eats item.food (cooked porkchop, steak, baked potato or bread) when hunger is below half,
 *     until it's above 14 (the work waits)
 *   - guards the work: low health / death (help.Healthy) and no progress for a while (help.Watchdog)
 *   - when the work fails: asks for help, saying what's missing and what failed (help.describe),
 *     logs out (an emergency, like low health, skips the queue check: see world.Leave), and pauses. Once you've fixed it and resumed, the work runs again; farms keep
 *     their state in their tree, so they carry on where they stopped.
 *   - when done: puts the items back in the slots they were in at the start (inventory.KeepLayout),
 *     then logs out (or, with config prevent_logout always, sends an alert instead; with
 *     when_queue it stays when CivMC has a queue, with when_safe it stays; see world.Leave)
 *
 *   tasks.job("Oak farm", tree, { min_health: 12 })
 *
 * @param {string} name shown in chat, on the HUD and in the announcements
 * @param {BaseNode} body the work
 * @param {{ announce?: boolean, logout?: boolean, min_health?: number, stuck_ms?: number, server?: string, keep_layout?: boolean, bypass?: boolean | null }} [options]
 *   announce: say started / finished (default true); logout: log out when done or asking for
 *   help (default true; config prevent_logout always overrides it); min_health: ask for help
 *   below this health (default 10 of 20); stuck_ms: ask for help after this long without
 *   progress (default 5 min); server: what to stay joined to (default: the current one); keep_layout: restore the inventory layout when done (default true);
 *   bypass: /ctb before the work (default false: off; true: on, for a job that breaks reinforced
 *   blocks; null: leave it as it is)
 */
module.exports = function job(name, body, {
    announce = true,
    logout = true,
    min_health = 10,
    stuck_ms = 5 * 60_000,
    server = world.current_world(),
    keep_layout = true,
    bypass = false,
} = {}) {
    const may_logout = () => logout && config.get("prevent_logout") !== "always"
    /** What's been said this run: each announcement goes out once, whatever restarts. */
    const said = new Set()
    const say = (text) => new ActionNode(() => {
        if (announce) logger.announce_once(said, text)
    })

    const guarded = new NestNode(
        new help.Healthy(min_health),
        new help.Watchdog(stuck_ms),
        body,
    )

    // eating and rejoining suspend the work, they don't restart it: it carries on where it was
    // (after a rejoin maybe somewhere else, lagged back: the work goes by where the player is)
    const work = new SuspendingSequenceNode(
        new world.StayJoined(server),
        new help.Needs(
            () => item.list(...(inventory.food_level() < inventory.EAT_BELOW ? [item.food.times(1)] : [])),
            new inventory.Eat(),
        ),
        guarded,
    )

    return new SequenceNode( // (the service already shows the job name on the HUD)
        say(`started: ${name}`),
        new NestNode(keep_layout ? new inventory.KeepLayout() : null, new BehaviourNode({ retry: true }, new SelectorNode(
            // again on every retry: after a rejoin, or someone toggled it while it was paused
            new SequenceNode(...(bypass === null ? [] : [new citadel.Bypass(bypass)]), work),
            new SequenceNode( // failed: ask for help; after you resume, fail so the work runs again
                new world.AskForHelp(() => help.describe(name), { logout: may_logout, safe: () => !help.in_emergency() }),
                new ActionNode(() => {
                    help.reset()
                    return Status.FAILURE
                }),
            ),
        ))),
        say(`finished: ${name}`),
        new SelectorNode(
            new SequenceNode(new ConditionNode(may_logout), new world.Leave()),
            new ActionNode(() => {
                if (logout) logger.alert(`${name} finished; staying logged in (prevent_logout always)`)
            }),
        ),
    )
}
