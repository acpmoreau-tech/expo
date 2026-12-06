// https://statics.digitick.com/ext/billetterie5/ressource/composant/CSS5c_Panier/js/general.js?v=7086a462cf63b9341a640e6c656191e2

function Panier(params) {
    Composant.call(this, params);

    this.cartId = null;
    this.boutonDropdown = 0;     // Est-ce que le panier est en mode bouton "dropdown" ?
    this.timeoutDropdown = 3000; // Temps au bout duquel un panier vide va se fermer aprï¿½s un vidage global
    this.infoPorteur = {};
    this.timer;
    this.delay = 500;
    this.minutes = 0;
    this.secondes = 0;
    this.timeoutPanier;
    this.enableScrollPanier = 0;

    this.stack = [];
}

Panier.prototype = new Composant();
Panier.prototype.constructor = Panier;

Panier.prototype.getCountPlaces = function(filtre) {
    var count = 0;

    for(billet in this.stack){
        if(filtre['representation'] != 'undefined' && filtre['representation'] == this.stack[billet]['representation']) {
            count++;
        }
        else if(filtre['evenement'] != 'undefined' && filtre['evenement'] == this.stack[billet]['evenement']) {
            count++;
        }
        else if(filtre == null) {
            count++;
        }
    }

    return count;
}

Panier.prototype.addEventsHolderFields = function( datasPorteur ){

    // Permet de garder le contexte
    var ctx = this;

    // CodeHtml de l'input stockant les info porteurs
    var inputDataPorteurPanierDetailHtml = "";

    // Creation de chaque ligne d'info porteur
    if(datasPorteur.length != 0){
        for(var panierDetailId in datasPorteur){
            // Creation du Dom pour le POST
            inputDataPorteurPanierDetailHtml += "<input type='hidden' name='dataPorteurPanierDetail["+panierDetailId+"][0]' value='"+datasPorteur[panierDetailId]['nom']+"' />";
            inputDataPorteurPanierDetailHtml += "<input type='hidden' name='dataPorteurPanierDetail["+panierDetailId+"][1]' value='"+datasPorteur[panierDetailId]['prenom']+"' />";
        }
    }

    // Ajout de l'input qui stocke les informations des porteurs
    $(".compDejaClient .dataContentComposants form table").prepend(inputDataPorteurPanierDetailHtml);
    $(".compNouveauClient .dataContentComposants form table").prepend(inputDataPorteurPanierDetailHtml);

    // Permet de verifier le premier coup si une valeur est settï¿½e
    $("input[id^=nom_],input[id^=prenom_]").each(function(){
        if($(this).val().length > 0){
            $(this).addClass('filled');
        }
    });

    // Ajout de l'event keyUp sur les panier detail
    $("input[id^=nom_],input[id^=prenom_]").keyup(function(){
        ctx.dataPorteurTimeOut($(this).attr('id'));
    });

    // Ajout de blur sur les panier detail
    $("input[id^=nom_],input[id^=prenom_]").blur(function(){
        ctx.dataPorteurTimeOut($(this).attr('id'), true);
    });
}

Panier.prototype.updateDataPorteur = function( idElement ){
    if(idElement.length > 0){
        // Creation du selecteur
        idElement = "#"+idElement;

        // Rï¿½cupï¿½ration de la valeur
        var dataField = $(idElement).val();

        // Permet de changer le design si rempli ou vide
        if(dataField.length > 0){
            $(idElement).addClass('filled');
        }else{
            $(idElement).removeClass('filled');
        }

        // Rï¿½cupï¿½ration de l'id panier detail
        var strSplitted = $(idElement).attr('id').split('_');
        idPanierDetail = strSplitted[1];

         // Nom du champ
        var nameFieldPorteur = $(idElement).attr('id').split('_', 1);

        // Vï¿½rification du type idPanierDetail
        if(parseInt(idPanierDetail) > 0 && nameFieldPorteur.length > 0){
            // Construction du name
            var fieldName = 'dataPorteurPanierDetail['+idPanierDetail+']['+(nameFieldPorteur[0] == "prenom"? 1 : 0) +']';

            // Mise a jour du champ
            if($("input[name='"+fieldName+"']").length > 0){
                $("input[name='"+fieldName+"']").val(dataField);
            }
        }
    }
}

