/*
 * 3D vectors. Operations return a new vector; they never change the one they're called on.
 *
 *   vec(1, 2, 3).add(vec(0, 1, 0)).scale(2)   // (2, 6, 6)
 *   vec.player().center()                     // the middle of the block the player stands on
 *   vec.from(Player.getPlayer().getPos())     // from anything with x/y/z (or getX()/getY()/getZ())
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
    scale(s) { return new Vec(this.x * s, this.y * s, this.z * s) }
    neg() { return this.scale(-1) }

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
    lerp(o, t) { return this.add(vec.from(o).sub(this).scale(t)) }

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
    same_block(o) { return this.floor().equals(vec.from(o).floor()) }

    /** As a jsMacros Pos3D. */
    to_pos() { return PositionCommon.createPos(this.x, this.y, this.z) }
    toString() { return `(${this.x}, ${this.y}, ${this.z})` }
}

function vec(x = 0, y = 0, z = 0) {
    return new Vec(x, y, z)
}

vec.Vec = Vec

/** A Vec from anything with x/y/z fields or getX()/getY()/getZ() (jsMacros positions, block positions). */
vec.from = function (o) {
    if (o instanceof Vec) return o
    if (typeof o.getX === "function") return new Vec(o.getX(), o.getY(), o.getZ())
    return new Vec(o.x, o.y, o.z)
}

/** Where the player's feet are. */
vec.player = function () {
    return vec.from(Player.getPlayer().getPos())
}

vec.ZERO = new Vec(0, 0, 0)
vec.ONES = new Vec(1, 1, 1)
vec.UP = new Vec(0, 1, 0)
vec.DOWN = new Vec(0, -1, 0)

module.exports = vec
