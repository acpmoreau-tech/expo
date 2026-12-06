// https://statics.digitick.com/ext/billetterie5/ressource/composant/CSS5c_Page/js/general.js?v=7086a462cf63b9341a640e6c656191e2
// Association du moteur de broascast Broadcaster avec l'objet Composant
Composant.broadcaster = new Broadcaster();

function OuvrirFenetre(url) {
    window.open(url);
    return false;
}

function disableSubmit(input, texte) {
	if(typeof input == 'object') {
        $(input).data('txtBeforeSubmit', input.value);
		input.disabled=true;
		input.value= texte;
	}
}

// Réactivation des boutons précédemment désactivés
function enableDisabledSubmits() {
    $('input:disabled').each(function() {
        if($(this).data('txtBeforeSubmit')!='undefined') {
            $(this).val($(this).data('txtBeforeSubmit'));
            $(this).attr('disabled', false);
        }
    })
}


// Representation Groupe Option
function resetFormGroup(inputSubmit, texte){
    $("#groupeId").disabled = true;
    $("#groupeId").val('');
    $("#listeGroupeId").disabled = true;
    $("#listeGroupeId").prop('selectedIndex',0);
    // ferme la popup
    $.fancybox.close();
    return false;
}
function DoSubmitGroup(inputSubmit, repId, finaliser, nbUserMin, nbUserMax, other){
    var serializedForm = $('.compTarifDisponible').parent().serialize();
    nbTarif=0;

    $('.selectTarif').each(function(){
        value = $(this).val();
        if (!isNaN(value)){
            nbTarif += Number(value);
        }
    });

    var newForm = serializedForm.replace(/%23/g, '#');

    if(nbUserMax > 0){
        if(nbTarif < nbUserMin || nbTarif > nbUserMax){
            isGrpPopUp = false;
        }else{
            isGrpPopUp = true;
        }
    }else{
        if(nbTarif < nbUserMin){
            isGrpPopUp = false;
        }else{
            isGrpPopUp = true;   
        }
    }

    if(isGrpPopUp){
        $.ajax({
            data: {
                px: 177,
                repId:repId,
                arrayTarif:newForm,
                finaliser:finaliser
            },
            dataType: "json",
            success: function(data, textStatus) {
                // Cache le spinner avant d'ouvrir la fenêtre de la gestion des groupes
                document.getElementById("loadingSpinner").style.display = "none";

                $.fancybox({
                    //'scrolling': 'no',
                    content:data.tmpl
                });
            }
        });
    }else{
        DoSubmit(inputSubmit, finaliser, other);
    }
    return false;
}


function DoSubmit(inputSubmit, texte, otherInputs) {
    if (typeof checkCaptcha === 'function' && !checkCaptcha(inputSubmit, texte, otherInputs)) {
        return false;
    }
    disableSubmit(inputSubmit, texte);
	otherInputs = otherInputs || {};
	for(var i in otherInputs) {
		disableSubmit(otherInputs[i], texte);
	}
    inputSubmit.form.submit();
    return false;
}

function DoSubmitFinal(inputSubmit, texte, otherInputs) {
	disableSubmit(inputSubmit, texte);
	otherInputs = otherInputs || {};
	for(var i in otherInputs) {
		disableSubmit(otherInputs[i], texte);
	}

    // $.ajax({
    //     data: {
    //         px: 177,
    //     },
    //     dataType: "json",
    //     success: function(datas){
    //         console.log(datas);
    //     }
    // });

    inputSubmit.form.action += "&final=true";
    inputSubmit.form.submit();
    return false;
}

function DoSubmitGrpValid(event,inputSubmit, texte, otherInputs, finaliser) 
{
    console.log('test');
    $submitGrp = $('#submitGroup');
    $resetGrp = $('#resetGroup');
    $listGrp = $('#listeGroupeId');
    $nameGrp = $('#groupeId');
    $formGrp = $('#grpFormAjax');
    $errorGrp = $('#errorGroup');
    var message = $('#messagePatientez').text();

    //$submitGrp.click(function(event)
    //{
        // les 2 vide
        if($listGrp.length > 0 && $nameGrp.length > 0 && $listGrp.val() == '' && $nameGrp.val() == ''){
            $errorGrp.show();
            event.preventDefault();
            
        }
        // groupe input uniquement
        if(!($listGrp.length > 0) && $nameGrp.length > 0 && $nameGrp.val() == ''){
            $errorGrp.show();
            event.preventDefault();
            
        }
        // groupe list uniquement
        if(!($nameGrp.length > 0) && $listGrp.length > 0 && $listGrp.val() == ''){
            $errorGrp.show();
            event.preventDefault();
            
        }

        if(($listGrp.length > 0 && $listGrp.val() != '') || ($nameGrp.length > 0 && $nameGrp.val() != '')){
            $errorGrp.hide();
            $submitGrp.attr('value', message);
            $submitGrp.attr('disabled', true);
            $resetGrp.attr('value', message);
            $resetGrp.attr('disabled', true);

            // validation
            disableSubmit(inputSubmit, texte);
            // Mise en place du spinner une fois avoir saisi le nom du groupe valide
            document.getElementById("loadingSpinner").style.display = "block";
            otherInputs = otherInputs || {};
            for(var i in otherInputs) {
                disableSubmit(otherInputs[i], texte);
            }
            if(finaliser){
                inputSubmit.form.action += "&final=true";    
            }
            inputSubmit.form.submit();
        }

    //});
    $listGrp.change(function(event){
        if($listGrp.val() != ''){
            $nameGrp.val('');
            $errorGrp.hide();
        }
    });
    $nameGrp.focus(function(event){
        $listGrp.prop('selectedIndex',0);
    });
    $nameGrp.on('keyup',function() {
        if($(this).val() != ''){
            $errorGrp.hide();
        }
    });    
    
    return false;
}


