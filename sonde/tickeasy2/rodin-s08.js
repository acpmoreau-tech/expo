// https://musee-rodin.tickeasy.com/BundleEx/Tunnel0000/Bottom/js?v=IDL0fs5t33F6XTeZPEtyDa5_qY_InINf9pFIbuWKOdU1
var upsell_alreadyDisplay = false;

$(document).ready(function () {
    $(".btn-next, #agreeButton").on("click", function (e) {
        var ageIsNegative = false;
        var age = 0;
        if ($('.user-age input').length) {
            $('.user-age input').each(function () {
                age = $(this).val();
                if (age < 0) {
                    ageIsNegative = true;
                }
            });
        }
        e.preventDefault();
        if (ageIsNegative) {
            showFlashMessage(AgeNeedsToBeAPositiveNumber, 'alert-danger')
        }
        else {
            if (!$(this).hasClass('disabled')) {
                // Chargement du loader sur le bouton
                if ($(this).find(".loading-component-btn").length <= 0) {
                    $(this).prepend('<div style="display:block;" class="loading-component-btn"><div class="loading-inner-btn"></div>').fadeTo(400, 0.9);
                }
                // accessibilité du loader s'il n'y a pas le bouton suivant dans le panier
                $(this).removeAttr("title").attr({ "aria-label": ChargementEnCours, "aria-busy": true, "aria-live": "assertive" });
                $(this).prop("disabled", true);

                var form;
                var formConsent;
                if (!usePartialRefresh) {
                    form = $('.component form').not('.filterForm').first();
                    if ($(".extension_Consent").length > 0) {
                        formConsent = $(".extension_Consent form").first();
                    }
                }
                else {
                    var module = $(this).closest(".extension_Tunnel");
                    form = module.find("form").first();
                }

                //JFB : Ceci a été fait pour prendre en charge les vérification des formulaire en JS
                //En effet, il arrive que l'on passe ici avant d'accéder à l'autre code JS qui vérifie
                //la saisie des utilisateur dans un module (ex : InformationCommandeModule)
                //Et tant que le formulaire n'était pas valide et été bloqué par le script, s'ajoutait des input hidden à chaque fois.
                //Ceci est fini, il n'y en aura plus qu'un.
                if (!$(form).find('#next').length) {
                    var inputNext = $('<input type=\"hidden\">');
                    inputNext.attr("name", "next");
                    inputNext.attr("value", "1");
                    inputNext.attr("id", "next");
                    form.append(inputNext);
                }

                if ($('.extension_Products').length > 0 && !upsell_alreadyDisplay) {
                    upsell_alreadyDisplay = true;
                    var crossSell = $('.extension_Products .view').data('crossselling') == "True";
                    var upSell = $('.extension_Products .view').data('upselling') == "True";

                    if (crossSell || upSell) {
                        var products = [];

                        $.each($(':input[name^="product-"]'), function () {
                            if ($(this).val() > 0) {
                                products.push({
                                    key: $(this).prop('name').split('-')[1],
                                    value: $(this).val()
                                });
                            }
                        });

                        if (products.length > 0 && $('.btn-ajout').length == 0) {
                            e.stopPropagation;
                            e.preventDefault();

                            XsellingAddMandatory(JSON.stringify(products), upSell, crossSell, false);
                            upsellingPopup(JSON.stringify(products), upSell, crossSell, false, null, false);
                        }
                        else {
                            submitForm(formConsent, form);
                        }
                    }
                    else {
                        submitForm(formConsent, form);
                    }
                }
                else {
                    submitForm(formConsent, form);
                }
            }
        }
    });
    $(".btn-cancel").on("click", function (e) {
        e.preventDefault();

        // Chargement du loader sur le bouton
        $(this).prepend('<div style="display:block;" class="loading-component-btn"><div class="loading-inner-btn"><img alt="loading" src="/R/E/Calendar00/assets/img/loading-main.png" width="131" height="130"></div></div>').fadeTo(400, 0.9);
        // accessibilité du loader s'il n'y a pas le bouton suivant dans le panier
        $(this).removeAttr("title").attr({ "aria-label": ChargementEnCours, "aria-busy": true, "aria-live": "assertive" });
        $(this).prop("disabled", true);

        var form = $(this).parent('form');
        form.trigger('submit');
    });
    $(".btn-previous").on("click", function (e) {
        e.preventDefault();

        // Chargement du loader sur le bouton
        $(this).prepend('<div style="display:block;" class="loading-component-btn"><div class="loading-inner-btn"><img alt="loading" src="/R/E/Calendar00/assets/img/loading-main.png" width="131" height="130"></div></div>').fadeTo(400, 0.9);
        // accessibilité du loader s'il n'y a pas le bouton suivant dans le panier
        $(this).removeAttr("title").attr({ "aria-label": ChargementEnCours, "aria-busy": true, "aria-live": "assertive" });
        $(this).prop("disabled", true);

        var form = $(this).parent('form');
        form.trigger('submit');
    });

    //Séances
    //$('.extension_Calendar').on('completed.gat.session', function () {
    //    if (!$(this).find('.calendar').length) {
    //        $("button.tunnel-btn.btn-next").removeClass("disabled");
    //        $("button.tunnel-btn.btn-next").prop("disabled", false);
    //    }
    //});
    //$('.extension_Calendar').on('uncompleted.gat.session', function () {
    //    if (!$(this).find('.calendar').length) {
    //        $("button.tunnel-btn.btn-next").addClass("disabled");
    //        $("button.tunnel-btn.btn-next").prop("disabled", true);
    //    }
    //});
    ////Calendriers
    //$('.extension_Calendar').on('completed.gat.calendar', function () {
    //    if (!$(this).find('.accordion').length) {
    //        $("button.tunnel-btn.btn-next").removeClass("disabled");
    //        $("button.tunnel-btn.btn-next").prop("disabled", false);
    //    }
    //});
    //$('.extension_Calendar').on('uncompleted.gat.calendar', function () {
    //    if (!$(this).find('.accordion').length) {
    //        $("button.tunnel-btn.btn-next").addClass("disabled");
    //        $("button.tunnel-btn.btn-next").prop("disabled", true);
    //    }
    //});
    ////Accordéons
    //$('.extension_Calendar').on('completed.gat.accordion', function () {
    //    $("button.tunnel-btn.btn-next").removeClass("disabled");
    //    $("button.tunnel-btn.btn-next").prop("disabled", false);
    //});
    //$('.extension_Calendar').on('uncompleted.gat.accordion', function () {
    //    $("button.tunnel-btn.btn-next").addClass("disabled");
    //    $("button.tunnel-btn.btn-next").prop("disabled", true);
    //});

    ////Disabled next button if no product in cart
    //if ($('.extension_Cart .products').length == 0 && $('.extension_Cart .productline').length == 0 && $('.extension_Cart').length > 0 ) {
    //    $('.extension_Tunnel .bottom .tunnel-btn.btn-next').prop("disabled", true);
    //    $('.extension_Cart .tunnel-suivant .btn-tunnel-next').prop("disabled", true);
    //}
});

function submitForm(formConsent, form) {
    $.each($(".extension_Consent form").find('input'), function () {
        if ($(this).attr("id") != "next" && ($(this).attr("type") != 'checkbox' || $(this).prop('checked'))) {
            var input = document.createElement("input");
            input.setAttribute("type", "hidden");
            input.setAttribute("name", $(this).attr("name"));
            input.setAttribute("id", $(this).attr("id"));
            input.setAttribute("data-consent", $(this).attr("data-consent"));
            input.setAttribute("value", $(this).attr("value"));
            form.append(input)
        }
    })
    form.trigger('submit');
}
function showFlashMessage(msg, className) {
    $("#flash_msg").removeClass("alert-success alert-danger alert-warning alert-info").find("p").empty();
    $("#flash_msg").addClass(className).find("p").append(msg);
    var leftPosition = (window.innerWidth / 2) - ($("#flash_msg").width() / 2)
    $("#flash_msg").css({ 'left': leftPosition })
    $("#flash_msg").show();
    if (className == "alert-success") {
        $("#flash_msg").delay(5000).fadeOut();
    }
    $('#flash_msg').on('click', 'button.close', function (e) {
        e.stopPropagation();
        e.preventDefault();
        $('#flash_msg').hide();
    })
};