Panier.prototype.dataPorteurTimeOut = function( idElement, forceRename ){
    // Permet de garder le contexte
    var that = this;
    if(idElement.length > 0){
        // Initialisation du parametre si il n'existe pas
        if (typeof forceRename == "undefined") {
            forceRename = false;
        }

        // Supression des timeout existant
        if(!forceRename){
            window.clearTimeout(this.timer);
        }

        // On ne renomme pas ï¿½ chaque keyUp
        this.timer = window.setTimeout(function() {that.updateDataPorteur(idElement);}, this.delay);
    }
}

Panier.prototype.loadResumePanier = function() {
    $(this.id + " .resumePanier").html("<img src='" + globalsParameters["URL_CACHE_BILLETTERIE"] + "/ressource/image/indicator.gif' alt='...' />");
};

Panier.prototype.viderPanier = function() {
    $(this.id + " .resumePanier").remove();
    $(this.id + " .dataContentComposants").html(
        "<div class='infoPanier'>" +
            "<img src='" + globalsParameters["URL_CACHE_BILLETTERIE"] + "/ressource/image/indicator.gif' alt='...' /><span>" + globalsTexts["panier"][0] + "</span>" +
        "</div>"
    );
    $(this.id + " .supPanier").remove();

    // Pour conserver le contexte
    var ctx = this;
    $.ajax({
        data: {
            px:     1,
            action: "sup",
            panier: 1,
            isEtape1Recap: (typeof afficherRecapPanierEtape1 !== 'undefined' && afficherRecapPanierEtape1)
        },
        xhrFields: {
            withCredentials: true
        },
        dataType: 'json',
        success: function(data, textStatus) {
            ctx.stack = 0;

            $(ctx.id + " .infoPanier").html(globalsTexts["panier"][3]);
            $(ctx.id + " .titleComposants span:first").attr("class","titlePanier");
            $('#compTarifDisponible1 table.listeTarifs span.champLabel').remove();
            var delaiValiditePanier =  $('.titleComposants .delaiValiditePanier');
            if(delaiValiditePanier && delaiValiditePanier.length > 0){
                delaiValiditePanier.remove();
            }

            // Representation Groupe Option
            $(ctx.id + " .titlePanierGroupe").remove();

            ctx.cacheDialoguePanier();
            ctx.panierVide();
            ctx.noticeUpdate();

            // redirection
            if(phptojs.isset(data.redirect)) {
                window.location.href = data.redirect;
            }
        }
    });
};

Panier.prototype.supRenommageBillet = function(recapId, sha1Groupe, repId){

    // DÃ©sactiver tous les boutons de suppression
    var buttons = $('.compRenommageBillet .headerComposants .footerComposants .contentComposants .dataContentComposants .listeRenommageBillet .renommageBillet button.renommageBilletSupp');
    buttons.addClass('disabled-temp');
    buttons.attr('disabled', 'disabled');

    // DÃ©saction du bouton de validation
    var $button = $('#validEtape2RenommageBilletSubmit');
    $button.attr('disabled', 'disabled');

    // DÃ©saction de la soumission du formulaire
    var $form = $('form#renommageBilletForm');
    var blockSubmit = function() {
       return false;
    };
    if ($form.data('onSubmit') != 1) {
        // On greffe le listener " blockSubmit " une seule fois au formulaire.
        $form.data('onSubmit', 1);
        $('form#renommageBilletForm').bind('submit', blockSubmit);
    }
    var ctx = this;
    $.ajax({
        data: {
            px: 178,
            repId:repId,
            grpSha1:sha1Groupe
        },
        dataType: "json",
        success: function(data, textStatus) {
            if(data.success){
                var supGroup = confirm (data.message);
                if (supGroup){
                    var sha1Groupe = data.grpsha1;
                    var isGroupe = true;
                    ctx.proceedCheckThenDelete(recapId, null, isGroupe, sha1Groupe);
                }
            }else{
                var isGroupe = false;
                var sha1Groupe = false;
                ctx.proceedCheckThenDelete(recapId, null, isGroupe, sha1Groupe);
            }
            // RÃ©activer tous les boutons de suppression aprÃ¨s 3 secondes
            setTimeout(function() {
                buttons.removeAttr('disabled');
                buttons.removeClass('disabled-temp');
            }, 5000); // DÃ©lai de 5 secondes

            // Reactivation du bouton de validation
            $button.removeAttr('disabled');

            $form.data('onSubmit', 0);
            // Suppression de l'ecouteur sur l evenement submit
            $('form#renommageBilletForm').unbind('submit', blockSubmit);
        }
    });
};


