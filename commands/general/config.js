/*
 * /bot config                              list the values of the variables in the root
 * /bot config <category>                   list the values of the variables in a category
 * /bot config [category...] <name>         show one, with what it does
 * /bot config [category...] <name> <value> set it
 * /bot config [category...] reset          show what a reset would change
 * /bot config [category...] reset confirm  reset all (in the category) to their defaults
 *
 * e.g. /bot config tree do_mine false. Variables and categories are defined in core/config.js.
 */
module.exports = {
    help: "Views and sets persistent settings.",
    usage: [
        ["", "lists them"],
        ["<category>", "lists a category"],
        ["[category] <name>", "shows one"],
        ["[category] <name> <value>", "sets it"],
        ["[category] reset confirm", "resets them"],
    ],

    /** @param {(args?: (builder: CommandBuilder) => CommandBuilder) => void} with_args */
    register(with_args) {
        with_args()
        with_args(b => b.greedyStringArg("path")
            .suggest(JavaWrapper.methodToJava((ctx, suggestions) => {
                try {
                    for (const option of completions(String(suggestions.getRemaining())))
                        suggestions.suggest(option)
                } catch { /* nothing to suggest */ }
            })))
    },

    run(arg) {
        const text = String(arg("path") ?? "")
        const { category, rest } = walk(text)

        if (rest === "") {
            list(category)
            return
        }
        const [, word, value] = /^(\S+)\s*([\s\S]*)$/.exec(rest)
        if (word === "reset" && (value === "" || value === "confirm")) {
            reset(category, value === "confirm")
            return
        }
        const name = config.join(category, word)
        if (!config.has_variable(name)) {
            const known = config.category(category)
            const options = [...known.variables, ...known.categories].map(short)
            throw new Error(`Unknown config variable or category '${name}'. In ${category || "/bot config"}: ${options.join(", ") || "(none)"}`)
        }
        if (value !== "") config.set_from_text(name, value)

        show(config.definition(name), value !== "")
    },
}

/** The last part of a full name: "tree.do_mine" -> "do_mine". */
function short(name) {
    return name.slice(name.lastIndexOf(".") + 1)
}

/** Follows the leading words of `text` that name categories: the category reached, and the text after them. */
function walk(text) {
    let category = ""
    let rest = text.trim()
    for (;;) {
        const match = /^(\S+)\s*([\s\S]*)$/.exec(rest)
        if (!match || !config.category(config.join(category, match[1]))) return { category, rest }
        category = config.join(category, match[1])
        rest = match[2]
    }
}

/** Whole-argument completions of what is typed so far: the names in the category reached, or a variable's values. */
function completions(typed) {
    const words = typed.split(" ")
    const partial = words.pop().toLowerCase()
    const prefix = words.length ? `${words.join(" ")} ` : ""

    let category = ""
    let i = 0
    while (i < words.length && config.category(config.join(category, words[i])))
        category = config.join(category, words[i++])

    let options
    if (i === words.length) {
        const known = config.category(category)
        options = [...known.variables, ...known.categories].map(short).concat("reset")
    } else if (i === words.length - 1 && config.has_variable(config.join(category, words[i]))) {
        const def = config.definition(config.join(category, words[i]))
        options = (def.choices ?? (def.type === "boolean" ? [true, false] : [def.default])).map(String)
    } else {
        return []
    }
    return options.filter(o => o.toLowerCase().startsWith(partial)).map(o => prefix + o)
}

/**
 * Without `confirmed`, only lists what a reset of the category (and the categories in it) would
 * change and how to confirm it, so a reset never happens by accident. "confirm" is not suggested.
 */
function reset(category, confirmed) {
    const words = category ? ` ${category.replaceAll(".", " ")}` : ""
    const what = category ? `the variables in ${category}` : "all variables"
    if (confirmed) {
        config.reset(category)
        Chat.log(`§6[config]§7 Reset ${what} to their defaults.`)
        return
    }
    const changed = config.names()
        .filter(name => !category || name.startsWith(`${category}.`))
        .filter(name => config.get(name) !== config.definition(name).default)
    if (changed.length === 0) {
        Chat.log(`§6[config]§7 Nothing to reset: ${what} are at their defaults.`)
        return
    }
    Chat.log(`§6[config]§7 A reset would change:`)
    for (const name of changed) {
        const def = config.definition(name)
        Chat.log(`§e  ${name.slice(category ? category.length + 1 : 0).replaceAll(".", " ")}§7: `
            + `§f${config.format(config.get(name))}§7 → §f${config.format(def.default)}`)
    }
    Chat.log(`§c  To reset, type /bot config${words} reset confirm`)
}

/** The values of the variables directly in a category, a line each (not its categories). */
function list(category) {
    const known = config.category(category)
    const where = category ? ` ${category.replaceAll(".", " ")}` : ""
    if (category && known.description) Chat.log(`§6[config] §e${category}§7: ${known.description}`)
    else Chat.log(`§6[config]${category ? ` §e${category}` : ""}`)
    for (const name of known.variables)
        Chat.log(`§e  ${short(name)}§7: §f${config.format(config.get(name))}`)
    if (known.variables.length === 0) Chat.log("§7  (no variables)")
    Chat.log(`§8  See one with /bot config${where} <name>`
        + (known.categories.length ? `; more in: ${known.categories.map(short).join(", ")}` : ""))
}

/**
 * One variable, a line each: its value, what it does, then its choices (the current one marked,
 * with what each does) or its type and default.
 */
function show(def, changed) {
    const value = config.get(def.name)
    const is_default = value === def.default
    const words = def.name.replaceAll(".", " ")
    Chat.log(`§6[config] §e${words}§7 ${changed ? "set to" : "is"} §f${config.format(value)}`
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
    if (!changed) Chat.log(`§8  Set with /bot config ${words} <value>`)
}
