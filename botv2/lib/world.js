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

module.exports = {
    current_world,
    LoggedIn,
    Join,
    StayJoined,
}
