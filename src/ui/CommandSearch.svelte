<script lang="ts" module>
  // the kit's palette's model, as src/ui/services/palette.svelte.ts keeps it
  export type { CommandRow, CommandPaletteModel as CommandSearchModel } from '@diagramtex/kit';
</script>
<script lang="ts">
  // The search (⌘K) (src/ui/services/palette.svelte.ts finds and runs; the kit's CommandPalette draws): a field over
  // the results and a line of keys. The controller listens on #cmdkIn and the rows' data-i.
  import { t, locale } from '../i18n';
  import { CommandPalette, type CommandPaletteModel } from '@diagramtex/kit';
  let { model }: { model: CommandPaletteModel } = $props();
</script>
<CommandPalette {model} idBase="cmdk" label={t('pal.aria', 'Search tools and commands', {}, $locale)} placeholder={t('pal.placeholder', 'Search tools, shapes, commands, modes and files', {}, $locale)} />
