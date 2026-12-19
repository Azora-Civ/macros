/*
 * /bot config                  list the variables
 * /bot config <name>           show one, with what it does
 * /bot config <name> <value>   set it
 * /bot config reset            reset all to their defaults
 *
 * Variables are defined in core/config.js.
 */
module.exports = {
    help: "View and set persistent settings. /bot config lists them, /bot config <name> shows one, "
        + "/bot config <name> <value> sets it, /bot config reset resets all.",

    /** @param {(args?: (builder: CommandBuilder) => CommandBuilder) => void} with_args */
    register(with_args) {
        const name = b => {
            b = b.wordArg("name")
            const names = [...config.names(), "reset"]
            return b.suggestMatching(...names)
        }
        const value = b => b.greedyStringArg("value")
            .suggest(JavaWrapper.methodToJava((ctx, suggestions) => {
                try {
                    const def = config.definition(String(ctx.getArg("name")))
                    if (def.type === "boolean") suggestions.suggest("true").suggest("false")
                    else suggestions.suggest(String(def.default))
                } catch { /* unknown name: nothing to suggest */ }
            }))

        with_args()
        with_args(name)
        with_args(b => value(name(b)))
    },

    run(arg) {
        const name = arg("name")
        const value = arg("value")

        if (name === null) {
            const names = config.names()
            Chat.log(`[config] ${names.length ? names.join(", ") : "(none defined)"}. `
                + "Use /bot config <name> to see one.")
            return
        }
        if (name === "reset" && value === null) {
            config.reset()
            Chat.log("[config] All variables reset to their defaults.")
            return
        }
        if (value !== null) config.set_from_text(String(name), String(value))

        const def = config.definition(String(name))
        Chat.log(`[config] ${def.name}: ${config.format(config.get(def.name))} `
            + `(${def.choices ? def.choices.join(" / ") : def.type}, default ${config.format(def.default)}). ${def.description}`)
    },
}
