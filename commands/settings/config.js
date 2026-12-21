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
                    const options = def.choices ?? (def.type === "boolean" ? [true, false] : [def.default])
                    const typed = suggestions.getRemainingLowerCase()
                    for (const option of options.map(String))
                        if (option.toLowerCase().startsWith(typed)) suggestions.suggest(option)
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

        show(config.definition(String(name)), value !== null)
    },
}

/**
 * One variable, a line each: its value, what it does, then its choices (the current one marked,
 * with what each does) or its type and default.
 */
function show(def, changed) {
    const value = config.get(def.name)
    const is_default = value === def.default
    Chat.log(`§6[config] §e${def.name}§7 ${changed ? "set to" : "is"} §f${config.format(value)}`
        + (is_default ? " §8(default)" : ""))
    if (def.description) Chat.log(`§7  ${def.description}`)
    if (def.choices) {
        for (const choice of def.choices) {
            const current = choice === value
            const help = def.choice_help?.[choice]
            Chat.log(`${current ? "§a  ▶ " : "§7    "}${current ? "§a" : "§f"}${choice}`
                + (help ? `§7: ${help}` : "")
                + (choice === def.default ? " §8(default)" : ""))
        }
    } else {
        Chat.log(`§8  ${def.type}, default ${config.format(def.default)}`)
    }
    if (!changed) Chat.log(`§8  Set with /bot config ${def.name} <value>`)
}
