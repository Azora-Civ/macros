/*
 * Shared argument helpers for the /bot build ... commands.
 * Not a command itself: command_service.js only loads the files it lists.
 */

const DIRECTIONS = ["north", "east", "south", "west"]

module.exports = {
    /** Argument step: a cardinal direction word with suggestions */
    dir(name) {
        return b => b.wordArg(name).suggestMatching(...DIRECTIONS)
    },

    int(name, min = 1, max = 256) {
        return b => b.intArg(name, min, max)
    },

    word(name, ...suggestions) {
        return b => {
            b = b.wordArg(name)
            return suggestions.length ? b.suggestMatching(...suggestions) : b
        }
    },

    bool(name) {
        return b => b.booleanArg(name)
    },

    /**
     * Registers every prefix of `steps` from `required` args onwards, so the trailing args are optional.
     * @param {(callback?: (builder: CommandBuilder) => CommandBuilder) => any} with_args
     * @param {((builder: CommandBuilder) => CommandBuilder)[]} steps
     * @param {number} required how many of the steps are required
     */
    chain(with_args, steps, required) {
        for (let n = required; n <= steps.length; n++) {
            const prefix = steps.slice(0, n)
            if (prefix.length === 0) with_args()
            else with_args(b => prefix.reduce((acc, step) => step(acc), b))
        }
    },

    /** Parses a direction word into a bot.dir yaw; throws on an invalid value. */
    parse_dir(value) {
        const name = String(value).toLowerCase()
        if (!DIRECTIONS.includes(name)) {
            throw new Error(`Invalid direction '${value}', use one of: ${DIRECTIONS.join(", ")}`)
        }
        return bot.dir[name.toUpperCase()]
    },

    /** Throws if the two directions are not perpendicular. */
    assert_perpendicular(a, b) {
        if (Math.abs(bot.dir.delta(a, b)) !== 90) {
            throw new Error("The two directions must be perpendicular (e.g. north and west)")
        }
    },
}
