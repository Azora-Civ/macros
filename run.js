// Azora's bot, by borito185: https://github.com/Azora-Civ/macros
// Runs any Azoran farm. See /bot help
const { Files, Paths } = java.nio.file
const path = p => Paths.get(p).toAbsolutePath().normalize()
const read = p => Files.exists(p) ? String(Files.readString(p)) : ""
const open = u => new java.net.URL(u).openStream()
const json = u => JSON.parse(new java.util.Scanner(open(u)).useDelimiter("\\A").next())
const remove = f => { f.listFiles()?.forEach(remove); f.delete() }
const rank = t => t.replace(/\d+/g, n => n.padStart(9, "0")) + (t.includes("-") ? "" : "~")

let version, dir = path(context.getCtx().getFile().getParent())
try { version = JSON.parse(read(path("config/jsMacros/azora_data/config.json"))).values.version } catch {}
const dev = version === "debug" && Files.exists(dir.resolve("core/update_run.js"))
if (!dev) dir = path("config/jsMacros/cache/azora")

function update_from_source(url) {
    const { tag_name: tag, assets } = /beta|debug/.test(version)
        ? json(url).sort((a, b) => rank(a.tag_name) < rank(b.tag_name) ? 1 : -1)[0]
        : json(url + "/latest")
    if (read(dir.resolve("version.txt")).trim() === tag) return
    Chat.log(`[azora] Updating to ${tag}...`)
    const zip = open(assets.find(a => a.name === "bot.zip").browser_download_url).readAllBytes()
    remove(dir.toFile())
    const files = new java.util.zip.ZipInputStream(new java.io.ByteArrayInputStream(zip))
    for (let f; f = files.getNextEntry();) {
        const to = dir.resolve(f.getName()).normalize()
        if (f.isDirectory() || !to.startsWith(dir)) continue
        Files.createDirectories(to.getParent())
        Files.copy(files, to)
    }
    Files.writeString(dir.resolve("version.txt"), tag)
}

try {
    if (!dev && !GlobalVars.getBoolean("running:azora_bot"))
        update_from_source("https://api.github.com/repos/Azora-Civ/macros/releases")
} catch (e) { Chat.log(`§e[azora] Couldn't update: ${e.message}`) }
require(`${dir.resolve("main.js")}`)
