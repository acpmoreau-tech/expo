// https://musee-rodin.tickeasy.com/BundleEx/Cart000000/js?v=QUuB86lxOemPzWepnCMIKYuACSTi_6LN1H-SDdvRa_Q1
$(document).ready(function () {
    ready_extension_Cart();

    // ouverture du panier
    $('body').on('click', '.header-cart-btn', function () {
        let $self = $(this);
        let disclosureId = $self.attr('aria-controls');
        let $disclosure = $('#' + disclosureId);

        if ($self.attr('aria-expanded') == 'true') {
            // le panier est déjà ouvert, on le ferme
            $disclosure.removeClass('show').addClass('hidden');
            $self.attr('aria-expanded', 'false');
        }
        else {
            // le panier est fermé, on l'ouvre
            $disclosure.removeClass('hidden').addClass('show');
            $self.attr('aria-expanded', 'true');
        }
    });

    if (typeof textGenerateTicketCart != 'undefined' && textGenerateTicketCart != "") {
        $('.btn-next').bindFirst('click', function () {
            progressBar();
        });
    }

    // fermeture du panier 
    $('body').on('click', '.header-close-btn', function () {
        let $disclosure = $('#cartDetailsPopin');
        $disclosure.removeClass('show').addClass('hidden');
        $disclosure.parent().parent().find('.header-cart-btn').attr('aria-expanded', 'false');
    });

    // fermeture du panier adaptive en header
    $('body').on('click', '.btn-close-cart', function () {
        $(this).parent().parent().removeClass('show').addClass('hidden');
        $(this).parent().parent().parent().find('.header-cart-btn').attr('aria-expanded', 'false');
    });

    // vidage du panier header
    $('body').on('click', '.header-clearcart-btn', function () {

        let $disclosure = $('#cartDetailsPopin');

        $.ajax({
            url: '/API/' + ModuleID + '/ClearCart?deleteCartOnly=true',
            type: "POST",
            complete: function () {
                $disclosure.removeClass('show').addClass('hidden');
                $disclosure.parent().parent().find('.header-cart-btn').attr('aria-expanded', 'false');
            }
        });

        $('.header-cart-families').remove();
        $('.cart-header-quantity').text("0");
    });

    // vidage du panier adaptive en header
    $('body').on('click', '.btn-empty-cart', function () {
        const summaryCart = $(this).parent().parent();

        $.ajax({
            url: '/API/' + ModuleID + '/ClearCart?deleteCartOnly=true',
            type: "POST",
            complete: function () {
                var cartModule = $('.content').find('.extension_Cart');
                if (cartModule.length > 0) {
                    $.each(cartModule, function (index, item) {
                        var cartmoduleId = $(item).attr('id').replace('module_', '');

                        $.ajax({
                            url: "/API/" + cartmoduleId,
                            type: "POST",
                            success: function (data) {
                                if (data.error != null) {
                                    $('.cartInformationTextError').html(data.error);
                                    $('.cartInformationError').fadeIn('slow').delay(3000);
                                    $('.cartInformationError').slideUp(800);
                                }
                                else {
                                    // Refresh Module to show updated data
                                    $(item).html(data.content);
                                    if (!isHeader) {
                                        CartGetRefreshableModules(cartmoduleId);
                                    }
                                }
                            },
                            error: function (data) {
                                $('.cartInformationTextError').html(data.error);
                                $('.cartInformationError').fadeIn('slow').delay(3000);
                                $('.cartInformationError').slideUp(800);
                            },
                            complete: function () {
                                loading.fadeOut();
                            }
                        });
                    });
                }
                refreshAdaptiveHeader(null, false);
            }
        });
    });

    // valider le panier adaptive en header
    $('body').on('click', '.btn-valid-cart', function () {
        window.location.href = '/API/' + ModuleID + '/RedirectToRecap';
    });

    //bouton suivant dans le panier
    $('.extension_Cart').on('click', '.btn-tunnel-next', function (e) {
        e.preventDefault();
        // Chargement du loader sur le bouton
        $(this).prepend('<div style="display:block;" class="loading-component-btn"><div class="loading-inner-btn"><img alt="" src="/R/E/Calendar00/assets/img/loading-main.png" width="131" height="130"></div></div>').fadeTo(400, 0.9);
        // accessibilité du loader s'il n'y a pas le bouton suivant dans le panier
        $(this).removeAttr("title").attr({ "aria-label": ChargementEnCours, "aria-busy": true, "aria-live": "assertive" });
        $(this).prop("disabled", true);
        $(".extension_Tunnel").find('.btn-next').triggerHandler('click');
    });

    $("#ddlModeReglement").on('change', function () {
        VerifCheckModeReglement();
    });

    $("body").on("click", ".ajax-link", function (e) {
        var url = $(this).data('href');
        var module = $(this).closest(".extension_Cart");

        $.ajax({
            url: url,
            context: this,
            success: function (data) {
                if (data == null || data == "") { location.reload(); }
                else if (data == "no-reload") {
                    // Intentionally left empty
                }
                else if (data.content != "") {
                    module.html(data.content);
                    module.trigger("refresh");
                    VerifCheckModeReglement();
                }
                else { window.location.replace("/") }

                let selfRefresh = !$(this).data('href').toLowerCase().includes("deleteproduct")
                CartGetRefreshableModules(ModuleID, selfRefresh);

                if ($('.extension_Calendar').length > 0) {
                    $('.extension_Calendar').gat_calendar('refresh');
                }
                if ($('.extension_WithdrawPr').length > 0) {
                    $('.extension_WithdrawPr').gat_WithdrawProduct('refresh');
                }
            },
            error: function (xhr, textStatus, errorThrown) {
                //Nip : fix effectué un week end lors de mise en prod Dubai
                //redirection ici car tentative de redirection par le configurateur de tunnel sur la suppression du dernier produit du panier
                //une 404 est retournée dans ce cas, le plus simple a été de gérer cette erreur ici, désolé
                if (xhr.status == "404") {
                    window.location.replace("/");
                }
            }
        });
    });

    $('body').on('click', '.cart.dynamic #show-cart', function () {
        $(this).closest(".cart").find(".cart-summary").slideToggle();
    });

    $('.inputnumberproduct').on('input', function () {
        if (this.valueAsNumber > parseInt(this.max)) {
            this.value = parseInt(this.max);
        }
        else if (this.valueAsNumber < parseInt(this.min)) {
            this.value = parseInt(this.min);

        }
    });

    //Cart adh show more infos on click
    var showBool;
    $('body').on('click', '.adhMoreInfos', function () {

        var adhShowMoreInfos = $(this).next('.adhShowMoreInfos');
        showBool = adhShowMoreInfos.hasClass('open') ? false : true;
        var htmlContent = showBool ? "- " + resxInfos : "+ " + resxInfos;
        showBool ? adhShowMoreInfos.show(200).addClass('open') : adhShowMoreInfos.hide(200).removeClass('open');
        $(this).html(htmlContent);

    });

    $('body').on('change', '.purchase-option-checkbox', function () {
        // Récupération de l'identifiant du produit
        var orderId = $(this).closest('table').data('orderid')

        if ($(this).attr('type') == "checkbox") {
            // Récupération de la valeur de la checkbox
            var checkboxValue = "";

            if ($(this).is(':checked')) {
                checkboxValue = "add";
            }
            else {
                checkboxValue = "remove";
            }

            var productId = $(this).closest('tr').data('productid');

            updatePurchaseOption(productId, orderId, checkboxValue);
        }
        else {
            updatePurchaseOptions(orderId);
        }
    });

    $('body').on('click', '.cart-summary > .btn-invoice', function () {
        let $self = $(this);
        let disclosureId = $self.attr('aria-controls');
        let $disclosure = $('#' + disclosureId);

        if ($self.attr('aria-expanded') == 'true') {
            // le panier est déjà ouvert, on le ferme
            $disclosure.removeClass('show').addClass('hidden');
            $self.attr('aria-expanded', 'false');
        }
        else {
            // le panier est fermé, on l'ouvre
            $disclosure.removeClass('hidden').addClass('show');
            $self.attr('aria-expanded', 'true');
        }
    });

    //Click sur le bouton pour diminuer la quantité dans la vue Adaptive
    $('body').on('click', '.adaptive .decrease-qty', function (event) {
        decreaseQuantityAdaptive(this, event);
    });
    //Click sur le bouton pour diminuer la quantité dans la vue Adaptive en mode header
    $('body').on('click', '.adaptive-header .decrease-qty', function (event) {
        decreaseQuantityAdaptive(this, event, true);
    });
    //Click sur le bouton pour augmenter la quantité dans la vue Adaptive
    $('body').on('click', '.adaptive .increase-qty', function (event) {
        increaseQuantityAdaptive(this, event);
    });
    //Click sur le bouton pour augmenter la quantité dans la vue Adaptive en mode header
    $('body').on('click', '.adaptive-header .increase-qty', function (event) {
        increaseQuantityAdaptive(this, event, true);
    });
    //Changement de quantité au lost focus dans la vue Adaptive
    $('body').on('focusout', '.adaptive .product-qty', function (event) {
        modifyQuantityAdaptive(this, event);
    });
    //Changement de quantité au lost focus dans la vue Adaptive en mode header
    $('body').on('focusout', '.adaptive-header .product-qty', function (event) {
        modifyQuantityAdaptive(this, event, true);
    });
    //Click sur le bouton suppression dans la vue Adaptive
    $('body').on('click', '.adaptive .wrap-delete button', function (event) {
        deleteProductAdaptive(this);
    });
    //Click sur le bouton suppression dans la vue Adaptive en mode header
    $('body').on('click', '.adaptive-header .wrap-delete button', function (event) {
        deleteProductAdaptive(this, true);
    });
});

