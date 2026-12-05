class Event {
    constructor() {
        this.handlers = new Map();
    }

    set(key, fn) {
        this.handlers.set(key, fn);
    }

    get(key) {
        return this.handlers.get(key)
    }

    remove(key) {
        return this.handlers.delete(key);
    }

    emit(...args) {
        for (const fn of this.handlers.values()) {
            fn(...args);
        }
    }
}

exports.Event = Event

/** Writes text to path via a temp file + atomic move, so readers never see a half-written file. */
exports.write_atomic = function (path, text) {
    const Files = Java.type("java.nio.file.Files")
    const StandardCopyOption = Java.type("java.nio.file.StandardCopyOption")
    const tmp = path.resolveSibling(`.${path.getFileName()}.tmp`)
    Files.writeString(tmp, text)
    Files.move(tmp, path, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE)
}
