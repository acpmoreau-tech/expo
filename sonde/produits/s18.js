// https://statics.digitick.com/ext/billetterie5/ressource/js/initClosure.js?v=7086a462cf63b9341a640e6c656191e2
//fix pour utiliser a la fois la version en cours de jquery sur la billetterie 5 (version 1.4.2) et la nouvelle version 1.6 pour l'affichage des tooltip
var jQueryOld;
var jQueryOld2;
var jQueryLastClosure;

//Récupère l'ancienne déclaration de jquery permettant d'appeler une version plus récente
jQueryOld       = $;
jQueryOld2      = window.jQuery;
window.jQuery   = undefined;
window.$        = undefined;                  