function ready_extension_Cart() {
    // Save data to sessionStorage
    var orderId = $('.cart').data('orderid');
    localStorage.setItem('IdPanier', orderId);
    localStorage.setItem('MaJPanier', true);
    localStorage.setItem('LanguePanier', currentLanguage);

    if ($("#ddlModeReglement").length > 0 && $("#ddlModeReglement").parents("div.promo-insurance.leftWrapperRadio.row").css('display') != 'none') {
        VerifCheckModeReglement();
    }
}

function updateQuantity(idproduct, save, value) {
    var selectItem = $('#product_' + idproduct);
    var textItem = $('#updateQuantityText_' + idproduct);
    var loading = $(".loading-component");
    var selectValue = selectItem.val();
    if (selectValue != "max" || (selectValue == "max" && save)) {
        loading.fadeIn();
        if (selectValue == "max")
            selectValue = textItem.val();
        $.ajax({
            url: '/API/' + ModuleID + '/UpdateQuantityProduct?id=' + idproduct + '&qte=' + selectValue,
            complete: function () {
                var cartModule = $('.content').find('.extension_Cart').filter(':not([data-action="Panier_Header"])');
                if (cartModule.length > 0) {
                    var cartmoduleId = cartModule.attr('id').replace('module_', '');
                    $.ajax({
                        url: "/API/" + cartmoduleId,
                        type: "POST",
                        success: function (data) {
                            if (data.error != null) {
                                $('.cartInformationTextError').html(data.error);
                                $('.cartInformationError').fadeIn('slow').delay(3000);
                                $('.cartInformationError').slideUp(800);
                            }
                            else {
                                // Refresh Module to show updated data
                                cartModule.html(data.content);
                                CartGetRefreshableModules(cartmoduleId, false);
                            }
                        },
                        error: function (data) {
                            $('.cartInformationTextError').html(data.error);
                            $('.cartInformationError').fadeIn('slow').delay(3000);
                            $('.cartInformationError').slideUp(800);
                        },
                        complete: function () {
                            $('.inputnumberproduct').on('input', function () {
                                if (this.valueAsNumber > parseInt(this.max)) {
                                    this.value = parseInt(this.max);
                                }
                                else if (this.valueAsNumber < parseInt(this.min)) {
                                    this.value = parseInt(this.min);
                                }
                            });
                            loading.fadeOut();
                        }
                    });
                }
                else
                    loading.fadeOut();
            }
        });
    }
    else {
        textItem.val(value);
        $('#updateQuantity_' + idproduct).show();
        selectItem.hide();
    }
}

