// https://museedemontmartre.tickeasy.com/Content/MONTMARTRE/FRONT/ASSETS_DEFAULT/js/master.js
// Est-ce que l'utilisateur peut survoler ?
window.addEventListener('mouseover', function onFirstHover() {
  window.USER_CAN_HOVER = true;
  window.removeEventListener('mouseover', onFirstHover, false);
}, false);

$(document).ready(function () {
    // Suppression des tooltips Bootstrap si on ne peut pas survoler (mobile, tablette)
    if( window.USER_CAN_HOVER != true && window.USER_CAN_HOVER != undefined ) {
        var $tooltipEl = $('i[data-toggle="tooltip"]');
        // pas de tooltip Bootstrap pour le touch
        $tooltipEl.tooltip('disable');
        // tooltip en full CSS accessible en mobile
        $tooltipEl.addClass('tooltip-css');
    }
    


    /*Suppression 3.14.2_bis*/

    // Pas de sticky tunnel pour les adhésions
    if ( $('.adh').length === 0 ) {
        //la div du module tunnel, a laquelle on appliquera le style .stickyTunnel 
        var elDiv = ($(".view.bottom")); 
        // l'article contenant l'intégralité du module Tunnel. Pas de style à appliquer. 
        var elArticle = elDiv.parent(); 
        //la row complète qui accueil le module tunnel. on lui appliquera le style .stickyRow
         var elRow = elArticle.parent(); 
        //on applique d'abord le style de la row, qui la rend stycky, et permet de cliquer au travers. 
        elRow.addClass("stickyRow"); 
        //on applique le style de la div, qui gère la couleur, et réactive le clic pour le bouton suivant. 
        elDiv.addClass("stickyTunnel");
    }
    
    // Fermeture de la popin de mot de passe oublié
    $('.btn-close').on('click', function() { 
        var self = $(this);	
        $('#edit-pwd').remove();
        $('.modal-backdrop').remove();
    });

    // // Ajout du role ARIA et du tabindex pour qu'il soit cliquable
    // $('.languageModule').attr('role', 'button').attr('tabindex', '0');

    // // Toggle du language
    // $('.languageModule').on('click', function (event) {
    //     var $list = $(this).find('ul');
    //     if ($list.css('display') === 'none') {
    //         $list.show();
    //     } else {
    //         $list.hide();
    //     }
    // });
    
    // Distinction de la page de paiement
    if( $('.extension_Payment').length > 0 ) { 
         $('#ResultFilterCommande').addClass('payment-summary');
    }

    // Modifier aussi le CSS dans variables [ $burger-active-taile ]
    $("button.burger").on("click", function() {
        if ($(this).attr("aria-expanded") === "false") {
            openMenu();
        } else {
            closeMenu();
        }
    });

    // Default burger menu
    function openMenu() {
        $("div.container-menu-header").addClass("expand");
        $("span.x, span.y, span.z").addClass("burger-close");
        $(".nav-wrapper li").addClass("animate");
        $(".nav-wrapper .home-billet").addClass("animate");

        setTimeout(function() {
            $("span.y").hide();
            $("span.x").addClass("rotate30");
            $("span.z").addClass("rotate150");
        }, 70);
        setTimeout(function() {
            $("span.x").addClass("rotate45");
            $("span.z").addClass("rotate135");
        }, 120);

        $("button.burger")
            .removeClass("burger-closed")
            .addClass("burger-opened")
            .attr("aria-expanded", "true");
        $("header")
            .removeClass("mobile-nav-closed")
            .addClass("mobile-nav-opened");
    }

    function closeMenu() {
        $("span.x")
            .removeClass("rotate45")
            .addClass("rotate30");
        $("span.z")
            .removeClass("rotate135")
            .addClass("rotate150");
        $("div.container-menu-header").removeClass("expand");
        $(".nav-wrapper li").removeClass("animate");
        $(".nav-wrapper .home-billet").removeClass("animate");

        setTimeout(function() {
            $("span.x").removeClass("rotate30");
            $("span.z").removeClass("rotate150");
        }, 50);
        setTimeout(function() {
            $("span.y").show();
            $("span.x, span.y, span.z").removeClass("burger-close");
        }, 70);

        $("button.burger")
            .removeClass("burger-opened")
            .addClass("burger-closed")
            .attr("aria-expanded", "false");
        $("header")
            .removeClass("mobile-nav-opened")
            .addClass("mobile-nav-closed");
    }

    // Calendar Sessions SVG flags
    if ( $(".sessionWrapper .imgWrapper img").length > 0) {
        $(".sessionWrapper .imgWrapper img").each(function() {
            var imgPath = $(this).attr("src");
            imgPath = imgPath .replace(".png", ".svg");
            $(this).attr("src", imgPath);
        });
    }
        
    // Début des JS spécifiques du site client





    // Fin des JS spécifiques du site client

    // Scripts à garder en fin de fichier pour vérifier si rien n'altère les JS spécifiques au site client

    // Vérification du bon fonctionnement JQuery 
    $('html').addClass('has-jquery');

    // Vérification du bon fonctionnement de Bootstrap
    if((typeof $().modal == 'function')){ 
        $('html').addClass('has-bootstrap-js');
    }

    // Ajout de l'état fermé du menu mobile
    $('header').addClass('mobile-nav-closed');

    //ajout role alert RGAA
    $('#error').attr('role', 'alert');
});

// Fin du JS master