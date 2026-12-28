// Azora's bot, by borito185. Runs any Azoran farm. See /bot help
const API = "https://azora-api.spicon.dev"

const { Files, Paths } = java.nio.file
const path = p => Paths.get(p).toAbsolutePath()
const setting = dir => { try { return JSON.parse(String(Files.readString(path(`config/jsMacros/${dir}/config.json`)))).values.version } catch {} }
const version = setting(".azora") ?? setting("azora_data")

const here = path(context.getCtx().getFile().getParent())
const updater = path("config/jsMacros/.azora/updater.js")
const old = path("config/jsMacros/cache/azora/main.js")

function update_from_source(url) {
    const connection = new java.net.URL(url).openConnection()
    connection.setConnectTimeout(5000)
    connection.setReadTimeout(5000)
    connection.setRequestProperty("User-Agent", "azora-macros")
    const code = String(new java.util.Scanner(connection.getInputStream(), "UTF-8").useDelimiter("\\A").next())
    if (!code.trim().endsWith("// end of updater")) throw Error("incomplete answer")
    Files.createDirectories(updater.getParent())
    Files.writeString(updater, code)
    require(`${updater}`).update(API)
}

function start() {
    const running = GlobalVars.getBoolean("running:azora_bot")
    // one press at a time
    const locks = java.lang.System.getProperties(), since = locks.putIfAbsent("azora", Date.now())
    if (since) {
        if (Date.now() - since > 120000) locks.remove("azora")
        return Chat.log("[azora] Still updating...")
    }
    try {
        if (!running) update_from_source(API + "/v1/updater.js")
    } catch (e) {
        Chat.log(`§e[azora] Couldn't update: ${e.message}`)
    } finally {
        locks.remove("azora")
    }
    if (Files.exists(updater)) require(`${updater}`).start(running)
    else if (Files.exists(old)) require(`${old}`)
}

if (version === "debug" && Files.exists(here.resolve("core/update_run.js"))) require(`${here.resolve("main.js")}`)
else start()
