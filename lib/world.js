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
/** Keys that mean you're at the keyboard: pressing one while it logs out cancels the logout. */
const PLAYER_KEYS = [FORWARD, BACKWARD, LEFT, RIGHT, JUMP, SNEAK]
/** At the start of a logout, keys the bot itself still held are being let go: not you. */
const RELEASE_MS = 250

/**
 * Leaves the server safely: on CivMC with /logout, waiting out its timer (no keys are held
 * meanwhile, which would cancel it), then disconnects. Succeeds right away when not joined.
 * When you press a movement key (WASD, jump, sneak) meanwhile, you're there: it doesn't
 * disconnect (moving cancels CivMC's /logout anyway) and succeeds, staying logged in.
 */
class Leave extends ActionNode {
    *run() {
        if (!World.isWorldLoaded()) return

        if (current_world() === CIVMC) {
            Chat.say("/logout")
            const start = Time.time()
            while (Time.time() < start + LOGOUT_MS && World.isWorldLoaded()) {
                if (Time.time() >= start + RELEASE_MS && PLAYER_KEYS.some(key => input.is_down(key))) {
                    logger.info("§e[bot] Logout cancelled: you pressed a key")
                    return
                }
                yield
            }
        }

        if (World.isWorldLoaded()) Client.disconnect()
    }
}

/** At most this many lines of a stack trace on the HUD. */
const HUD_STACK_LINES = 10

/**
 * The HUD lines for a pause because of `reason`: the reason, and with the debug setting on the
 * stack trace of the last failure (paths shortened to the bot's own files).
 */
function pause_text(reason) {
    const text = [`§c${reason}`]
    const stack = config.get("debug") ? help.stack() : null
    if (stack) {
        const lines = String(stack).split("\n")
            .map(line => line.trim().replace(/[A-Za-z]:[\\/][^()\s]*?[\\/]azora[\\/]/g, ""))
            .filter(line => line.length > 0)
        text.push(...lines.slice(0, HUD_STACK_LINES).map(line => `§7${line}`))
    }
    return text.join("\n")
}

/**
 * For bad states the bot can't fix by itself, but you can: pings you with `reason`, logs out
 * (unless logout is false), and pauses the runner, showing the reason on the HUD (with the
 * debug setting on, also the stack trace of the last failure). When you resume, it succeeds,
 * and the tree carries on from here (a StayJoined higher up rejoins if needed).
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
        const reason = resolve(this.reason)
        logger.alert(reason)

        if (resolve(this.logout)) yield* new Leave().run()

        ui.pause_note(pause_text(reason))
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
