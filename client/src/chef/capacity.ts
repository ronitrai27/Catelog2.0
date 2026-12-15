import { CFG } from "./config";

/**
 * How many answers this server writes at the same time (CHEF_MAX_CHATS_PER_SERVER). Past the limit a new message is
 * refused at once with "Server is busy", which is far better than letting every chat on the server slow down until
 * answers fail. A slot is held from before the chat is loaded until its last checkpoint is saved.
 *
 * Counted per server process on purpose: it protects this server's CPU and database connections. Open chats that are
 * not waiting for an answer use no slot, and approving or denying an agent run never needs one.
 */
export function createCapacity(max: () => number, state: { active: number } = { active: 0 }) {
  return {
    /** A function that gives the slot back (safe to call twice), or null when the server is full. */
    takeSlot(): (() => void) | null {
      if (state.active >= max()) return null;
      state.active++;
      let given = false;
      return () => {
        if (given) return;
        given = true;
        state.active--;
      };
    },
    active: () => state.active,
  };
}

// on globalThis, so every bundle of this server counts together
const g = globalThis as unknown as { __chefActive?: { active: number } };
export const { takeSlot, active } = createCapacity(() => CFG.maxChats, (g.__chefActive ??= { active: 0 }));
