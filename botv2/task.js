/*
 * Base class for tasks. See bot.js for how they are run.
 */
module.exports = class Task {
    get name() {
        return this.constructor.name
    }

    /** The running bot's StateStack; changes made in run() are undone when this task ends. */
    get state() {
        return bot.context.state
    }

    /** The running bot's checks; `this.checks.name = fn` adds one until this task ends, `= null` turns one off. */
    get checks() {
        return bot.context.checks
    }

    *run() {}

    /** Default: let the parent task deal with it. */
    *on_error(e) {
        throw e
    }

    /**
     * Wrap a check so it only really runs once every `ms` milliseconds; in between it reports fine.
     *   this.checks.has_axe = Task.every(500, () => ...)
     */
    static every(ms, check) {
        let next = 0
        return () => {
            const now = Time.time()
            if (now < next) return
            next = now + ms
            return check()
        }
    }

    /** Wait until `condition()` is true, checking every ms. Use with yield*. */
    static *wait_until(condition) {
        while (!condition()) yield
    }

    /** Wait `ms` milliseconds. Use with yield*. */
    static *wait(ms) {
        const until = Time.time() + ms
        while (Time.time() < until) yield
    }
}