function updateQuantityAdaptiveView(idOrderProduct, newQty, isHeader = false) {
    var loading = $(".loading-component");

    loading.fadeIn();
    $.ajax({
        url: '/API/' + ModuleID + '/UpdateQuantityProduct?id=' + idOrderProduct + '&qte=' + newQty,
        complete: function (dataUpdateQuantity) {
            var cartModule = $('.content').find('.extension_Cart');
            if (cartModule.length > 0) {
                $.each(cartModule, function (index, item) {
                    var cartmoduleId = $(item).attr('id').replace('module_', '');

                    $.ajax({
                        url: "/API/" + cartmoduleId,
                        type: "POST",
                        success: function (data) {
                            if (data.error != null) {
                                $('.cartInformationTextError').html(data.error);
                                $('.cartInformationError').fadeIn('slow').delay(3000);
                                $('.cartInformationError').slideUp(800);
                            }
                            else {
                                // Refresh Module to show updated data
                                $(item).html(data.content);
                                if (!isHeader) {
                                    CartGetRefreshableModules(cartmoduleId, false);
                                }
                            }
                        },
                        error: function (data) {
                            $('.cartInformationTextError').html(data.error);
                            $('.cartInformationError').fadeIn('slow').delay(3000);
                            $('.cartInformationError').slideUp(800);
                        },
                        complete: function () {
                            loading.fadeOut();
                        }
                    });
                });
            }

            if (isHeader) {
                refreshAdaptiveHeader(loading, true);
            }
        }
    });
}