Panier.prototype.supRecapPanier = function(recapId, isProduit, isGroupe, sha1Groupe) {

    this.loadResumePanier();
    isProduit = isProduit ? isProduit : false;

    // Representation Groupe Option
    isGroupe = isGroupe ? isGroupe : false;

    // Pour conserver le contexte
    var ctx = this;
    $.ajax({
        data: {
            px:         1,
            action:     "sup",
            recapId:    recapId,
            produit:    isProduit,

            // Representation Groupe Option
            isGroupe:     isGroupe,
            sha1Groupe: sha1Groupe,

            isEtape2:   (globalsParameters["PAGE"] == globalsParameters["PAGE_MOD_ETAPE_2"]),
            isEtape1Recap: (typeof afficherRecapPanierEtape1 !== 'undefined' && afficherRecapPanierEtape1)
        },
        dataType: 'json',
        success: function(data, textStatus) {

            if(data.erreur.length > 0) {
                if(typeof(window['dialogue1']) != "undefined") {
                    dialogue1.display( data.erreur );
                }
                $(ctx.id + " .resumePanier").html(data.resumePanier);
            }
            else {
                if(phptojs.isset(data.redirect)) {
                    window.location.href = data.redirect;
                }
                else {

                    ctx.stack = data['panier'];

                    if(phptojs.isset(data.panierVide)) {
                        var delaiValiditePanier =  $('.titleComposants .delaiValiditePanier');
                        if(delaiValiditePanier && delaiValiditePanier.length > 0){
                            delaiValiditePanier.remove();
                        }
                        $(ctx.id + " .resumePanier").remove();
                        $(ctx.id + " .dataContentComposants").html(
                            "<div class='infoPanier'>" +
                                globalsTexts["panier"][3] +
                            "</div>"
                        );
                        $(ctx.id + " .supPanier").remove();


                        // Representation Groupe Option
                        $(ctx.id + " .titlePanierGroupe").remove();

                        ctx.panierVide();

                        // renommage
                        if(typeof(window['renommageBillet1']) != "undefined") {
                            RenommageBillet.videBillets();
                        }

                    }
                    else {

                        // renommage
                        if(typeof(window['renommageBillet1']) != "undefined") {
                            RenommageBillet.supBillets( data.listeIdSupprime, data.groupe );
                        }

                        $.each(data.listeIdSupprime, function() {
                            // ajout du D pour "delete", on met le recapPanier de cotï¿½ (-->recapPanierD) pour pas qu'il y ait un conflit d'id entre 2 recapPanier le temps que le jquery supprime le premier
                            $(ctx.id + " #recapPanier" + this).attr("id","recapPanier" + this + "D").slideUp("fast", function() {
                                $(this).remove();
                            });
                        });

                        $.each(data.listeIdReIndent, function(idAvant) {
                            $(ctx.id + " #recapPanier" + idAvant).attr("id","recapPanier" + this);
                        });

                        $(ctx.id + " .resumePanier").html(data.resumePanier);
                        $(ctx.id + " .totalPanier").html(data.totalPanier + "&nbsp;&euro;");
                        ctx.panierNonVide();
                        ctx.updatePanier();
                    }

                    ctx.noticeUpdate();

                    $(ctx.id + " .titleComposants span:first").attr("class","titlePanierVide");
                    ctx.cacheDialoguePanier();
                }
                if(typeof rafraichirNbPlaces === 'function') {
                    rafraichirNbPlaces();
                }
            }

        }
    });
};

Panier.prototype.cachePanier = function() {

    if(this.boutonDropdown == 0) {
        $(this.id + " .listeRecapPanier").hide();
        $(this.id + " .fraisModeDeDiffusion").hide();
    }
    else {
        $(this.id + " .dataContentComposants").slideUp("fast");
        $(this.id).removeClass("compPanierDropDown");
    }
    $(this.id + " .cachePanier span").html(globalsTexts["panier"][1]);
    $(this.id + " .cachePanier").attr("class","deroulePanier");
};

