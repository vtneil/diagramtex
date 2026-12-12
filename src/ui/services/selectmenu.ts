// The kit's menu for every select element, started where the app has always started it. Selects in the properties
// panel and the Export popover open their menus leftwards, lined up with their right edge.
import { configureKit, installSelectMenu } from '@diagramtex/kit';
configureKit({ menusEndWithin: '#props, .exp-pop' });
installSelectMenu();
