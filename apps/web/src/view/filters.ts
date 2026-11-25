/**
 * components/Filters.tsx for Foldkit views: a labelled filter select, and the filters in force,
 * each removable.
 */
import type { Html, HtmlBuilder } from "foldkit/html";
import { X } from "lucide";
import { button, icon } from "./kit";

/** Voice tiles: two across on a phone, as many as fit beyond that. */
export const VOICE_GRID = "grid grid-cols-2 gap-1 sm:grid-cols-[repeat(auto-fill,minmax(152px,1fr))] sm:gap-2";

const CONTROL = "h-10 w-full min-w-0 rounded-control border border-line bg-bg2 px-3 text-[13px] text-fg";

export const filterSelect = <M>(h: HtmlBuilder<M>, { label, any, value, options, onChange }: { label: string; any: string; value: string; options: ReadonlyArray<readonly [string, string]>; onChange: (value: string) => M }): Html =>
  h.label([h.Class("flex min-w-0 flex-col gap-1.5 text-xs text-fg2")], [
    label,
    h.select([h.Class(CONTROL), h.Value(value), h.OnChange(onChange)], [
      h.option([h.Value(""), h.Selected(value === "")], [any]),
      ...options.map(([v, l]) => h.keyed("option")(v, [h.Value(v), h.Selected(v === value)], [l])),
    ]),
  ]);

export interface ActiveFilter<M> { name: string; label?: Html; clear: M }

/** The filters in force, each removable where the list starts; nothing when none are. */
export function activeFilters<M>(h: HtmlBuilder<M>, filters: ReadonlyArray<ActiveFilter<M>>, clearAll?: { count: number; onClear: M }): ReadonlyArray<Html> {
  if (!filters.length) return [];
  return [h.div([h.Class("flex flex-wrap items-center gap-1.5"), h.Role("group"), h.AriaLabel("Active filters")], [
    ...filters.map((filter) => h.keyed("button")(filter.name, [
      h.Type("button"), h.AriaLabel(`Remove filter: ${filter.name}`), h.Title("Remove filter"), h.OnClick(filter.clear),
      h.Class("inline-flex h-8 max-w-full items-center gap-1 rounded-pill border border-line bg-bg2 pl-3 pr-2 text-[13px] text-fg transition-colors duration-fast hover:bg-bg3"),
    ], [
      h.span([h.Class("truncate")], [filter.label ?? filter.name]),
      icon(h, X, 14, { strokeWidth: 1.5, className: "shrink-0 text-fg2" }),
    ])),
    ...(clearAll && clearAll.count > 1 ? [button(h, { variant: "ghost", size: "sm", onClick: clearAll.onClear }, [`Clear filters (${clearAll.count})`])] : []),
  ])];
}
