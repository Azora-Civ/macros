/*
 * Info: This is Azora's JsMacros script that runs any Azoran farm (and more).
 * Source: https://github.com/Azora-Civ/macros
 * Author(s): borito185
 *
 * This file updates itself to the latest version (with the version setting on beta or debug:
 * the latest beta, newer and less tested). On debug, a dev checkout (this file next to the
 * bot's own files) runs as-is instead. Settings are set in-game: see /bot help config.
 */

try {
    update_from_source("Azora-Civ/macros")
} catch (e) {
    // offline, GitHub down, or its limit of requests reached: run the version already installed
    Chat.log(`§e[azora] Couldn't check for updates (${e.message}), running the installed version.`)
}
start("main.js")


/** A dev checkout: this file sits next to the bot's own files. */
function is_dev_checkout() {
    const self = context.getCtx().getFile().toPath()
    return ["main.js", "core/update_run.js"].every(f => self.resolveSibling(f).toFile().exists())
}

/** Run the local files as-is (version debug in a dev checkout); otherwise the installed release. */
function uses_local() {
    return is_dev_checkout() && chosen_version() === "debug"
}

function get_path() {
    const Paths = Java.type("java.nio.file.Paths");
    return uses_local()
        ? context.getCtx().getFile().toPath().toAbsolutePath().getParent().normalize()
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

function read_json(stream) {
    return JSON.parse(new java.util.Scanner(stream).useDelimiter("\\A").next())
}

/**
 * The version setting: release, beta or debug (read directly, the bot isn't loaded yet).
 * DEFAULT must match the default in core/config.js.
 */
function chosen_version() {
    const DEFAULT = "release"
    const Paths = Java.type("java.nio.file.Paths");
    try {
        const text = read(Paths.get("config", "jsMacros", "azora_data", "config.json").toAbsolutePath())
        const version = text && JSON.parse(text).values?.version
        return ["release", "beta", "debug"].includes(version) ? version : DEFAULT
    } catch (e) {
        return DEFAULT
    }
}

/** Whether the user chose beta versions (the version setting beta or debug). */
function wants_beta() {
    return chosen_version() !== "release"
}

/** "v1.3.0-beta.2" -> [1, 3, 0, 2]; a release (no -beta.N) sorts after its betas: [1, 3, 0, Infinity]. */
function version_of(tag) {
    const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-[a-z]+\.(\d+))?/.exec(tag)
    if (!m) return [-1, -1, -1, -1]
    return [+m[1], +m[2], +m[3], m[4] === undefined ? Infinity : +m[4]]
}

function compare_versions(a, b) {
    const va = version_of(a), vb = version_of(b)
    for (let i = 0; i < va.length; i++) if (va[i] !== vb[i]) return va[i] < vb[i] ? -1 : 1
    return 0
}

/**
 * The release to install: the latest one, or with beta, the highest version of all, betas
 * included (by version, not date: a hotfix release of an older version doesn't take a beta away).
 */
function pick_release(repo) {
    if (!wants_beta()) return read_json(open(`https://api.github.com/repos/${repo}/releases/latest`))
    const releases = read_json(open(`https://api.github.com/repos/${repo}/releases?per_page=30`))
        .filter(r => !r.draft)
        .sort((a, b) => compare_versions(b.tag_name, a.tag_name))
    if (releases.length === 0) throw new Error("no releases found")
    return releases[0]
}

function update_from_source(repo) {
    if (uses_local()) return

    // Don't replace the files of a bot that is running from them (this press will pause or stop it).
    // Key must match RUNNING_KEY in core/signals.js.
    if (GlobalVars.getBoolean("running:azora_bot")) return

    const Files = Java.type("java.nio.file.Files");

    const release = pick_release(repo)

    // compare latest with local version
    const dir = get_path()
    const version = dir.resolve("version.txt")
    if (read(version)?.trim() === release.tag_name)
        return
    Chat.log(`[azora] Updating to ${release.tag_name}${release.prerelease ? " (beta)" : ""}...`)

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
