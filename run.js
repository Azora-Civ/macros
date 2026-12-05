/*
 * Info: This is Azora's JsMacros script that runs any Azoran farm (and more).
 * Source: https://github.com/Azora-Civ/macros
 * Author(s): borito185
 *
 * This file updates itself to the latest version. Only the Settings block below is kept as you set it.
 */

// ===== Settings =====
debug = true;
do_discord_pings = true; // only for registered Azorans
// ===== Settings =====

update_from_source("Azora-Civ/macros")
start("main.js")


function get_path() {
    const Paths = Java.type("java.nio.file.Paths");
    return debug
        ? Paths.get(".")
        : Paths.get("config", "jsMacros", "cache", "azora").toAbsolutePath().normalize()
}

function start(loc) {
    return require(get_path().resolve(loc).toString())
}

function read(path) {
    const Files = Java.type("java.nio.file.Files");
    return path.toFile().exists() ? Files.readString(path) : null
}

function remove_old(file) {
    if (file.isDirectory())
        file.listFiles()?.forEach(remove_old)
    file.delete()
}

function open(url) {
    const URL = Java.type("java.net.URL");
    const connection = new URL(url).openConnection()
    connection.setRequestProperty("User-Agent", "JsMacros")
    return connection.getInputStream()
}

function download(url) {
    const Files = Java.type("java.nio.file.Files");
    const StandardCopyOption = Java.type("java.nio.file.StandardCopyOption");

    const file = Files.createTempFile("azora-bot", ".zip")
    const input = open(url)
    try {
        Files.copy(input, file, StandardCopyOption.REPLACE_EXISTING)
    } finally {
        input.close()
    }
    return file
}

/** Unpacks zip into dir. strip_root drops the top folder that GitHub's source zips wrap everything in. */
function unpack(zip, dir, strip_root) {
    const Files = Java.type("java.nio.file.Files");
    const StandardCopyOption = Java.type("java.nio.file.StandardCopyOption");
    const ZipInputStream = Java.type("java.util.zip.ZipInputStream");

    const zis = new ZipInputStream(Files.newInputStream(zip))
    try {
        let entry
        while ((entry = zis.getNextEntry()) !== null) {
            let name = entry.getName()
            if (strip_root) name = name.substring(name.indexOf("/") + 1)
            if (!name) continue

            const out = dir.resolve(name).normalize()
            if (!out.startsWith(dir)) continue // never write outside the install folder

            if (entry.isDirectory()) {
                Files.createDirectories(out)
                continue
            }

            Files.createDirectories(out.getParent())
            Files.copy(zis, out, StandardCopyOption.REPLACE_EXISTING)
        }
    } finally {
        zis.close()
    }
}

function update_from_source(repo) {
    if (debug) return

    // Don't replace the files of a bot that is running from them (this press will pause or stop it).
    // Key must match RUNNING_KEY in lib/manage.js.
    if (GlobalVars.getBoolean("running:azora_bot")) return

    const Files = Java.type("java.nio.file.Files");

    // fetch latest release
    const release = JSON.parse(
        new java.util.Scanner(open(`https://api.github.com/repos/${repo}/releases/latest`))
            .useDelimiter("\\A")
            .next()
    )

    // compare latest with local version
    const dir = get_path()
    const version = dir.resolve("version.txt")
    if (read(version)?.trim() === release.tag_name)
        return

    // Download before removing anything, so a failed download keeps the current version.
    // Prefer the bot.zip release asset (built by the release workflow, without dev files);
    // fall back to the full source zip if the release has none or it fails to download.
    let zip = null, strip_root = false
    const asset = (release.assets ?? []).find(a => a.name === "bot.zip")
    if (asset) {
        try {
            zip = download(asset.browser_download_url)
        } catch (e) {
            Chat.log(`[azora] Could not download bot.zip (${e.message}), using the full source instead.`)
        }
    }
    if (!zip) {
        zip = download(release.zipball_url)
        strip_root = true
    }

    try {
        // replace old version with the new one
        remove_old(dir.toFile())
        Files.createDirectories(dir)
        unpack(zip, dir, strip_root)
    } finally {
        Files.deleteIfExists(zip)
    }

    // write new version identifier
    Files.writeString(version, release.tag_name)
}