Panier.prototype.deroulePanier = function() {

    if(this.boutonDropdown == 0) {
        $(this.id + " .listeRecapPanier").show();
    }
    else {
        $(this.id + " .dataContentComposants").slideDown("fast");
        $(this.id).addClass("compPanierDropDown");
    }

    $(this.id + " .fraisModeDeDiffusion").show();
    $(this.id + " .deroulePanier span").html(globalsTexts["panier"][2]);
    $(this.id + " .deroulePanier").attr("class","cachePanier");
    if(this.enableScrollPanier == 1) {
        this.redrawPanier();
    }
};

Panier.prototype.scrollerPanier = function() {
    if ($(this.id + " .deroulePanier").length > 0) {
        this.deroulePanier();
    }
    else {
        this.cachePanier();
    }
};

Panier.prototype.updatePanier = function() {
    this.loadResumePanier();

    // Pour conserver le contexte
    var ctx = this;
    $.ajax({
        data: {
            px:     1,
            action: "update",
            panier: 1
        },
        dataType: 'json',
        success: function(data, textStatus) {
            // Remplacement du composant existant
            $(ctx.id).after(data.htmlContainer).remove();
            ctx.initRecapPanier(data['panier']);
            ctx.noticeUpdate();
            if(ctx.enableScrollPanier == 1) {
                ctx.redrawPanier();
            }
            //DGT-31436 dÃ©plier le panier Ã  chaque fois qu'on selectionne un siÃ¨ge ou qu'on supprime un billet
            ctx.deroulePanier();
        }
    });
};

/**
 * Initialise un element du panier
 */
Panier.prototype.initRecapPanier = function (panier) {
    var ctx = this;

    ctx.stack = panier;

    // Bouton "supprimer"
    $(this.id + " .lienSupRecapPanier").unbind("click").click( function () {

        // Representation Groupe Option
        var ctx2 = this;
        var grpSha1 = $(this).attr("dgtgrpsha1");
        var repId = $(this).attr("dgtrepid");

        $.ajax({
            data: {
                px: 178,
                repId:repId,
                grpSha1:grpSha1
            },
            dataType: "json",
            success: function(data, textStatus) {
                if(data.success){
                    var supGroup = confirm (data.message);
                    if (supGroup){
                        var sha1Groupe = data.grpsha1;
                        var isGroupe = true;
                        ctx.proceedCheckThenDelete( $(ctx2).parents(".recapPanier:first").attr("id").replace(/^recapPanier([0-9]+)$/, '$1'), isProduit, isGroupe, sha1Groupe);
                    }
                }else{
                    var isProduit = $(ctx2).parents(".bottomRecapPanier:first").siblings(".infosRecapPanierProduit").length > 0;
                    var isGroupe = false;
                    var sha1Groupe = false;
                    ctx.proceedCheckThenDelete( $(ctx2).parents(".recapPanier:first").attr("id").replace(/^recapPanier([0-9]+)$/, '$1'), isProduit, isGroupe, sha1Groupe);
                }
            }
        });
        //var isProduit = $(this).parents(".bottomRecapPanier:first").siblings(".infosRecapPanierProduit").length > 0;
        //ctx.supRecapPanier( $(this).parents(".recapPanier:first").attr("id").replace(/^recapPanier([0-9]+)$/, '$1'), isProduit );
    } );

    ctx.manageTimeoutPanierValide();
    if(ctx.enableScrollPanier == 1) {
        ctx.redrawPanier();
    }
};


Panier.prototype.cacheDialoguePanier = function() {
    $(".compDialoguePanier").slideUp("fast", function() {
        $(this).remove();
    });
};

Panier.prototype.updateDialoguePanier = function() {
    $("#compDialogue1").attr("class", "compDialoguePanier");
};

Panier.prototype.panierVide = function() {
    $(this.id).attr("class","compPanierVide");

    if(this.boutonDropdown == 1) {
        var ctx = this;
        setTimeout(function() { ctx.cachePanier(); }, this.timeoutDropdown);
    }
};
Panier.prototype.panierNonVide = function() {
    $(this.id).attr("class","compPanier");
};

/**
 * Retourne le nombre d'elements dans le panier
 * @return {number}
 */
Panier.prototype.getNbElements = function () {
    return $(this.id + " .recapPanier").length;
};

/**
 * Notifie des composants d'une mise a jour du panier
 */
