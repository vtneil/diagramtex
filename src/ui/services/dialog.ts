// The kit's dialogs as the app has always called them: TD.confirm, TD.prompt, TD.alert, TD.choose, TD.ask and
// TD.dialog (@diagramtex/kit, services/dialog.ts, draws and runs them).
import { openDialog, confirmDialog, promptDialog, alertDialog, chooseDialog, askDialog } from '@diagramtex/kit';
import { runtime as TD } from '../../runtime';
TD.dialog = openDialog;
TD.confirm = confirmDialog;
TD.prompt = promptDialog;
TD.alert = alertDialog;
TD.choose = chooseDialog;
TD.ask = askDialog;