function updatePurchaseOption(productId, orderId, checkboxValue) {
    $('.loading-component-purchase').fadeIn();
    var result = [];

    result.push($.ajax({
        url: '/API/' + ModuleID + '/AddOrRemovePurchaseOptionsToCart',
        type: 'POST',
        data: {
            'productId': productId,
            'addOrRemove': checkboxValue,
            'orderId': orderId
        },
        error: function (data) {
            console.log(data);
        },
    }));

    Promise.all(result).then(function () {
        // Met à jour le prix unitaire de chaque option d'achat
        var cartModule = $('.content').find('.extension_Cart').filter(':not([data-action="Panier_Header"])');
        if (cartModule.length > 0) {
            $.each(cartModule, function (index, item) {
                var cartmoduleId = $(item).attr('id').replace('module_', '');
                var promiseReloadCart = $.ajax({
                    url: "/API/" + cartmoduleId,
                    type: "POST",
                    success: function (dataSuccess) {
                        $(item).html(dataSuccess.content);
                    },
                    complete: function () {
                        $('.inputnumberproduct').on('input', function () {
                            if (this.valueAsNumber > parseInt(this.max)) {
                                this.value = parseInt(this.max);
                            }
                            else if (this.valueAsNumber < parseInt(this.min)) {
                                this.value = parseInt(this.min);
                            }
                        });
                        $('.loading-component-purchase').fadeOut();
                    }
                });
            });
        }
        else {
            $('.loading-component-purchase').fadeOut();
        }

        var cartModuleHeader = $('header .extension_Cart').filter('[data-action="Adaptive"]')
        if (cartModuleHeader.length > 0) {
            refreshAdaptiveHeader(null, false);
        }
    });
}

function updatePurchaseOptions(orderId) {
    $('.loading-component-purchase').fadeIn();
    var result = [];

    $('.purchase-option-checkbox').each(function () {
        var loopProductId = $(this).closest('tr').data('productid');
        if ($(this).prop("checked")) {
            result.push($.ajax({
                url: '/API/' + ModuleID + '/AddOrRemovePurchaseOptionsToCart',
                type: 'POST',
                data: {
                    'productId': loopProductId,
                    'addOrRemove': "add",
                    'orderId': orderId
                },
                error: function (data) {
                    console.log(data);
                },
            }));
        }
        else {
            result.push($.ajax({
                url: '/API/' + ModuleID + '/AddOrRemovePurchaseOptionsToCart',
                type: 'POST',
                data: {
                    'productId': loopProductId,
                    'addOrRemove': "remove",
                    'orderId': orderId
                },
                error: function (data) {
                    console.log(data);
                },
            }));
        }
    });

    Promise.all(result).then(function () {
        // Met à jour le prix unitaire de chaque option d'achat
        var cartModule = $('.content').find('.extension_Cart').filter(':not([data-action="Panier_Header"])');
        if (cartModule.length > 0) {
            $.each(cartModule, function (index, item) {
                var cartmoduleId = $(item).attr('id').replace('module_', '');
                var promiseReloadCart = $.ajax({
                    url: "/API/" + cartmoduleId,
                    type: "POST",
                    success: function (dataSuccess) {
                        $(item).html(dataSuccess.content);
                    },
                    complete: function () {
                        $('.inputnumberproduct').on('input', function () {
                            if (this.valueAsNumber > parseInt(this.max)) {
                                this.value = parseInt(this.max);
                            }
                            else if (this.valueAsNumber < parseInt(this.min)) {
                                this.value = parseInt(this.min);
                            }
                        });

                        $('.loading-component-purchase').fadeOut();
                    }
                });
            });
        }
        else {
            $('.loading-component-purchase').fadeOut();
        }

        var cartModuleHeader = $('header .extension_Cart').filter('[data-action="Adaptive"]')
        if (cartModuleHeader.length > 0) {
            refreshAdaptiveHeader(null, false);
        }
    });
}

