// https://statics.digitick.com/ext/billetterie5/ressource/composant/CSS5c_Compte/js/general.js?v=7086a462cf63b9341a640e6c656191e2
function Compte(params) {
	Composant.call(this, params);

	this.loginId = '';
	this.passwdId = '';
    this.defaultLogin = '';
    this.defaultPasswd = '';
	this.fieldLogin = false;
    this.fieldPasswd = false;
}

Compte.prototype = new Composant();

Compte.prototype.setLoginFieldId = function(lId) {
	this.loginId = lId;
};

Compte.prototype.setPasswordFieldId = function(lId) {
	this.passwdId = lId;
};

Compte.prototype.init = function() {
	if(this.loginId != '') {
		$('#compCompte' + this.numero + ' input#' + this.loginId).attr('placeholder', this.defaultLogin);
	}
	if(this.passwdId != '') {
		$('#compCompte' + this.numero + ' input#' + this.passwdId).attr('placeholder', this.defaultPasswd);
	}
	$('#compCompte' + this.numero + ' input#formSubmit')
		.val('OK')
		.attr('onclick', 'return DoSubmit(this,"OK");')
        .click(function() { return DoSubmit(this, "OK");});
};

Compte.prototype.doLogin = function() {
    if (this.fieldLogin) {
        document.forms["loginForm"].submit();
    }
    return false;
};

Compte.prototype.emptyField = function(ctrl) {
	if (ctrl.attr('id') == this.loginId) {
		if (this.fieldLogin == false) {
			ctrl.val("");
			this.fieldLogin = true;
		}
	}
	else if (ctrl.attr('id') == this.passwdId) {
		if (this.fieldPasswd == false) {
			ctrl.val("");
			this.fieldPasswd = true;
		}
	}
};

Compte.prototype.fillField = function(ctrl) {
    if (ctrl.val() == "") {
        if (ctrl.attr('id') == this.loginId) {
            this.fieldLogin = false;
            ctrl.val(this.defaultLogin);
        }
        else if (ctrl.attr('id') == this.passwdId) {
            this.fieldPasswd = false;
            ctrl.val(this.defaultPasswd);
        }
    }
};

Compte.prototype.alertPertePanier = function(type){
    var that = this;
    displayPrompt( globalsTexts["COMPTE"].TITRE , globalsTexts["COMPTE"].TEXTE ,
                   { buttons:{Oui:true, Non:false},
                     prefix:'panierPopUp' , top: "35%",
                     callback: function compteCallBack(e,v,m,f){
                                                                    if(e==true){
                                                                        if(type == 'modeBouton'){
                                                                            //composant en mode bouton
                                                                            // recuperation du lien compte de facon dynamique
                                                                            // permet de recuperer les click tag dans le cas sfr
                                                                            var lienCompte = $(  that.id + " .compteBouton a").attr("href");
                                                                            window.location = lienCompte;
                                                                        }
                                                                        else if(type == 'modeConnected'){
                                                                            //composant en mode div span connecté
                                                                            // recuperation du lien compte de facon dynamique
                                                                            // permet de recuperer les click tag potentiel
                                                                            var lienCompte = $( that.id +  " .liensdigiticks a").attr("href");
                                                                            window.location = lienCompte;
                                                                        }
                                                                    }
                                                               }
                   } );
};
