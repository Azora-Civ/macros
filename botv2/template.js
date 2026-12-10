module.exports = {
    /**
     * Seconds to timeout, undefined for no timeout
     */
    timeout: undefined,
    run: function () {
        // do your checks, maybe throw
        // magic
    },
    reset: function () {
        // if currently in this state or at end, reset to start of state as much as possible
    },
    on_error: function (e) {
        switch (e) {
            default:
                // todo: warn & logout
                break;
        }
    }
}