/*
 * Base class for steps. See runner.js for how they are run.
 */
class StepBase {
    /** Seconds per attempt, undefined for no timeout. */
    timeout = undefined
    /** Attempts before an error is passed on to the parent step. */
    max_attempts = 3
    /** The runner's StateStack; set when the step starts. Changes are undone when it ends. */
    state = null

    get name() {
        return this.constructor.name
    }

    *run() {}

    /** Runs before a retry: get back to where run() can start again. */
    *reset() {}

    /** Return true to retry, a step to run it first and then retry, or nothing to pass the error up. */
    on_error(e) {
        return undefined
    }
}

/** Waits until `condition()` is true, checking every loop. Use with yield*. */
StepBase.wait_until = function* (condition) {
    while (!condition()) yield
}

/** Waits `ms` milliseconds. Use with yield*. */
StepBase.wait = function* (ms) {
    const until = Time.time() + ms
    while (Time.time() < until) yield
}

module.exports = StepBase
