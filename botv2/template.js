module.exports = class MyStep extends StepBase {
    timeout = 60 * 5

    constructor() {
        super()
        // setup
    }

    *run() {
        // this.state.sneak = true                       held until this step ends
        // yield                                         wait for the next loop (~1 ms)
        // yield* StepBase.wait_until(() => ...)         wait for a condition
        // const result = yield new OtherStep()          run a child step
    }

    *reset() {
        // get back to where run() can start again
    }

    on_error(e) {
        // if (e instanceof MissingItems) return new Restock(e.missing)   side-quest, then retry
        // if (e instanceof Timeout) return true                          retry
        return undefined // pass it up
    }
}
