/**
 * The trees of a tree farm's layer, numbered along the snake the bot walks: row 0 from its first
 * tree to its last, row 1 back, and so on. Tree `id` 0 is the first tree of row 0, -1 is the start.
 *
 *        --------> rows (row_dir, row_offset apart)
 *   cols
 *    ^   T - T - T
 *    |   |   |   |    S: the start
 *    |   T   T   T    T: a tree, `col_offset` apart along col_dir
 *    |   |   |   |    - and |: walkways
 *    |   T - T - T
 *        |
 *        S
 *
 *   const grid = snake_grid(start, { rows: 10, row_offset: 6, row_dir: WEST, cols: 15, col_offset: 6, col_dir: SOUTH })
 *   grid.pos(3)              where tree 3 is
 *   grid.id_at(vec.player()) the tree the player is at or heading for along the snake
 *
 * @param {any} start the start, below the first tree of row 0
 * @param {{ rows: number, row_offset: number, row_dir: number, cols: number, col_offset: number, col_dir: number }} layout
 */
module.exports = function snake_grid(start, { rows, row_offset, row_dir, cols, col_offset, col_dir }) {
    const row_vec = direction.to_vec(row_dir).scale(row_offset)
    const col_vec = direction.to_vec(col_dir).scale(col_offset)
    const last_id = rows * cols - 1

    /** The position of the tree in `row` and `col`. */
    const at = ({ row, col }) => start.add(row_vec.scale(row)).add(col_vec.scale(col + 1))

    /** The first tree, and the one in the far corner (the last row's last column). */
    const first = at({ row: 0, col: 0 })
    const far = at({ row: rows - 1, col: cols - 1 })
    /** The tree spots: from the first tree to the far corner. */
    const bounds = vec.box(first, far)

    /** The id of the tree in `row` and `col` (odd rows run back). */
    function id_of({ row, col }) {
        return row * cols + (row % 2 === 0 ? col : cols - col - 1)
    }

    /** The row and column of tree `id` (clamped to the farm). */
    function cell(id) {
        id = Math.min(Math.max(id, 0), last_id)
        const row = Math.floor(id / cols)
        const along = id % cols // how far along that row
        return { row, col: row % 2 === 0 ? along : cols - along - 1 }
    }

    /** Where tree `id` is; the start for -1. */
    function pos(id) {
        return id < 0 ? start : at(cell(id))
    }

    /**
     * The tree at position `p`, or the one ahead of it on the snake (between two trees: the next
     * one); -1 at the start. Positions outside the farm count as its nearest edge.
     */
    function id_at(p) {
        const block = vec.from(p).floor()
        if (block.same_block(start)) return -1
        // farm space: (0, 0) the first tree, 1 a whole row (or column) further
        const relative = bounds.clamp(block).floor().sub(first.floor()).flat()
        const along_rows = relative.dot(row_vec) / (row_offset * row_offset)
        const along_cols = relative.dot(col_vec) / (col_offset * col_offset)
        const row = Math.min(Math.ceil(along_rows), rows - 1)
        // rounded the way the row runs: up on even rows, down on odd ones
        const col = Math.min(Math.max(row % 2 === 0 ? Math.ceil(along_cols) : Math.floor(along_cols), 0), cols - 1)
        return id_of({ row, col })
    }

    return { rows, cols, last_id, first, far, bounds, cell, id_of, pos, id_at }
}
