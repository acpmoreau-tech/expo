// https://statics.digitick.com/ext/billetterie5/ressource/js/libNouveauParcoursAchat.js?v=7086a462cf63b9341a640e6c656191e2
/******************************************************************************
 * LIBRAIRIE REGROUPANT DIVERSES FONCTIONS UTILES AU NOUVEAU PARCOURS D ACHAT
 *****************************************************************************/


/************************** PAGE RECAP FACTORISE *****************************************/

/**
 * MAJ du montant total sur la page de recap panier factorisee
 */
function initClickAnnulation (){
	var montantBillets = $('.compPanier.nouveauParcours').find('.montantTotalPanier').html(); 
	var montantAssurance = $('.compAssuranceAnnulation.nouveauParcours').find('#assuranceMontant').html();
	montantBillets = montantBillets.replace(",", ".");
	montantAssurance = (montantAssurance != null)? montantAssurance.replace(",", ".") : 0;
	montantBillets = parseFloat(montantBillets) * 100;
	montantAssurance = parseFloat(montantAssurance) * 100;
	$('input[name="choixAssuranceReponse"]').change(function(){
	
		var montant = montantBillets;
		if($(this).is(":checked")){
			if($(this).val() == "1"){
				montant += montantAssurance;
			}else{
				montant = montantBillets;
			}
			$('#montantTotalRecap').html(montant / 100);
		}
	});
}

/**
 * Gestion du click sur le bouton ajouter panier
 */
function initClickAjoutPanier(){
	$('#submitAssurancePanier').click(function(){
		if($('input[name="choixAssuranceReponse"]').val() == "1"){
			ajoutAssurancePanier();
		}
	});
}

/**
 * Gestion du click sur le bouton valider panier
 */
function initClickValiderFinal(){
	$('#submitAssurance').click(function(){
		document.location.href=postedUrl + '&submitRecapCommande=true';

	});
}

/**
 * Gestion du click sur le bouton de suppression d une ligne tarif de recap panier
 * Si on ne factorise pas le panier par tarif, on utilise la gestion de l'ancien parcours
 */
function initClickSupBilletTarif(){

    if (!factorisePanierNouveauParcours) {
        return;
    }

    $('.supRecapPanier').unbind('click').click(function(){
		
		//on recup l id de la rep + tarif
		var attrId = $(this).attr("id"); 
		var str = attrId.split("_");
		var repId = attrId.substr(21, str[0].length - 21);
		var tarifId = str[1];
		//appel ajax pour supprimer du panier les billets correspondants
		$.ajax({
	        data: {
	            px:         1,
	            action:     "supByTarif",
	            repId:    	repId,
	            tarifId:    tarifId,
	            panier: 	true,
	            isEtape2:   (globalsParameters["PAGE"] == globalsParameters["PAGE_MOD_ETAPE_2"])
	        },
	        dataType: 'json',
	        success: function(data, textStatus) {
	       		if(data.success){
	       			$('#detailBilletRepTarif' + repId + '_' + tarifId).remove();
	       		}
	       		window.location.reload();
	        }
	    });

	});
}

/************************** PAGE IDENTIFICATION *****************************************/

/**
 * Gere l action click sur le bouton "Nouveau client" permettant 
 * d afficher le composant Nouveau client
 */
function afficheNouveauClient(mail){
	$('.compDejaClient').find('.afficheNouveauClient').click(function(){
		$(this).hide();
		$('.compDejaClient').hide();
		$('.compNouveauClient').show();
		$('.compInvite').show();
        $('.champsRequis').show();
		$('.compNouveauClient').find('.afficheDejaClient').show();
		if(typeof(mail) != 'undefined' && mail.length > 0){
			$('.compNouveauClient #nouveaumail').val(mail);
		}else{
			$('.compNouveauClient #nouveaumail').val($('#dejamail').val());
		}
	});
}

/**
 * Gere l action click sur le bouton "Deja client" permettant 
 * d afficher le composant Deja client
 */
function afficheDejaClient(mail){
	$('.compNouveauClient').find('.afficheDejaClient').click(function(){
		$(this).hide();
		$('.compNouveauClient').hide();
		$('.compInvite').hide();
        $('.champsRequis').hide();
		$('.compDejaClient').show();
		$('.compDejaClient').find('.afficheNouveauClient').show();
		if(typeof(mail) != 'undefined' && mail.length > 0){
			$('.compDejaClient #dejamail').val(mail);
		}else{
			$('.compDejaClient #dejamail').val($('#nouveaumail').val());
		}
	});
}



//Initialisation de diverses fonctions
function init(){
	initClickValiderFinal();
	initClickAnnulation();
	initClickSupBilletTarif();
	afficheNouveauClient();
	afficheDejaClient();
}
