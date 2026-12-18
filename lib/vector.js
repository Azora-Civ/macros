/*
 * 3D vectors. Operations return a new vector; they never change the one they're called on.
 *
 *   vec(1, 2, 3).add(vec(0, 1, 0)).scale(2)   // (2, 6, 6)
 *   vec.player().center()                     // the middle of the block the player stands on
 *   vec.from(Player.getPlayer().getPos()) // from anything with x/y/z (or getX()/getY()/getZ())
 *   vec.resolved(origin)                  // a position, or a function giving one; null stays null
 *   vec.feet_y()                          // the height of the block the player's feet are in
 *
 * Anywhere a vector is taken, anything with x, y and z works too (e.g. a jsMacros Pos3D).
 */
class Vec {
    constructor(x = 0, y = 0, z = 0) {
        this.x = x
        this.y = y
        this.z = z
    }

    add(o) { return new Vec(this.x + o.x, this.y + o.y, this.z + o.z) }
    sub(o) { return new Vec(this.x - o.x, this.y - o.y, this.z - o.z) }
    /** Component-wise multiply. */
    mul(o) { return new Vec(this.x * o.x, this.y * o.y, this.z * o.z) }
    /** Component-wise divide. */
    div(o) { return new Vec(this.x / o.x, this.y / o.y, this.z / o.z) }
    scale(s) { return new Vec(this.x * s, this.y * s, this.z * s) }
    neg() { return this.scale(-1) }
    /** Each component made positive. */
    abs() { return new Vec(Math.abs(this.x), Math.abs(this.y), Math.abs(this.z)) }

    dot(o) { return this.x * o.x + this.y * o.y + this.z * o.z }
    cross(o) {
        return new Vec(
            this.y * o.z - this.z * o.y,
            this.z * o.x - this.x * o.z,
            this.x * o.y - this.y * o.x,
        )
    }

    length() { return Math.hypot(this.x, this.y, this.z) }
    distance(o) { return this.sub(o).length() }
    normalize() {
        const len = this.length()
        return len === 0 ? new Vec() : this.scale(1 / len)
    }
    lerp(o, t) { return this.add(from(o).sub(this).scale(t)) }

    /** The same vector with some components replaced, e.g. v.with({ y: 0 }). */
    with({ x = this.x, y = this.y, z = this.z }) { return new Vec(x, y, z) }
    /** Without the height: y = 0. */
    flat() { return this.with({ y: 0 }) }

    floor() { return new Vec(Math.floor(this.x), Math.floor(this.y), Math.floor(this.z)) }
    round() { return new Vec(Math.round(this.x), Math.round(this.y), Math.round(this.z)) }
    /** The middle of this block's floor: where to stand on it. */
    center() { return new Vec(Math.floor(this.x) + 0.5, Math.floor(this.y), Math.floor(this.z) + 0.5) }

    equals(o, eps = 0) {
        return Math.abs(this.x - o.x) <= eps && Math.abs(this.y - o.y) <= eps && Math.abs(this.z - o.z) <= eps
    }
    same_block(o) { return this.floor().equals(from(o).floor()) }

    /** As a jsMacros Pos3D. */
    to_pos() { return PositionCommon.createPos(this.x, this.y, this.z) }
    toString() { return `(${this.x}, ${this.y}, ${this.z})` }
}

/**
 * A box of whole blocks, both corners included. Positions inside a block count as that block,
 * so a player standing at y 64.9 is at block y 64.
 *
 *   vec.box(a, b)            all blocks between two corners (in any order)
 *   vec.box(a)               just the block at a
 *   vec.box.around(pos, 2)   a 5x5x5 cube around the block at pos
 *   vec.box.union(a, b, ...) the smallest box holding all these boxes
 */
class Box {
    constructor(a, b = a) {
        a = from(a).floor()
        b = from(b).floor()
        this.min = new Vec(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.min(a.z, b.z))
        this.max = new Vec(Math.max(a.x, b.x), Math.max(a.y, b.y), Math.max(a.z, b.z))
    }

