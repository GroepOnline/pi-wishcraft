/**
 * ports-probe.ts
 * ---------------------------------------------------------------------------
 * The Deck's listening-port probe. Ports are discovered off the render path:
 * a route body only ever reads the shared cache, and this kicks off (or
 * re-runs) the async probe so a slow fleet host can never stall a frame.
 * ---------------------------------------------------------------------------
 */

import { invalidatePortsCache, requestPorts } from "../../../segments/ports.ts";
import { deckPortsOptions } from "./route-bodies.ts";
import type { RuntimeState } from "../../core/types.ts";

export function createPortsProbe(rt: RuntimeState): (force?: boolean) => void {
  return (force = false) => {
    const options = deckPortsOptions();
    // A forced re-probe drops the cache and then takes the normal path: going
    // around `requestPorts` spawned overlapping probes on repeated `r` presses
    // and skipped the update notification the rail and overlays listen for.
    if (force) invalidatePortsCache();
    void requestPorts(options).then(() => rt.tuiRef?.requestRender());
  };
}