function Rediriger(url) {
    window.location.replace(url);
}

function EnvoyerMail() {
	var strMailTo =  'mailto:' + 'info' + '@' + 'digitick' + '.' + 'com';
    	location.href = strMailTo;
}

function EnvoyerMailMiseEnVente() {
var strMailTo =  'mailto:' + 'mev' + '@' + 'digitick' + '.' + 'com';
	location.href = strMailTo;
}

function OuvrirPopup(url, nom, height, width) {
	var topPosition = (screen.height - height) / 2;
	var leftPosition = (screen.width - width) / 2;

	window.open(url, nom, "width="+width+", height="+height+", top="+topPosition+", left="+leftPosition+", toolbar=no, menubar=no, scrollbars=no, resizable=no, location=no, directories=no, status=no");
}

function interdireFrappeGuillemet(event) {
    if (event.keyCode) { // IE
        if (event.keyCode == 34 || event.keyCode == 39)  event.returnValue = false;
    }
    else if (event.which) { // Firefox, Chrome, Safari, etc.
        if (event.which == 34 || event.which == 39) return false;
    }
}

function numberFormatFrancais(value, afficherDecimalesZero) {
    if( typeof( afficherDecimalesZero ) == "undefined" || currencySymbol == "XPF") {
        afficherDecimalesZero = false;
    }
	if ( ( (value * 100) % 100 == 0 ) && !afficherDecimalesZero ) {
		return value;
	}
	var nb = value.toFixed(2) + '';
	return nb.replace('.',',');
}

function addExternalJSNode(id, url, async){
    var js, fjs=document.getElementsByTagName("script")[0];
    if(!document.getElementById(id)) {
        js=document.createElement("script");
        js.id=id;
        js.src=url;
        if(async) {
            js.async=true;
        }
        fjs.parentNode.insertBefore(js, fjs);
    }
}

// Nécessité de charger Impromptu dans la page appelant cette fonction !
// Ex: $page->addJS('jquery/plugins/jquery-impromptu.3.1.min');
function displayPrompt(title, htmlContent, properties) {
    if(htmlContent.length > 0 && typeof properties == "object"){
        // Creation du titre
        popInTitleHtml = "<div class=\"popUpTitle\">"+title+"</div>";

        var prefix = "";

        if(properties.prefix && properties.prefix.length > 0){
            prefix = properties.prefix;
        }

        // Fonction qui englobe le titre et la croix dans une div
        properties.loaded = function(){
            $("."+prefix+"close").html("");
            $("."+prefix+"close").wrap("<div id=\"popUpTitleContainer\" class=\"popUpTitleContainer\" />");
            $("."+prefix+"close").before(popInTitleHtml);
        }

        // Affichage de la popUp avec impromptu
        $.prompt(htmlContent, properties);
    }
}


/*****************************************************************************************
 * FONCTION PERMETTANT de GERER la nouvelle page de paiement
 *****************************************************************************************/
function initClickNouvellePagePaiement(){
    if($('#moyenPaiement.newTemplate').length > 0){
        $('#moyenPaiement.newTemplate').find('img').click(function(){
            var moyenPaiement = $(this).attr("id");
            switch(moyenPaiement){
                case 'moyenPaiementCB_0':
                case 'moyenPaiementCB_1':
                case 'moyenPaiementCB_2':
                case 'moyenPaiementCB_3':
                    var typeCarte = moyenPaiement.split("_");
                    typeCarte = parseInt(typeCarte[1]);
                    $parent = $('#typeCB').parents(".newTemplate:first");
                    
                    if($parent.attr("class") == 'compPaiementBuyster newTemplate'){
                        $inputRadio = $parent.children().find('input[name="typePaiement"]');
                        
                        switch(typeCarte){
                            case 0:
                                $inputRadio.val(['Carte Bleue']);
                                $('#typeCB').val(typeCarte);
                            break;
                            case 1:
                                $inputRadio.val(['Visa']);
                                $('#typeCB').val(typeCarte);
                            break;
                            case 2:
                                $inputRadio.val(['Mastercard']);
                                $('#typeCB').val(typeCarte);
                            break;
                            case 3:
                                $inputRadio.val(['E-Carte Bleue']);
                                $('#typeCB').val(typeCarte);
                            break;
                        }
                        $parent.show()
                               .siblings().hide();
                        $parent.find(':not(.buyster').show()
                               .find('.buyster').hide();
                    }else{
                        $('#typeCB').val(typeCarte);
                        $parent.show()
                               .siblings().hide();    
                    }
                    
                    
                break;
                case 'moyenPaiementPaypal':
                    $('.compPaiementPaypal').show()
                                            .siblings().hide();
                break;
                case 'moyenPaiementBuyster':
                    $compPaiementBuysterChildren = $('.compPaiementBuyster').children();
                    $compPaiementBuysterChildren.find('input[name="typePaiement"]').val(['Buyster']);
                    /*$compPaiementBuysterChildren.find('.buyster').show()
                                                                 .siblings().hide();*/
                    $('.compPaiementBuyster').show()
                                             .siblings().hide();

                    $compPaiementBuysterChildren.find('.buyster').show()
                                                                 .siblings().hide();

                break;

            }
        });    
    }
}
