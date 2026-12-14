const config = require("./config.js")

module.exports = {
    debug(text) {
        if (debug) {
            this.info(text)
        }
    },

    info(text) {
        Chat.log(text);
    },

    alert(text) {
        if (!config.get("do_discord_pings")) return
        Chat.say("/g AzoraFarms <@!> " + text);
    },

    private_alert(text, namelayer = "AzoraFarms") {
        if (!config.get("do_discord_pings")) return
        Chat.say("/g " + namelayer + " <@!p> " + text);
    }
}

print = (obj) => {
    if (Array.isArray(obj)) {
        bot.logger.debug(`[${obj.join(", ")}]`)
        return
    }

    bot.logger.debug(obj)
}

dump = (obj, depth = 3, prepend="  ", seen = new Set(), show_name= true) => {
    if (show_name)
        print(String(obj))

    if (depth < 0 || obj == null || typeof obj !== "object") {
        print(String(obj))
        return
    }

    if (seen.has(obj)) {
        print("[Circular]")
        return
    }

    seen.add(obj)

    for (const [key, value] of Object.entries(obj).slice(0, 50)) {
        print(prepend + key + ": " + (
            value && typeof value === "object" ? "[object]" : value
        ))

        if (value && typeof value === "object")
            dump(value, depth - 1, prepend+"  ", seen, false)
    }
}
