// The switches' sliding knob (the kit's services/segthumb.ts), started where the app has always started it, with the
// app's own tracks named besides the kit's: the properties panel's, the TeX engine and input boxes', the file panel's
// and the colour picker's tabs.
import { configureKit, installSegThumb } from '@diagramtex/kit';
configureKit({ switchTracks: '#props .seg-ctl, #engineBox .eng-seg, #inputBox .eng-seg, .fp-seg, .cp-tabs' });
installSegThumb();
