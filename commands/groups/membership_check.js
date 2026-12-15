/*
 * /bot membership_check   exports NameLayer memberships through the clipboard
 *
 * The clipboard holds a deflated, Base64 encoded "/search:name1 name2 ..." (a list of NameLayer
 * groups). For each group it sends /nllm <group> and collects the "<player> (<rank>)" lines the
 * server answers with. The result replaces the clipboard, encoded the same way: one
 * "group<TAB>player<TAB>rank" per line.
 */
const Deflater = Java.type("java.util.zip.Deflater")
const Inflater = Java.type("java.util.zip.Inflater")
const ByteArrayOutputStream = Java.type("java.io.ByteArrayOutputStream")
const StandardCharsets = Java.type("java.nio.charset.StandardCharsets")
const Base64 = Java.type("java.util.Base64")
const JavaString = Java.type("java.lang.String")

/** How long to wait for the answer to /nllm, and between commands (the server's cooldown). */
const RESPONSE_MS = 1200
const COOLDOWN_MS = 1000
const MEMBER = /^(\S+)\s+\(([^)]+)\)$/

function deflate(text) {
    const deflater = new Deflater(Deflater.BEST_COMPRESSION)
    deflater.setInput(new JavaString(text).getBytes(StandardCharsets.UTF_8))
    deflater.finish()
    const output = new ByteArrayOutputStream()
    const buffer = Java.to(new Array(1024).fill(0), "byte[]")
    while (!deflater.finished()) output.write(buffer, 0, deflater.deflate(buffer))
    deflater.end()
    return String(Base64.getEncoder().encodeToString(output.toByteArray()))
}

function inflate(encoded) {
    const inflater = new Inflater()
    inflater.setInput(Base64.getDecoder().decode(encoded.trim()))
    const output = new ByteArrayOutputStream()
    const buffer = Java.to(new Array(1024).fill(0), "byte[]")
    try {
        while (!inflater.finished()) {
            const count = inflater.inflate(buffer)
            if (count > 0) output.write(buffer, 0, count)
            else if (inflater.needsDictionary() || inflater.needsInput()) throw new Error("the clipboard isn't a complete export")
        }
    } finally {
        inflater.end()
    }
    return String(new JavaString(output.toByteArray(), StandardCharsets.UTF_8))
}

/** The groups in "/search:a b c". */
function parse_search(text) {
    const match = /^\/search:\s*(.*)$/s.exec(text.trim())
    if (!match) throw new Error('the clipboard must decode to "/search:group1 group2 ..."')
    return match[1].trim().split(/\s+/).filter(Boolean)
}

/** The tick of the newest chat line, so only lines after it are read. */
function newest_tick() {
    const lines = Chat.getHistory().getRecvLines()
    return lines.length === 0 ? -1 : lines[0].getCreationTick()
}

/** The member lines received after `tick`. */
function members_after(tick) {
    const result = []
    for (const line of Chat.getHistory().getRecvLines()) {
        if (line.getCreationTick() <= tick) continue
        const match = MEMBER.exec(String(line.getText().getString()).trim())
        if (match) result.push({ name: match[1], rank: match[2] })
    }
    return result
}

module.exports = {
    help: "Exports NameLayer memberships: reads a compressed \"/search:group1 group2 ...\" from the "
        + "clipboard, runs /nllm for each group and puts the compressed results back on the clipboard.",

    run() {
        let groups
        try {
            groups = parse_search(inflate(String(Client.getClipboard())))
        } catch (e) {
            throw new Error(`can't read the clipboard: ${e.message ?? e}`)
        }

        const pause = function* (ms) {
            const until = runner.time() + ms
            while (runner.time() < until) yield
        }

        return new ActionNode(function* () {
            const rows = []
            for (const [i, group] of groups.entries()) {
                progress.set(i, groups.length, "Group")
                const tick = newest_tick()
                Chat.say(`/nllm ${group}`)
                yield* pause(RESPONSE_MS)
                for (const member of members_after(tick)) rows.push(`${group}\t${member.name}\t${member.rank}`)
                yield* pause(COOLDOWN_MS)
            }
            Client.setClipboard(deflate(rows.join("\n")))
            logger.info(`§a[bot] Exported ${rows.length} memberships of ${groups.length} groups to the clipboard.`)
        })
    },
}
