// The catalog on its own (npm run catalog): nothing but what the package gives an app. DiagramTeX's dev server shows
// the same page with the app's services behind it (src/ui/kit-catalog.ts).
import '../src/styles/index.css';
import { mount } from 'svelte';
import { configureKit } from '../src/index.js';
import Catalog from './Catalog.svelte';
configureKit({ language: /^th(?:-|$)/i.test(navigator.language) ? 'th' : 'en' });
mount(Catalog, { target: document.body });
