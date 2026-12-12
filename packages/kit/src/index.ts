// @diagramtex/kit: DiagramTeX's interface as Svelte 5 components, and the services that act on every matching element
// on the page (tooltips, select menus, slider readouts, the switches' knob). Import the styles once
// (`@diagramtex/kit/styles.css`), optionally call configureKit(), then use the components. README.md describes each one;
// the catalog (npm run catalog in this package) shows every variant in light and dark, in English and Thai.

// ---- setup: language, an app's translator, a maths input, menus along the right side
export { configureKit, type KitConfig, type MathInput } from './config.js';
export { applyTheme, type Theme } from './theme.js';
export { t, caption, message, locale, setLanguage, addTranslations, kitCatalog, useTranslator, type Message, type Params, type Translate } from './i18n.js';

// ---- buttons, icons and keys
export { default as Icon } from './Icon.svelte';
export { default as Button } from './Button.svelte';
export { default as IconButton } from './IconButton.svelte';
export { default as SplitButton } from './SplitButton.svelte';
export { default as Kbd } from './Kbd.svelte';
export { default as Separator } from './Separator.svelte';
export { default as Spacer } from './Spacer.svelte';
export { ICONS, ALIGN_ICON, TREE_CHILD, TREE_SIBLING, iconSvg, setIcon, type IconName, type IconDef } from './icons.js';
export { buttonClass, type ButtonVariant, type ButtonSize, type ButtonLook } from './button.js';
export { keyLabel, isMac, macKeys } from './keys.js';

// ---- fields and switches
export { default as Segmented } from './Segmented.svelte';
export type { SegmentOption } from './segmented.js';
export { default as Checkbox } from './Checkbox.svelte';
export { default as Switch } from './Switch.svelte';
export { default as Select } from './Select.svelte';
export type { SelectOption, SelectCustom } from './Select.svelte';
export { default as TextField } from './TextField.svelte';
export { default as TextArea } from './TextArea.svelte';
export { default as NumberField } from './NumberField.svelte';
export { default as TexField } from './TexField.svelte';
export { default as SearchField } from './SearchField.svelte';
export { default as ColourButton } from './ColourButton.svelte';
export { default as Swatches } from './Swatches.svelte';
export { default as Slider } from './Slider.svelte';
export { liveValue } from './live-value.js';
export { paintColourButton } from './paint-colour.js';
export { default as ColourPicker, type ColourPickerModel, type ColourPickerActions } from './ColourPicker.svelte';
export { openColourPicker, DEFAULT_SWATCHES, type ColourPickerOptions, type ColourPickerHandle } from './colour-picker.svelte.js';
export { hsv2rgb, rgb2hsv, hexOf, hexOfHsva, parseColour, setHsvaFromRgb, applyColourField, type Hsva } from './colour-math.js';
export { TX_PLACEHOLDER, TX_TITLE, txPlaceholder, txPlaceholderCaption, txCaption, type TexKind } from './tex-fields.js';
export { texFormat, texFormatKey, applyTexFormat, inMathAt, type TexStyle } from './tex-format.js';

// ---- menus
export { default as Menu } from './Menu.svelte';
export { default as MenuItem } from './MenuItem.svelte';
export { default as ContextMenu } from './ContextMenu.svelte';
export { openContextMenu, closeContextMenu, contextMenuOpen, type ContextMenuOptions } from './context-menu.js';
export { tidy as tidyMenu, type MenuEntry, type MenuItemSpec, type MenuTiles } from './menu.js';
export { positionMenu, positionMenuBelow } from './menu-position.js';

// ---- floating layers: popovers, flyouts, tooltips, the text popup, dialogs, modals, toasts
export { default as Popover } from './Popover.svelte';
export { openPopover, type PopoverOptions, type PopoverHandle } from './open-popover.js';
export { placePopover, pageZoom, type PopoverPlacement } from './popover.js';
export { default as Flyout, closeFlyouts, flyoutOpen, holdFlyout, releaseFlyout, onFlyoutClose } from './Flyout.svelte';
export { default as Tooltip } from './Tooltip.svelte';
export { parseTip, type TipParts } from './tip-text.js';
export { tipLayer, type TipLayer } from './tip-layer.svelte.js';
export { default as TextPopup, type TextPopupKind } from './TextPopup.svelte';
export { openTextPopup, type TextPopupOptions, type TextPopupHandle } from './text-popup.svelte.js';
export { default as Dialog, type DialogModel } from './Dialog.svelte';
export { openDialog, confirmDialog, promptDialog, alertDialog, chooseDialog, askDialog, type DialogOptions, type DialogOverrides } from './services/dialog.js';
export { openModal, closeModal, closeDialogElement, fadeOutDialog } from './modal.js';
export { hintToast, splitHint, type HintKind } from './services/hint-toast.js';
export { mountFrame } from './mount-frame.js';

// ---- panels, lists, toolbars
export { default as Panel } from './Panel.svelte';
export { default as PanelSection } from './PanelSection.svelte';
export { default as FormRow } from './FormRow.svelte';
export { default as Help } from './Help.svelte';
export { default as Badge } from './Badge.svelte';
export { default as EmptyState } from './EmptyState.svelte';
export { default as Tile } from './Tile.svelte';
export { default as TileGrid } from './TileGrid.svelte';
export { default as ListRow } from './ListRow.svelte';
export { default as Toolbar } from './Toolbar.svelte';
export { default as ToolbarGroup } from './ToolbarGroup.svelte';
export { fitToolbar } from './toolbar.js';
export { emptyStateHtml, badgeHtml, splitButtonHtml, type SplitButtonHtml } from './markup.js';
export { escapeHtml } from './html.js';

// ---- an editor's window: palette, code, frame
export { default as Palette } from './Palette.svelte';
export { filterPalette, type PaletteItem, type PaletteCategory } from './palette.js';
export { fitItem } from './fit-item.js';
export { default as CodePane } from './CodePane.svelte';
export { default as CommandPalette, type CommandRow, type CommandPaletteModel } from './CommandPalette.svelte';
export { openCommandPalette, scoreCommand, normaliseSearch, type Command, type CommandPaletteOptions, type CommandPaletteHandle } from './command-palette.svelte.js';
export { default as EditorFrame } from './EditorFrame.svelte';

// ---- the services: each acts on every matching element on the page, kit-drawn or not. A kit component starts the one
// it needs as it mounts; an app that builds the same markup itself starts them once at start.
export { installTooltips, hideTooltip } from './services/tooltip.js';
export { installSelectMenu, setSelectExtras, type SelectExtras } from './services/selectmenu.svelte.js';
export { installSliders } from './services/sliders.js';
export { installSegThumb } from './services/segthumb.js';
