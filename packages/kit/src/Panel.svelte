<script lang="ts">
  // A properties panel: the room PanelSections, FormRows, Help lines and the fields in them are laid out in, with the
  // right panel's look (sections 12×16px apart under hairlines, an 84px label column, 11px titles in pencil, 28px
  // fields). `menusEnd`: the panel runs down the window's right side, so the menus its selects open grow leftwards,
  // lined up with each control's right edge. DiagramTeX's own panel (#props) and a block editor's side (.cz-props,
  // EditorFrame) give the same pieces the same look themselves.
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';
  let { menusEnd = false, class: extra, children, ...rest }: Omit<HTMLAttributes<HTMLDivElement>, 'class'> & { menusEnd?: boolean; class?: string; children?: Snippet } = $props();
</script>
<div class={['props-panel', extra]} data-menus-end={menusEnd ? '' : undefined} {...rest}>{@render children?.()}</div>
