module.exports = {
    help: "Shows what the bot is doing.",

    run() {
        const job = service.job()
        if (job === null) return Chat.log("[bot] Idle. Press the script key at a farm to start it.")
        Chat.log(`[bot] ${runner.is_paused() ? "Paused" : "Running"}: ${job}.`)
    },
}
