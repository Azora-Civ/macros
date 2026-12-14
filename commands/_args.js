/*
 * Not a command: argument helpers for commands (e.g. the build ones).
 *
 *   register(with_args) {
 *       args.chain(with_args, [args.dir("long_dir"), args.dir("short_dir"), args.int("length", 1)], 2)
 *   }
 *   run(arg) { const long = args.parse_dir(arg("long_dir")) }
 */
const DIRECTIONS = ["north", "east", "south", "west"]

module.exports = {
    /** A cardinal direction word, with suggestions. */
    dir: (name) => (b) => b.wordArg(name).suggestMatching(...DIRECTIONS),

    int: (name, min = 1, max = 256) => (b) => b.intArg(name, min, max),

    word: (name, ...suggestions) => (b) => {
        b = b.wordArg(name)
        return suggestions.length ? b.suggestMatching(...suggestions) : b
    },

    bool: (name) => (b) => b.booleanArg(name),

    /**
     * Registers every prefix of `steps` from `required` on, so the trailing arguments are optional.
     * @param {(args?: (builder: CommandBuilder) => CommandBuilder) => void} with_args
     * @param {((builder: CommandBuilder) => CommandBuilder)[]} steps
     * @param {number} required
     */
    chain(with_args, steps, required) {
        for (let n = required; n <= steps.length; n++) {
            const prefix = steps.slice(0, n)
            if (prefix.length === 0) with_args()
            else with_args(b => prefix.reduce((acc, step) => step(acc), b))
        }
    },

    /** A direction word to a yaw; throws on anything else. */
    parse_dir(value) {
        const name = String(value).toLowerCase()
        if (!DIRECTIONS.includes(name)) throw new Error(`'${value}' isn't a direction: use ${DIRECTIONS.join(", ")}`)
        return direction[name.toUpperCase()]
    },

    /** Two direction words that must be at right angles; throws otherwise. */
    parse_dirs(a, b) {
        const first = module.exports.parse_dir(a)
        const second = module.exports.parse_dir(b)
        if (Math.abs(direction.delta(first, second)) !== 90) throw new Error("the two directions must be at right angles (e.g. north and west)")
        return [first, second]
    },
}
