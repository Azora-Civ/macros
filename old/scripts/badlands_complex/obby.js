const {} = require("./../script_def")

module.exports = {
    // getName() { return null; }
    shouldRun() { return false; },
    shouldLogout: false,
    run
}

function run() {
    /**
     * CivMC Automated Lava Harvesting System
     * JsMacros CE (JavaScript)
     */

    // Movement and synchronization constants based on unboosted player walking speeds
    const ROW_WALK_TICKS = 158;     // Duration for walking 33 blocks of harvesting (~8.35s)
    const END_GAP_WALK_TICKS = 27;  // Duration for covering the final 7 blocks of the row (~0.9s)
    const BACKSTEP_TICKS = 15;      // Duration to force backward alignment into the perimeter wall
    const REPEAT_CYCLES = 7;        // Number of double-row passes to execute
    const SLOT_SWAP_DELAY_TICKS = 2; // Server-sync pause after swapping hotbar slots to prevent lag clicks

    // Return-pass drop point: stop on the 36th block (35 blocks walked ≈ 162 ticks at ~4.64 ticks/block)
    const DROP_STOP_GAP_TICKS = 9;      // 162 - 153 = ticks to walk past the harvest section to block 36
    const DROP_SETTLE_TICKS = 3;        // Let momentum bleed off after releasing the key
    const REMAINING_GAP_TICKS = END_GAP_WALK_TICKS - DROP_STOP_GAP_TICKS; // 23 ticks left after the drop

    // Targeted coordinates for cauldron interaction (Locked West layout)
    const LAVA_YAW = 90.0;
    const LAVA_PITCH = -63.5;       // Safe vertical pitch targeting the cauldron baseline hitboxes

    // Direct horizontal view line targeting the restocking containers
    const CHEST_YAW = 90.0;
    const CHEST_PITCH = 0.0;

    /**
     * Main execution orchestration loop
     */
    function main() {
        Chat.log("§aStarting Lava Farm Script.");

        let currentSlot = 1;

        for (let i = 0; i < REPEAT_CYCLES; i++) {
            Chat.log(`§bStarting Cycle ${i + 1}/${REPEAT_CYCLES}`);

            // --- PASS 1: OUTBOUND PASS (LEFT MOVEMENTS) ---
            alignLavaLook();
            switchToSlot(currentSlot);
            Client.waitTick(SLOT_SWAP_DELAY_TICKS);

            KeyBind.keyBind("key.left", true);
            for (let tick = 0; tick < ROW_WALK_TICKS; tick++) {
                let isLava = isHoldingLavaBucket();
                let isEmptyBucket = isHoldingEmptyBucket();
                let heldCount = getHeldItemCount();

                // CRITICAL SAFETY SHIELD: Swap slots immediately if stack runs down to 1 bucket
                if ((isLava || !isEmptyBucket || heldCount <= 2) && currentSlot < 9) {
                    currentSlot++;
                    switchToSlot(currentSlot);
                    Client.waitTick(SLOT_SWAP_DELAY_TICKS); // Let server process slot swap packet before resuming clicks
                    continue;
                }

                // Only click if we have a healthy, safe stack of multiple empty buckets
                if (isEmptyBucket && !isLava && heldCount > 2) {
                    KeyBind.keyBind("key.use", tick % 2 === 0);
                } else {
                    KeyBind.keyBind("key.use", false);
                }
                Client.waitTick(1);
            }
            KeyBind.keyBind("key.use", false);

            // Coast past the remaining blocks to reach the left boundary platform
            Client.waitTick(END_GAP_WALK_TICKS);
            KeyBind.keyBind("key.left", false);
            Client.waitTick(15);

            // Hard physical alignment loop on the left limit
            Chat.log("§7Aligning against back wall (Left Side).");
            KeyBind.keyBind("key.back", true);
            Client.waitTick(BACKSTEP_TICKS);
            KeyBind.keyBind("key.back", false);
            Client.waitTick(15);

            // --- PASS 2: RETURN PASS (RIGHT MOVEMENTS) ---
            alignLavaLook();
            switchToSlot(currentSlot);
            Client.waitTick(SLOT_SWAP_DELAY_TICKS);

            KeyBind.keyBind("key.right", true);
            for (let tick = 0; tick < ROW_WALK_TICKS; tick++) {
                let isLava = isHoldingLavaBucket();
                let isEmptyBucket = isHoldingEmptyBucket();
                let heldCount = getHeldItemCount();

                // CRITICAL SAFETY SHIELD: Swap slots immediately if stack runs down to 1 bucket
                if ((isLava || !isEmptyBucket || heldCount <= 2) && currentSlot < 9) {
                    currentSlot++;
                    switchToSlot(currentSlot);
                    Client.waitTick(SLOT_SWAP_DELAY_TICKS);
                    continue;
                }

                if (isEmptyBucket && !isLava && heldCount > 2) {
                    KeyBind.keyBind("key.use", tick % 2 === 0);
                } else {
                    KeyBind.keyBind("key.use", false);
                }
                Client.waitTick(1);
            }
            KeyBind.keyBind("key.use", false);

            // Keep walking until the 36th block (finishes the last cauldrons' reach and gets to the drop point)
            Client.waitTick(DROP_STOP_GAP_TICKS);

            // Stop moving and let momentum settle so we're standing on the drop block
            KeyBind.keyBind("key.right", false);
            Client.waitTick(DROP_SETTLE_TICKS);

            // Drop collected lava buckets while stationary
            dropLavaBuckets();
            Client.waitTick(5);

            // Resume walking and cover the remaining distance to the restocking block location
            KeyBind.keyBind("key.right", true);
            Client.waitTick(REMAINING_GAP_TICKS);
            KeyBind.keyBind("key.right", false);
            Client.waitTick(10);

            // Re-orient crosshair to access the supply system
            Player.getPlayer().lookAt(CHEST_YAW, CHEST_PITCH);
            Client.waitTick(15);

            // Retrieve empty buckets with integrated circuit interruption if inventory levels fail
            let restockSuccess = restockBuckets();
            if (!restockSuccess) {
                Chat.log("§c[Script Terminated] Empty supply chest detected. Safely stopping.");
                emergencyReleaseAllKeys();
                return;
            }
            Client.waitTick(15);

            // Hard physical alignment loop on the right limit
            Chat.log("§7Aligning against back wall (Right Side).");
            KeyBind.keyBind("key.back", true);
            Client.waitTick(BACKSTEP_TICKS);
            KeyBind.keyBind("key.back", false);
            Client.waitTick(15);

            // Reset slot selection pointer back to hotbar index 1 for the upcoming double-pass cycle
            currentSlot = 1;
        }

        Chat.log("§aScript Finished! 7 passes completed successfully.");
    }

    /**
     * Resets look vectors and clears parallel directional keystrokes to ensure line navigation stability
     */
    function alignLavaLook() {
        Player.getPlayer().lookAt(LAVA_YAW, LAVA_PITCH);
        KeyBind.keyBind("key.forward", false);
        KeyBind.keyBind("key.back", false);
        Client.waitTick(2);
    }

    /**
     * Verification check to evaluate if the currently selected hotbar slot contains an empty bucket
     * @returns {boolean} True if holding a plain bucket, false otherwise
     */
    function isHoldingEmptyBucket() {
        const inv = Player.openInventory();
        if (!inv) return false;
        const heldItem = inv.getSlot(inv.getSelectedHotbarSlotIndex() + 36);
        return heldItem && heldItem.getItemId() === "minecraft:bucket";
    }

    /**
     * Verification check to check if the currently selected hotbar slot contains a full lava bucket
     * @returns {boolean} True if holding a lava bucket, false otherwise
     */
    function isHoldingLavaBucket() {
        const inv = Player.openInventory();
        if (!inv) return false;
        const heldItem = inv.getSlot(inv.getSelectedHotbarSlotIndex() + 36);
        return heldItem && heldItem.getItemId() === "minecraft:lava_bucket";
    }

    /**
     * Reads the raw item count of the stack currently held in the active hotbar selection slot
     * @returns {number} The current item stack count
     */
    function getHeldItemCount() {
        const inv = Player.openInventory();
        if (!inv) return 0;
        const heldItem = inv.getSlot(inv.getSelectedHotbarSlotIndex() + 36);
        return heldItem ? heldItem.getCount() : 0;
    }

    /**
     * Dispatches simulated hardware packets to switch the active Minecraft hotbar slot selections
     * @param {number} slotNum Target hotbar slot index (Values 1 through 9)
     */
    function switchToSlot(slotNum) {
        KeyBind.keyBind(`key.hotbar.${slotNum}`, true);
        Client.waitTick(1);
        KeyBind.keyBind(`key.hotbar.${slotNum}`, false);
    }

    /**
     * Iterates through the main inventory storage rows to systematically drop any filled lava items
     */
    function dropLavaBuckets() {
        Chat.log("§7Dropping remaining lava buckets into water stream.");
        const inv = Player.openInventory();
        if (!inv) return;

        for (let slot = 9; slot < 45; slot++) {
            const item = inv.getSlot(slot);
            if (item && item.getItemId() === "minecraft:lava_bucket") {
                inv.dropSlot(slot, true);
                Client.waitTick(2);
            }
        }
    }

    /**
     * Interacts with double chest inventory screens to grab fresh empty bucket ingredients
     * @returns {boolean} True if empty buckets were retrieved, false if the chest container was exhausted
     */
    function restockBuckets() {
        Chat.log("§7Opening chest.");
        Player.getPlayer().interact();
        Client.waitTick(20);

        const container = Player.openInventory();
        if (!container || container.getType() === "Inventory") {
            Chat.log("§cFailed to open chest!");
            return false;
        }

        let bucketsFound = false;

        // Explicitly scan 54 slots for full double chest screen layouts
        for (let slot = 0; slot < 54; slot++) {
            const item = container.getSlot(slot);
            if (item && item.getItemId() === "minecraft:bucket") {
                container.quick(slot);
                bucketsFound = true;
                Client.waitTick(2);
            }
        }
        container.close();
        return bucketsFound;
    }

    /**
     * Security fallback engine invocation to drop all automated virtual keyboard presses if script errors occur
     */
    function emergencyReleaseAllKeys() {
        KeyBind.keyBind("key.left", false);
        KeyBind.keyBind("key.right", false);
        KeyBind.keyBind("key.back", false);
        KeyBind.keyBind("key.forward", false);
        KeyBind.keyBind("key.use", false);
    }

    // Start processing pipeline initialization
    main();
}
