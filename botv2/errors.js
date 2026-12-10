/*
 * Error kinds the bot can throw. Extra data passed as the second argument ends up on the error,
 * e.g. new MissingItems("Out of saplings", { missing: [{ item, count }] }).missing
 */

class BotError extends Error {
    constructor(message, data = {}) {
        super(message)
        this.name = this.constructor.name
        Object.assign(this, data)
    }
}

/** Not recoverable; should never be retried. */
class Fatal extends BotError {}

/** A state ran past its timeout. `state` is the state that timed out. */
class Timeout extends BotError {}

/** Items are missing. `missing` describes what, e.g. [{ item, count }]. */
class MissingItems extends BotError {}

module.exports = { BotError, Fatal, Timeout, MissingItems }