function toCurrency(value, element) {
    $.ajax({
        url: "/API/" + ModuleID + '/GetAmountWithTheCurrency',
        type: "POST",
        data: {
            "amount": value.toFixed(2),
        },
        success: function (data) {
            element.text(data);
        },
    });
}

/**************/
/*   GLOBAL   */
/**************/
function getExtension(obj) {
    return obj.closest('.extension_Cart');
}
function getConfiguration(obj) {
    return getExtension(obj).find('#configuration');
}

function VerifCheckModeReglement() {
    if ($("#ddlModeReglement").val() == undefined || $("#ddlModeReglement").val() == null || $("#ddlModeReglement").val() == '' || $("#ddlModeReglement")[0].options.length == 0) {
        $("#NotPaymentModeForThisAmount").fadeOut(100);
        $("#NotPaymentModeForThisAmount").fadeIn(1500);
    }
    else {
        $("#NotPaymentModeForThisAmount").hide();
    }
}

var interval;
function countDown(enterDate) {
    clearInterval(interval);
    if (enterDate > '01/01/0001 00:00:00') {
        // Set the date we're counting down to
        var countDownDate = new Date(enterDate).getTime();
        // Update the count down every 1 second
        interval = setInterval(function () {
            // Get todays date and time
            var date = new Date();
            var now = new Date(date.getTime() + date.getTimezoneOffset() * 60000).getTime();
            // Find the distance between now an the count down date
            var distance = countDownDate - now;
            // Time calculations for minutes and seconds
            var minutes = Math.floor(distance / (1000 * 60));
            var seconds = Math.floor((distance % (1000 * 60)) / 1000);
            // Display the result in the element
            $('.countDown').text(minutes + "m " + seconds + "s ")
            // If the count down is finished, write some text
            if (distance < 0 && enterDate > '01/01/0001 00:00:00') {
                clearInterval(interval);
                $('.countDown').text("0m " + "0s ");
                var myModal = new bootstrap.Modal(document.getElementById('expiration-cart'), {
                    keyboard: false
                })
                var modalToggle = document.getElementById('expiration-cart')
                myModal.show(modalToggle)
                $('#expiration-cart').on('hidden.bs.modal', function () {
                    $.ajax({
                        url: '/API/' + ModuleID + '/ClearCart',
                        type: "POST",
                        complete: function () {
                            window.location.replace('/');
                        }
                    });
                });
            }
        }, 1000);
    }
}

