// The kit's tooltips, started where the app has always started them (src/main.ts keeps the order), and the two
// hooks the app's own code reaches them by: TD.tooltip.hide() and TD.macKeys (shortcuts as a Mac writes them).
import { installTooltips, hideTooltip, macKeys } from '@diagramtex/kit';
import { runtime as TD } from '../../runtime';
TD.macKeys = macKeys;
TD.tooltip = { hide: hideTooltip };
installTooltips();
