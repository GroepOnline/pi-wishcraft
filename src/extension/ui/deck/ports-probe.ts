/**
 * ports-probe.ts
 * ---------------------------------------------------------------------------
 * The Deck's listening-port probe. Ports are discovered off the render path:
 * a route body only ever reads the shared cache, and this kicks off (or
 * re-runs) the async probe so a slow fleet host can never stall a frame.
 * ---------------------------------------------------------------------------
 */

import {
  invalidatePortsCache,
  probeListeningPorts,
  requestPorts,
} from "../../../segments/ports.ts";
import { deckPortsOptions } from "./route-bodies.ts";
import type { RuntimeState } from "../../core/types.ts";

export function createPortsProbe(rt: RuntimeState): (force?: boolean) => void {
  return (force = false) => {
    const options = deckPortsOptions();
    const run = force
      ? (async () => {
          invalidatePortsCache();
          return probeListeningPorts(options);
        })()
      : requestPorts(options);
    void run.then(() => rt.tuiRef?.requestRender());
  };
}