function CartGetRefreshableModules(moduleId, selfRefresh = true) {
    $.ajax({
        url: "/SAPI/CMS0000000/GetRefreshableModules",
        type: "POST",
        data: {
            moduleId
        },
        success: function (data) {
            $('.cart').closest('article').find(".loading-component").fadeIn();
            $.each(data, function (index, item) {
                var article = $('#module_' + item);

                if (article.data('action') != undefined) {
                    $.ajax({
                        url: "/API/" + item + "/" + article.data('action'),
                        type: "POST",
                        success: function (data) {
                            article.html(data.content);
                        },
                        complete: function () {
                            if (article.attr('class') != undefined) {
                                var articleClass = article.attr('class').split(' ');
                                var extensionClass = "";
                                for (var i = 0; i < articleClass.length; i++) {
                                    var name = articleClass[i];
                                    if (name.startsWith("extension_")) {
                                        extensionClass = name;
                                        break;
                                    }
                                }

                                var method_prefix = "ready_";
                                var articleReady = window[method_prefix + extensionClass];
                                if (typeof articleReady != "undefined") {
                                    articleReady();
                                }
                            }
                        }
                    });
                }
            });
        },
        complete: function () {
            $('ul#strucTab').find('li.active').addClass('stepComplete');
            var article = $('#module_' + ModuleID);
            // OnePage swith d'étape
            if (selfRefresh) {
                $.ajax({
                    method: "GET",
                    url: "/API/" + ModuleID + "/" + article.data('action'),
                    success: function (html) {
                        var moduleID = '#module_' + ModuleID
                        $(moduleID).html(html.content);
                    }
                });
            }
            if ($('#module_' + moduleId).closest('.step').length == 1 && $('#module_' + moduleId).closest('.step').data('navigation') == "False") {
                nextStep($('#module_' + moduleId));
            }
            $('.cart').closest('article').find('.loading-component').fadeOut();
        }
    });
}

$.fn.bindFirst = function (name, fn) {
    this.on(name, fn);
    this.each(function () {
        var handler, handlers;
        handlers = $._data(this, 'events')[name.split('.')[0]];
        handler = handlers.pop();
        handlers.splice(0, 0, handler);
    });
};

async function progressBar() {
    if (!$('.progressbar').length) {
        $('.container-main').append("<div class=\"progressbar\"><div class=\"progress progress-center\"><p class=\"progress-text\">" + textGenerateTicketCart + "</p><div class=\"progress-bar progress-intern\" role=\"progressbar\" style=\"width:0%\" aria-valuenow=\"0\" aria-valuemin=\"0\" aria-valuemax=\"100\"></div> </div></div>");
        var width = 0;
        var actualTime = 0;
        var nbTicket = numberTicketsCart;
        var delayms = 300;
        //On part du principe que ça prend 4ms par ticket, plus un temps fixe de 2s
        var totalTime = 2000 + nbTicket * 4;
        while (true) {
            actualTime += delayms;
            //on attend delayms ms
            await delay(delayms);
            //on boucle si ça dépasse 100%
            width = (100 * actualTime / totalTime) % 100;
            //on met à jour la progress
            $('.progress-bar').css('width', width + "%");
        }
    }
}

function delay(milliseconds) {
    return new Promise(resolve => {
        setTimeout(resolve, milliseconds);
    });
}

