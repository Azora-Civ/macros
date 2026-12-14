const CIVMC = "Play.CivMC.net"

function current_world() {
    return World.getWorldIdentifier()
}

/** Whether the player is in a world, and on `server` if one is given. */
function is_joined(server = null) {
    return World.isWorldLoaded() && (server == null || World.getWorldIdentifier() === server)
}

class LoggedIn extends ConditionNode {
    constructor(server = null) {
        super(() => is_joined(server))
    }
}

/**
 * Connects to `server` until joined: right away, then at most once every `delay` ms.
 * Never fails on its own; it keeps trying until joined or halted.
 */
class Join extends ActionNode {
    /** Kept across runs, so a quick re-kick still waits out the delay before the next attempt. */
    last_attempt = -Infinity

    constructor(server = CIVMC, delay = 60_000) {
        super()
        this.server = server
        this.delay = delay
    }

    *run() {
        while (!is_joined(this.server)) {
            if (Time.time() - this.last_attempt >= this.delay) {
                this.last_attempt = Time.time()
                Client.connect(this.server)
            }
            yield
        }
    }
}

/**
 * SUCCESS when joined to `server`; otherwise RUNNING while it rejoins (see Join).
 * Put it first in a ReactiveSequenceNode so everything after it pauses while disconnected.
 */
class StayJoined extends SelectorNode {
    constructor(server = CIVMC, delay = 60_000) {
        super(new LoggedIn(server), new Join(server, delay))
    }
}

/** How long CivMC's /logout takes before it's safe to disconnect. */
const LOGOUT_MS = 10_500

/**
 * Leaves the server safely: on CivMC with /logout, waiting out its timer (no keys are held
 * meanwhile, which would cancel it), then disconnects. Succeeds right away when not joined.
 */
class Leave extends ActionNode {
    *run() {
        if (!World.isWorldLoaded()) return

        if (current_world() === CIVMC) {
            Chat.say("/logout")
            const until = Time.time() + LOGOUT_MS
            while (Time.time() < until && World.isWorldLoaded()) yield
        }

        if (World.isWorldLoaded()) Client.disconnect()
    }
}

/**
 * For bad states the bot can't fix by itself, but you can: pings you with `reason`, logs out
 * (unless logout is false), and pauses the runner. When you resume, it succeeds, and the tree
 * carries on from here (a StayJoined higher up rejoins if needed).
 *
 *   new SelectorNode(job, new world.AskForHelp("Stuck at the farm"))
 *   new world.AskForHelp(() => help.describe("Oak farm"), { logout: false })
 *
 * reason and logout may be functions, called when it starts.
 */
class AskForHelp extends ActionNode {
    constructor(reason, { logout = true } = {}) {
        super()
        this.reason = reason
        this.logout = logout
    }

    *run() {
        logger.alert(resolve(this.reason))

        if (resolve(this.logout)) yield* new Leave().run()

        runner.pause(true)
        yield // the next tick comes after you resume
        logger.info("§a[bot] resumed")
    }
}

module.exports = {
    CIVMC,
    current_world,
    LoggedIn,
    Join,
    StayJoined,
    Leave,
    AskForHelp,
}
