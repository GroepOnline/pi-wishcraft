/**
 * Shared overlay chrome: rounded box, accent title, dim hint, and a
 * substring filter over SelectList items (label + value + description).
 * Pi's SelectList.setFilter is prefix-only on `value`; overlays must not
 * inherit that.
 */
import type { Theme } from "@earendil-works/pi-coding-agent";
import {
  type SelectItem,
  SelectList,
} from "@earendil-works/pi-tui";

import { createOperatorSurface, type SelectSpec } from "../../surfaces/operator-surface.ts";

const NONE_VALUE = "__none__";

import { applyOverlayFilter, applyOverlayQueryKey, overlaySelectListTheme, renderOverlayBox } from "../../surfaces/overlay-components.ts";
export * from "../../surfaces/overlay-components.ts";

function listForQuery(
  items: readonly SelectItem[],
  query: string,
  maxVisible: number,
  theme: Theme,
): SelectList {
  const filtered = applyOverlayFilter(items, query);
  const visible =
    filtered.length > 0
      ? filtered
      : [
          {
            label: `no match for '${query}'`,
            value: NONE_VALUE,
          },
        ];
  const list = new SelectList(
    visible,
    Math.max(1, Math.min(maxVisible, visible.length)),
    overlaySelectListTheme(theme),
  );
  return list;
}

/**
 * Filterable select overlay.
 *
 * Routed through `OperatorSurface` so the 21 call sites do not each need an RPC
 * branch: a TUI host gets the rich overlay below, an RPC host gets the host's own
 * dialog over the same labels. Before this, an RPC host silently got `undefined`
 * from `ctx.ui.custom` and the command looked broken.
 */
export async function showSelectOverlay(
  ctx: any,
  title: string,
  hint: string,
  items: SelectItem[],
  maxVisible: number,
): Promise<SelectItem | null> {
  const surface = createOperatorSurface(ctx, {
    // The overlay only ever shows these items, so the generic narrows safely.
    tuiSelect: (<T,>(spec: SelectSpec<T>) =>
      renderSelectOverlay(
        ctx,
        spec.title,
        spec.hint ?? hint,
        items,
        spec.maxVisible ?? maxVisible,
      ) as Promise<T | null>) as <T>(spec: SelectSpec<T>) => Promise<T | null>,
  });
  return surface.select({
    title,
    hint,
    maxVisible,
    options: items.map((item) => ({
      value: item,
      label: item.label,
      ...(item.description !== undefined ? { description: item.description } : {}),
    })),
  });
}

/** The TUI overlay itself: a filterable list inside the shared chrome. */
async function renderSelectOverlay(
  ctx: any,
  title: string,
  hint: string,
  items: SelectItem[],
  maxVisible: number,
): Promise<SelectItem | null> {
  return ctx.ui.custom(
    (
      tui: any,
      theme: Theme,
      _keybindings: any,
      done: (result: SelectItem | null) => void,
    ) => {
      let query = "";
      let selectList = listForQuery(items, query, maxVisible, theme);
      const bind = () => {
        selectList.onSelect = (item) => {
          if (item.value === NONE_VALUE) return;
          done(item);
        };
        selectList.onCancel = () => done(null);
      };
      bind();

      const filterHint = () => {
        const extra = query
          ? `filter '${query}' · ctrl+u clear`
          : "type to filter";
        return `${hint} · ${extra}`;
      };

      return {
        render: (width: number) =>
          renderOverlayBox(
            theme,
            width,
            title,
            selectList.render(Math.max(1, width - 2)),
            filterHint(),
          ),
        invalidate: () => selectList.invalidate(),
        handleInput: (data: string) => {
          const next = applyOverlayQueryKey(query, data);
          if (next !== null) {
            query = next;
            selectList = listForQuery(items, query, maxVisible, theme);
            bind();
            tui.requestRender();
            return;
          }
          selectList.handleInput(data);
          tui.requestRender();
        },
      };
    },
    {
      overlay: true,
      overlayOptions: () => ({
        verticalAlign: "center",
        horizontalAlign: "center",
      }),
    },
  );
}
