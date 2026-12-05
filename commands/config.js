/*
 * /bot config reset
 * /bot config <name>
 * /bot config <name> <value>
 * /bot help config [name]
 *
 * Not a regular command module (see template.js): these run synchronously and have several
 * sub-branches, so command_service.js calls this with its `builder` instead.
 * Variables are defined in ../config.js.
 */
const config = require("../lib/config.js")

/**
 * @param {(name: string) => CommandBuilder} builder returns the root builder positioned at /bot <name>
 */
module.exports = function register(builder) {
    const handle = fn => JavaWrapper.methodToJava(ctx => {
        try {
            fn(ctx)
        } catch (e) {
            Chat.log(`[config] ${e.message}`)
        }
    })

    const with_names = b => {
        const names = config.names()
        return names.length ? b.suggestMatching(...names) : b
    }

    const show = name => {
        const def = config.definition(name)
        Chat.log(`${name}: ${config.format(config.get(name))} (default: ${config.format(def.default)})`)
    }

    builder("config reset")
        .executes(handle(() => {
            config.reset()
            Chat.log("[config] All variables reset to their defaults.")
        }))
        .or(1)

    with_names(builder("config").wordArg("name"))
        .executes(handle(ctx => show(String(ctx.getArg("name")))))
        .greedyStringArg("value")
        .suggest(JavaWrapper.methodToJava((ctx, suggestions) => {
            try {
                const def = config.definition(String(ctx.getArg("name")))
                if (def.type === "boolean") suggestions.suggest("true").suggest("false")
                else suggestions.suggest(String(def.default))
            } catch { /* unknown name: nothing to suggest */ }
        }))
        .executes(handle(ctx => {
            const name = String(ctx.getArg("name"))
            config.set_from_text(name, String(ctx.getArg("value")))
            show(name)
        }))
        .or(1)

    builder("help config")
        .executes(handle(() => {
            const names = config.names()
            Chat.log("Set persistent variables with /bot config <name> <value>, view one with /bot config <name>, "
                + "reset all with /bot config reset. Use /bot help config <name> for details.")
            Chat.log(`Variables: ${names.length ? names.join(", ") : "(none defined)"}`)
        }))
        .or(1)

    with_names(builder("help config").wordArg("name"))
        .executes(handle(ctx => {
            const def = config.definition(String(ctx.getArg("name")))
            Chat.log(`${def.name} (${def.type}, default: ${config.format(def.default)}): ${def.description}`)
        }))
        .or(1)
}