function decreaseQuantityAdaptive(element, event, isHeader = false) {
    event.preventDefault();

    var $inputHidden = $(element).parent().find('.qty');
    var originalVal = parseInt($inputHidden.val());

    var $display = $(element).parent().find('.product-qty');
    var idOrderProduct = $display.attr('Id').split('_')[1];
    var min = parseInt($display.attr('min'));
    if (min < 0) {
        min = 0;
    }

    if (originalVal > min) {
        updateQuantityAdaptiveView(idOrderProduct, originalVal - 1, isHeader);
    }
}
function increaseQuantityAdaptive(element, event, isHeader = false) {
    event.preventDefault();

    var $inputHidden = $(element).parent().find('.qty');
    var originalVal = parseInt($inputHidden.val());

    var $display = $(element).parent().find('.product-qty');
    var idOrderProduct = $display.attr('Id').split('_')[1];
    var max = parseInt($display.attr('max'));
    if (max === 0) {
        max = 999;
    }

    if (originalVal < max) {
        updateQuantityAdaptiveView(idOrderProduct, originalVal + 1, isHeader);
    }
}
function modifyQuantityAdaptive(element, event, isHeader = false) {
    var $display = $(element);
    var idOrderProduct = $display.attr('Id').split('_')[1];
    var newValue = parseInt($display.val());

    var $inputHidden = $(element).parent().find('.qty');
    var oldValue = parseInt($inputHidden.val());

    if (isNaN(newValue)) {
        newValue = oldValue;
        $display.val(oldValue);
    }

    var min = parseInt($display.attr('min'));
    if (min < 1) {
        min = 1;
    }
    var max = parseInt($display.attr('max'));
    if (max === 0) {
        max = 999;
    }
    if (newValue != oldValue) {
        if (min <= newValue && newValue <= max) {
            updateQuantityAdaptiveView(idOrderProduct, newValue, isHeader);
        }
        else {
            $display.val(oldValue);
        }
    }
}
function deleteProductAdaptive(element, isHeader = false) {
    var module = $(element).closest(".extension_Cart");
    var idModule = module.attr('Id').split('_')[1];
    var actionModule = module.attr('data-action');
    var idOrderProduct = $(element).attr('Id').split('_')[1];

    var url = '/API/' + idModule + '/DeleteProduct?id=' + idOrderProduct + '&view=' + actionModule;

    var loading = $(".loading-component");
    loading.fadeIn();

    $.ajax({
        url: url,
        success: function (data) {
            if (!isHeader && (data == null || data == "")) {
                location.reload();
            }
            else if (data != null && data.content != "") {
                //Mise à jour du header
                module.html(data.content);
                module.trigger("refresh");
                VerifCheckModeReglement();
                if (isHeader) {
                    $('.adaptive-header .summary-cart').removeClass('hidden').addClass('show');
                }
            }
            else {
                window.location.replace("/")
            }

            if (!isHeader) {
                //Mise à jour des modules rafraichissable
                CartGetRefreshableModules(ModuleID, false);
                loading.fadeOut();
            } else {
                //Mise à jour des modules dans le content
                var cartModule = $('.content').find('.extension_Cart');
                if (cartModule.length > 0) {

                    $.each(cartModule, function (index, item) {
                        var cartmoduleId = $(item).attr('id').replace('module_', '');

                        $.ajax({
                            url: "/API/" + cartmoduleId,
                            type: "POST",
                            success: function (data) {
                                if (data.error != null) {
                                    $('.cartInformationTextError').html(data.error);
                                    $('.cartInformationError').fadeIn('slow').delay(3000);
                                    $('.cartInformationError').slideUp(800);
                                }
                                else {
                                    // Refresh Module to show updated data
                                    $(item).html(data.content);
                                }
                            },
                            error: function (data) {
                                $('.cartInformationTextError').html(data.error);
                                $('.cartInformationError').fadeIn('slow').delay(3000);
                                $('.cartInformationError').slideUp(800);
                            },
                            complete: function () {
                                loading.fadeOut();
                            }
                        });
                    });
                }
            }

            if ($('.extension_Calendar').length > 0) {
                $('.extension_Calendar').gat_calendar('refresh');
            }
            if ($('.extension_WithdrawPr').length > 0) {
                $('.extension_WithdrawPr').gat_WithdrawProduct('refresh');
            }
        },
        error: function (xhr, textStatus, errorThrown) {
            //Nip : fix effectué un week end lors de mise en prod Dubai
            //redirection ici car tentative de redirection par le configurateur de tunnel sur la suppression du dernier produit du panier
            //une 404 est retournée dans ce cas, le plus simple a été de gérer cette erreur ici, désolé
            if (xhr.status == "404") {
                window.location.replace("/");
            }
        }
    });
}
function refreshAdaptiveHeader(loading, showHeader) {
    $.ajax({
        url: "/API/" + ModuleID,
        type: "POST",
        success: function (data) {
            if (data.error != null) {
                $('.cartInformationTextError').html(data.error);
                $('.cartInformationError').fadeIn('slow').delay(3000);
                $('.cartInformationError').slideUp(800);
            }
            else {
                // Refresh Module to show updated data
                $('header .extension_Cart').html(data.content);
                if (showHeader) {
                    $('.adaptive-header .summary-cart').removeClass('hidden').addClass('show');
                    $('.adaptive-header .summary-cart').parent().find('.header-cart-btn').attr('aria-expanded', 'true');
                } else {
                    $('.adaptive-header .summary-cart').removeClass('show').addClass('hidden');
                    $('.adaptive-header .summary-cart').parent().find('.header-cart-btn').attr('aria-expanded', 'false');
                }
            }
        },
        error: function (data) {
            $('.cartInformationTextError').html(data.error);
            $('.cartInformationError').fadeIn('slow').delay(3000);
            $('.cartInformationError').slideUp(800);
        },
        complete: function () {
            if (loading != null) {
                loading.fadeOut();
            }
        }
    });
};
