// Entry point of the kit catalog (public/kit.html), built by the dev server only: the kit's own catalog page
// (packages/kit/catalog) with what TextPopup leans on in the app behind it, as the app loads it: maths and prose
// parsing, the input mode (MathLive), LaTeX highlighting and autocomplete, the app's Thai for the demo captions.
import { mount } from 'svelte';
import { restoreLocale } from '../i18n';
import '../domain/mathengine';
import '../domain/shapes';
import './services/mathinput';
import './services/texhighlight';
import './services/texcomplete.svelte';
import './services/dialog';
import Catalog from '../../packages/kit/catalog/Catalog.svelte';
restoreLocale();
mount(Catalog, { target: document.body });
