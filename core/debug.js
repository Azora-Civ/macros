/*
 * A scratchpad for trying things out. With the "debug" setting on (/bot config debug true),
 * pressing the script key where there's no farm runs this tree instead of saying so.
 * It runs like a farm: press again to pause, hold to stop.
 *
 * The service loads this once: after editing, hold the key while idle to reload.
 */
module.exports = {
    name: "Debug",
    announce: false, // no "started: Debug" in the group
    logout: false,

    tree: () => dark_oak(),
}

/**
 * What the bot reads of the server's players and queue: the tab list header (raw), the counts
 * in it, the player count it goes by, whether it would ask /listq, and what /listq says. Said in
 * chat and put on the clipboard, to paste.
 */
function queue_test() {
    return new ActionNode(function* queue_test() {
        const lines = []
        const note = (line) => {
            lines.push(line)
            logger.info(`[debug] ${line}`)
            Client.setClipboard(lines.join("\n"))
        }
        const header = World.getTabListHeader()?.getString() ?? null
        note(`tab header: ${header === null ? "(none)" : JSON.stringify(header)}`)
        note(`server counts: ${JSON.stringify(world.server_counts())}`)
        note(`tab list entries: ${World.getPlayers()?.size() ?? 0}`)
        const players = world.player_count()
        const asks = players >= world.QUEUE_MIN_PLAYERS
        note(`players on main: ${players} -> ${asks ? "asks /listq" : `under ${world.QUEUE_MIN_PLAYERS}: no queue, /listq not asked`}`)
        note(`queue_size(): ${yield* world.queue_size()}`)
        // /listq anyway, to compare
        try {
            const reply = yield* citadel.say("/listq", world.QUEUE_LINE)
            note(`/listq: ${JSON.stringify(reply)}`)
        } catch (e) {
            note(`/listq: no answer (${e.message})`)
        }
        logger.info("[debug] copied to the clipboard")
    })
}

/** Chops the dark oak whose 2x2 lies east and south of where it stands, times it, replants. */
function dark_oak() {
    const axe = item.tools.axe
    const state = {}
    return new SequenceNode(
        new move.Here(),
        new ActionNode(() => { state.started = runner.time() }),
        tasks.chop_dark_oak(axe, { trunk: [EAST, SOUTH] }),
        new ActionNode(() => logger.info(`[debug] dark oak mined in ${logger.seconds_since(state.started)}`)),
        // then the saplings in the 2x2, from its corner (where the chop ends)
        tasks.plant_square(item("dark_oak_sapling"), [EAST, SOUTH]),
    )
}
