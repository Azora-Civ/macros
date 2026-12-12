module.exports = class MyTask extends Task {
    constructor() {
        super()
        // setup
    }

    *run() {
        // yield                                  wait 1 ms
        // yield* Task.wait_until(() => ...)      wait for a condition
        // const result = yield new OtherTask()   run a subtask
        // yield new BotError("...")              go to on_error; can continue after this line
        // this.state.my_var = 1                  undone when this task ends
        // this.checks.my_check = () => ...       return an error when something's wrong; removed when this task ends
        // this.checks.slow_check = Task.every(500, () => ...)   only runs once per 500 ms
        // this.checks.other_check = null        turn off a parent's check while this task runs
    }

    *on_error(e) {
        // e.check is the name of the check that failed, if one did (it's off while handling)
        // fix it, then:
        //   return          continue after the `yield error` (or after the step a check failed on)
        //   return false    restart run() from the start
        //   throw e         let the parent's on_error deal with it (the default)
        throw e
    }
}