Panier.prototype.noticeUpdate = function () {
    // Choix sur plan (mise a jour)
    try {
        if (    window.choixSurPlan1 != null
            &&  window.choixSurPlan1.map != null
            &&  window.choixSurPlan1.map.constructor == Map
        ) {
            window.choixSurPlan1.map.event( window.choixSurPlan1.map.events.CartUpdated );
        }
    } catch (e) {}
};


Panier.prototype.manageTimeoutPanierValide = function() {
    //recuperation des minutes
    this.minutes  =  $(this.id + " .delaiValiditePanier #panierMinutes").html();
    //recuperation des secondes
    this.secondes = $(this.id + " .delaiValiditePanier #panierSecondes").html();
    //decrementation compteur
    if(!this.timeoutPanier) {
        this.timeoutPanier = setInterval(function(){decrementTimeoutPanier()}, 1000);
    }

    var that = this;

    function decrementTimeoutPanier() {
        if( that.minutes>0 || that.secondes>0 ){
            that.secondes = that.secondes-1;
            if( that.secondes <= 0 ){
                that.secondes = 59;
                that.minutes = that.minutes - 1;
            }

            if(that.minutes < 0 ){
                that.secondes = 0;
                that.minutes = 0;
                clearInterval(that.timeoutPanier);
            }
            //affichage du compteur a jour
            $(that.id + " .delaiValiditePanier #panierMinutes").html( that.minutes );
            $(that.id + " .delaiValiditePanier #panierSecondes").html( that.secondes );
        }
    }

};

Panier.prototype.redrawPanier = function() {
    var heightOfWindow = $(window).height();
    var heightOfCompte = $(" #compCompte1").height();
    var heightOfHeader = $(" #compHeader1").height();
    var heightOfPanier = $(" .listeRecapPanier").height();
    var heightOfTotal = $(" .totalValiderPanier").height();
    var heightOfSupPanier = $(" .supPanier").height();
    var heightTotal = heightOfCompte + heightOfHeader + heightOfPanier + heightOfTotal + heightOfSupPanier + 30; //Les 30px sont pour tenir en compte l'affichage du lien "Vider le panier"
    if(heightOfWindow <= heightTotal) {
        var newHeightPanier = heightOfWindow - heightOfCompte - heightOfHeader - heightOfSupPanier - heightOfTotal - 30 ;
        $(this.id + " .listeRecapPanier").height(newHeightPanier);
        $(this.id + " .listeRecapPanier").addClass( "bigPanier" );
        $(this.id + " .bigPanier").css("max-height",$(window).height());
    }
};

Panier.prototype.proceedCheckThenDelete = function (recapId, isProduit, isGroupe, sha1groupe) {
     var ctx = this;
     $.ajax({
         data: {
             px: 1,
             action: 'checkCascadeDeleteAjoutAuto',
             recapId: recapId
         },
        dataType : 'json',
         success : function (data) {
             if (data.hasCascadeAjoutAuto && data.tarifsLiesAjoutAuto.length > 0 ) {
                     $.alerts.okButton = 'Confirmer';
                     $.alerts.dialogClass = ($.alerts.dialogClass ? $.alerts.dialogClass + ' ' : '') + 'popup_container_ajax';
                 jConfirm(data.message, 'Attention', function(r) {
                     $.alerts.okButton = '&nbsp;OK&nbsp;';
                     $.alerts.dialogClass = ($.alerts.dialogClass ? $.alerts.dialogClass.replace('popup_container_ajax', '') : '');
                     if (r) {
                         ctx.supRecapPanier(recapId, isProduit, isGroupe, sha1groupe);
                     }
                 });
             } else {
                 ctx.supRecapPanier(recapId, isProduit, isGroupe, sha1groupe);
             }
         },
         error: function () {
             var msg =  globalsTexts["panier"][4];
             if (typeof jAlert === 'function') {
                 $.alerts.dialogClass = ($.alerts.dialogClass ? $.alerts.dialogClass + ' ' : '') + 'popup_container_ajax';
                 jAlert(msg, 'Attention', function () {
                     $.alerts.dialogClass = ($.alerts.dialogClass ? $.alerts.dialogClass.replace('popup_container_ajax', '') : '');
                 });
             } else {
                 alert(msg);
             }
         }
     })
}