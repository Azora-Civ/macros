const CIVMC = "Play.CivMC.net"

function current_world() {
    return World.getWorldIdentifier()
}

/**
 * Whether the bot is on CivMC (elsewhere, e.g. for testing, CivMC's plugins aren't there): its tab
 * list header counts the players on "main". Not by address: several lead to it.
 */
function on_civmc() {
    return server_counts().main !== undefined
}

/** The ping ping_ms gives when the server's tab list has none for the player (ms). */
const DEFAULT_PING_MS = 100

/** How long ping_ms keeps a value (the server updates it about every 30 s). */
const PING_KEEP_MS = 5000
let ping_cache = { ms: DEFAULT_PING_MS, at: -Infinity }

/**
 * The player's round trip to the server in ms, as the tab list shows it (the server measures it
 * and sends it; not a world read). DEFAULT_PING_MS when it isn't there (e.g. single player).
 */
function ping_ms() {
    const now = Time.time()
    if (now - ping_cache.at < PING_KEEP_MS) return ping_cache.ms
    ping_cache = { ms: read_ping(), at: now }
    return ping_cache.ms
}

function read_ping() {
    const uuid = String(Player.getPlayer()?.getUUID() ?? "")
    for (const entry of World.getPlayers() ?? []) {
        if (String(entry.getUUID()) === uuid) {
            const ping = entry.getPing()
            return ping > 0 ? ping : DEFAULT_PING_MS
        }
    }
    return DEFAULT_PING_MS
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

/** How far from the world's center (x and z) the queue keeps you: after rejoining, it waits until out. */
const QUEUE_RADIUS = 200

/** Whether the player is within QUEUE_RADIUS of the world's center (0, 0), height ignored. */
function in_queue_area() {
    return vec.player().flat().length() <= QUEUE_RADIUS
}

/**
 * The "main: <n> queued" line of /listq, anywhere in a message (it may come with other lines,
 * or with a prefix).
 */
const QUEUE_LINE = /\bmain:\s*(\d+)\s+queued/i

/** Below this many players on main CivMC has no queue: /listq isn't asked. */
const QUEUE_MIN_PLAYERS = 130

/**
 * How many times /listq is asked, and how long apart: right after another chat message (e.g. the
 * alert when a farm fails) the server takes it as an unknown command (tested 2026-12-20).
 */
const QUEUE_TRIES = 3
const QUEUE_RETRY_MS = 1000

/** One "<server>: <count>" of the tab list's header (CivMC: "main: 120 pvp: 3 zorweth: 5"). */
const SERVER_COUNT = /([a-z][\w-]*):\s*(\d+)/gi

/**
 * The player counts per server in the tab list's header, by name in lower case (CivMC:
 * { main: 120, pvp: 3, zorweth: 5 }); empty when there's no header or none in it.
 */
function server_counts() {
    const text = (World.getTabListHeader()?.getString() ?? "").replace(/§./g, "")
    const counts = {}
    for (const [, name, count] of text.matchAll(SERVER_COUNT)) counts[name.toLowerCase()] = Number(count)
    return counts
}

/**
 * How many players are on main: the tab list header's "main: <n>", or when it has none the tab
 * list's entries (0 when there's none).
 */
function player_count() {
    return server_counts().main ?? World.getPlayers()?.size() ?? 0
}

/**
 * How many are queued for CivMC's main server (/listq: "main: <n> queued"), or null when no
 * answer came after QUEUE_TRIES (said in chat, with why). With fewer than QUEUE_MIN_PLAYERS
 * online there's no queue: 0, without asking. Use with yield*.
 */
function* queue_size() {
    const players = player_count()
    if (players < QUEUE_MIN_PLAYERS) return 0
    for (let tries = 1; ; tries++) {
        try {
            const reply = yield* citadel.say("/listq", QUEUE_LINE)
            return Number(QUEUE_LINE.exec(reply)[1])
        } catch (e) {
            if (tries >= QUEUE_TRIES) {
                logger.info(`§e[bot] /listq failed ${tries} times (${players} on main, joined: ${World.isWorldLoaded()}): ${e.message}`)
                return null
            }
            yield* wait.ms(QUEUE_RETRY_MS)
        }
    }
}

/**
 * Connects to `server` until joined: right away, then at most once every `delay` ms.
 * After it connected, it waits until the player is out of the queue: no longer within
 * QUEUE_RADIUS of the world's center. Never fails on its own; it keeps trying until joined or
 * halted.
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
        let connected = false
        while (!is_joined(this.server) || (connected && in_queue_area())) {
            if (!is_joined(this.server)) {
                if (Time.time() - this.last_attempt >= this.delay) {
                    this.last_attempt = Time.time()
                    Client.connect(this.server)
                    connected = true
                }
            } else {
                ui.line("§7In the queue: waiting to get out of spawn")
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

/** How long CivMC's /logout takes before it's safe to disconnect (other servers get the same wait). */
const LOGOUT_MS = 10_500
/** How long after /logout Leave calls `before`: late, but the server disconnects at about 10 s. */
const BEFORE_LEAVE_MS = 9000
/** Keys that mean you're at the keyboard: pressing one while it logs out cancels the logout. */
const PLAYER_KEYS = [FORWARD, BACKWARD, LEFT, RIGHT, JUMP, SNEAK]
/** At the start of a logout, keys the bot itself still held are being let go: not you. */
const RELEASE_MS = 250

/**
 * Leaves the server: on CivMC with /logout, waiting out its timer (no keys are held meanwhile,
 * which would cancel it), then disconnects if still joined. Elsewhere it waits as long without
 * /logout, so you can stop it there too. Succeeds right away when not joined.
 *
 * Config prevent_logout may keep it logged in (it succeeds, saying why):
 *   always      never leaves
 *   when_safe   leaves only when `safe` is false (an emergency, e.g. low health)
 *   when_queue  when `safe`, asks /listq first and stays when anyone is queued for main
 *   never       leaves
 * `safe` (default true; a value or a function) is false for an emergency: then only always stays.
 *
 * When you press a movement key (WASD, jump, sneak) meanwhile, you're there: it doesn't
 * disconnect (moving cancels CivMC's /logout anyway) and succeeds, staying logged in. The same
 * when you pause meanwhile. (Only moving stops the server's own timer.)
 *
 * `before` is called just before it disconnects, unless you stopped it by then or it stays.
 * `interrupted` (on the node) says whether you stopped it.
 *
 *   new world.Leave()
 *   new world.Leave({ safe: false })
 */
class Leave extends ActionNode {
    interrupted = false

    /** @param {{ safe?: boolean | (() => boolean), before?: () => void }} [options] */
    constructor({ safe = true, before = () => {} } = {}) {
        super()
        this.safe = safe
        this.before = before
    }

    *run() {
        this.interrupted = false
        if (!World.isWorldLoaded()) return
        const pauses = runner.pauses
        /** Paused since it started: you're there. By the clock the wait would be over right after resuming. */
        const paused = () => {
            if (runner.pauses === pauses) return false
            logger.info("§e[bot] Logout cancelled: you paused")
            this.interrupted = true
            return true
        }
        const leaves = yield* this.may_leave()
        if (paused() || !leaves) return
        let called = false

        if (on_civmc()) Chat.say("/logout")
        else logger.info(`§e[bot] Logging out in 10 s: press a movement key to cancel`)
        const start = Time.time()
        while (Time.time() < start + LOGOUT_MS && World.isWorldLoaded()) {
            if (Time.time() >= start + RELEASE_MS && PLAYER_KEYS.some(key => input.is_down(key))) {
                logger.info("§e[bot] Logout cancelled: you pressed a key")
                this.interrupted = true
                return
            }
            if (!called && Time.time() >= start + BEFORE_LEAVE_MS) {
                called = true
                this.before()
            }
            yield
            if (paused()) return
        }

        if (!World.isWorldLoaded()) return
        if (!called) this.before()
        Client.disconnect()
    }

    /** Whether prevent_logout lets it leave; when not, it says why. */
    *may_leave() {
        const prevent = config.get("prevent_logout")
        const stay = (why) => {
            logger.info(`§e[bot] Staying logged in: ${why}`)
            return false
        }
        if (prevent === "always") return stay("prevent_logout always")
        if (!resolve(this.safe)) return true
        if (prevent === "when_safe") return stay("not an emergency (prevent_logout when_safe)")
        if (prevent === "when_queue" && on_civmc()) {
            const queued = yield* queue_size()
            if (queued > 0) return stay(`${queued} queued for main (prevent_logout when_queue)`)
        }
        return true
    }
}

/**
 * For bad states the bot can't fix by itself, but you can: plays an error sound, logs out
 * (unless logout is false), and pauses the runner, showing `reason` on the HUD all the while. The ping goes out just before it disconnects, or when it stays logged in by itself (logout
 * false, prevent_logout); not when you stop the logout (a movement key, a pause): you're there. When you
 * resume, it succeeds, and the tree carries on from here (a StayJoined higher up rejoins if
 * needed). When you pause it during the logout, that's the pause: it stays logged in, and
 * resuming goes on right away.
 *
 *   new SelectorNode(job, new world.AskForHelp("Stuck at the farm"))
 *   new world.AskForHelp(() => help.describe("Oak farm"), { logout: false })
 *
 * reason and logout may be functions, called when it starts.
 */
class AskForHelp extends ActionNode {
    constructor(reason, { logout = true, safe = true } = {}) {
        super()
        this.reason = reason
        this.logout = logout
        this.safe = safe
    }

    *run() {
        const reason = resolve(this.reason)
        const pauses = runner.pauses
        /** Shows the reason on the HUD while `child` runs. */
        const shown = (child) => new ui.Line(`§c${reason}`, child)
        yield* run_node(shown(new logger.ErrorSound()))
        if (runner.pauses !== pauses) return // you paused it meanwhile, and resumed

        let pinged = false
        const ping = () => {
            pinged = true
            logger.ping(reason)
        }
        const leave = new Leave({ safe: this.safe, before: ping })
        if (resolve(this.logout)) yield* run_node(shown(leave))
        if (runner.pauses !== pauses) return // (as above)
        if (!pinged && !leave.interrupted && World.isWorldLoaded()) ping() // it stays logged in

        ui.pause_note(`§c${reason}`)
        runner.pause(true)
        yield // the next tick comes after you resume
    }
}

module.exports = {
    CIVMC,
    current_world,
    on_civmc,
    ping_ms,
    in_queue_area,
    queue_size,
    server_counts,
    player_count,
    QUEUE_LINE,
    QUEUE_MIN_PLAYERS,
    LoggedIn,
    Join,
    StayJoined,
    Leave,
    AskForHelp,
}