    /** Whether the block `pos` is in lies inside this box. */
    contains(pos) {
        const p = from(pos).floor()
        return p.x >= this.min.x && p.x <= this.max.x
            && p.y >= this.min.y && p.y <= this.max.y
            && p.z >= this.min.z && p.z <= this.max.z
    }

    /** A box `n` blocks bigger on every side (smaller with a negative n). */
    expand(n) {
        const d = new Vec(n, n, n)
        return new Box(this.min.sub(d), this.max.add(d))
    }

    /** How far `pos` is from the box, in blocks; 0 when inside. */
    distance(pos) {
        const p = from(pos)
        const max = this.max.add(new Vec(1, 1, 1)) // the far side of the last block
        const d = new Vec(
            Math.max(this.min.x - p.x, 0, p.x - max.x),
            Math.max(this.min.y - p.y, 0, p.y - max.y),
            Math.max(this.min.z - p.z, 0, p.z - max.z),
        )
        return d.length()
    }

    /**
     * The point in the box closest to `pos`: `pos` itself when inside. It stays within the
     * box's blocks, so clamp(pos).floor() is always one of them.
     */
    clamp(pos) {
        const p = from(pos)
        const far = this.max.add(new Vec(1, 1, 1)).sub(new Vec(1e-9, 1e-9, 1e-9)) // just inside the last block
        return new Vec(
            Math.min(Math.max(p.x, this.min.x), far.x),
            Math.min(Math.max(p.y, this.min.y), far.y),
            Math.min(Math.max(p.z, this.min.z), far.z),
        )
    }

    /** How many blocks it spans along each axis. */
    size() { return this.max.sub(this.min).add(new Vec(1, 1, 1)) }
    /** The point in the middle of the box. */
    center() { return this.min.add(this.size().scale(0.5)) }

    toString() { return `[${this.min} .. ${this.max}]` }
}

/** A vector from x, y and z. */
function vec(x = 0, y = 0, z = 0) {
    return new Vec(x, y, z)
}

/** A Vec from anything with x/y/z fields or getX()/getY()/getZ() (jsMacros positions, block positions). */
function from(o) {
    if (o instanceof Vec) return o
    if (typeof o.getX === "function") return new Vec(o.getX(), o.getY(), o.getZ())
    return new Vec(o.x, o.y, o.z)
}

/** A position given as a value or a function (see resolve), as a Vec; null (or none) stays null. */
function resolved(pos) {
    const value = resolve(pos)
    return value == null ? null : from(value)
}

/** Where the player's feet are. */
function player() {
    return from(Player.getPlayer().getPos())
}

/** The height of the block the player's feet are in (standing a hair below a block's top counts as on it). */
function feet_y() {
    return Math.floor(player().y + 0.01)
}

/** The blocks between corners `a` and `b`, both included; just the block at `a` without `b`. */
const box = Object.assign(function box(a, b = a) {
    return new Box(a, b)
}, {
    /** The blocks within `radius` blocks of the block at `pos`: a cube 2 * radius + 1 wide. */
    around(pos, radius) {
        return new Box(pos).expand(radius)
    },
    /** The smallest box holding all of `boxes`. */
    union(...boxes) {
        const min = (axis) => Math.min(...boxes.map(b => b.min[axis]))
        const max = (axis) => Math.max(...boxes.map(b => b.max[axis]))
        return new Box(new Vec(min("x"), min("y"), min("z")), new Vec(max("x"), max("y"), max("z")))
    },
})

module.exports = Object.assign(vec, {
    Vec,
    Box,
    box,
    from,
    resolved,
    player,
    feet_y,
    ZERO: new Vec(0, 0, 0),
    ONES: new Vec(1, 1, 1),
    UP: new Vec(0, 1, 0),
    DOWN: new Vec(0, -1, 0),
})
