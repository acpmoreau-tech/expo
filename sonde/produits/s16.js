// https://statics.digitick.com/ext/billetterie5/ressource/js/endClosure.js?v=7086a462cf63b9341a640e6c656191e2
//Permet de récupérer la nouvelle version de jQuery avec le ou les plugins utilisés et de restaurer l'ancienne version de jQuery avec les plugins définis 
jQueryLastClosure = $.noConflict(true);
window.$        = jQueryOld;
window.jQuery   = jQueryOld2;
