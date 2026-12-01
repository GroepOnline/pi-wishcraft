/**
 * Compatibility shim.
 *
 * The adapter lives in the hub now (`../core/queue-context.ts`) because
 * `core/segment-context.ts` needs it and the hub may not import a leaf. Leaf code
 * may keep importing this path; hub code imports the real module.
 */
export { getQueueContext, getQueueSessionId } from "../core/queue-context.ts";
