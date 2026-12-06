// https://statics.digitick.com/ext/billetterie5/ressource/composant/CSS5c_ChoixLangue/js/general.js?v=7086a462cf63b9341a640e6c656191e2
function ChoixLangue(params) {
	Composant.call(this, params);
	
	this.url = '';
	this.typeObjet = '';	
}

ChoixLangue.prototype = new Composant();

ChoixLangue.prototype.initClick = function() {
	$(this.id + " a.currentLangue")
        .click(function(e) {
            $(this).parents(".dataContentComposants").eq(0).toggleClass("dropped");
            e.defaultPrevented();
        });
};
