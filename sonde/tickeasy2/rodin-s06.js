// https://musee-rodin.tickeasy.com/BundleEx/Products00/Default_Vertical/js?v=bM-4UgVigbV7ptF-KPPs73_I_uGTzcDRBkTBA6gZYgU1
$(document).ready(function () {
    ready_extension_Products();

    //Validation checkbox de la notification
    $('body').on('click', '.popWrapper input[type="checkbox"]', function () {
        var currentElem = $(this);
        checkBtnNext(currentElem);
        if ($(this).is(':checked')) {
            $(currentElem).closest('.popWrapper').hide('fast', function () {
                if ($(currentElem).closest('.notification').find('.popWrapper').length == 1) {
                    $(currentElem).closest('.notification').removeClass('notification').addClass('validated');
                }
                $(currentElem).closest('.popWrapper').remove();
            });
        }
    })

    //Changement d'un select dans le module produit
    $('body').on('change', '.extension_Products select', function () {
        checkBtnNext($(this));
        //Ajouter une notification
        checkNotif($(this), $(this).closest('select').attr('name'), $(this).closest('.row'), true);
    })
    //Changement d'un select dans le module produit
    $('body').on('change', '.extension_Products input[type="number"].quantityDisplay', function () {
        //Ajouter une notification
        checkNotif($(this), $(this).attr('id'), $(this).closest('.row'));
        checkBtnNext($(this));
    });
    $('body').on('click', '.extension_Products .minus, .extension_Products .plus', function () {
        //Ajouter une notification
        checkNotif($(this).parent().find('input.quantityDisplay'), $(this).parent().find('input.quantityDisplay').attr('id'), $(this).closest('.row'));
        checkBtnNext($(this).parent().find('input.quantityDisplay'));
    });

    //Validation de la saisie du code carte
    $('body').on('click', '.validCard', function () {
        var currentElem = $(this);
        var cardCode = currentElem.closest('.checkText').find('input').val();

        checkCardProduct(currentElem, cardCode, currentElem.closest('.row').find('select').first().val(), function (result) {
            if (result === true) {
                $('#cardCodeForReload').val(cardCode);
                $(currentElem).closest('.popWrapperCard').hide('fast', function () {
                    if ($(currentElem).closest('.cardCode').find('.popWrapperCard').length == 1) {
                        $(currentElem).closest('.cardCode').removeClass('cardCode').addClass('validatedCard');
                    }
                    checkBtnNext(currentElem);
                    $(currentElem).closest('.popWrapperCard').remove();
                });
            }
        }, true);
    });

    //gestion de l'ajout instantan� dans le panier
    $("body").on("click", ".btn-ajout", function (e) {
        e.preventDefault();
        $(".loading-component").fadeIn();
        var currentBtn = $(this);

        var arraySelector = ['select', '.quantity'];
        var selector = null;
        var thisProduct = null;
        for (var i = 0; i < arraySelector.length; i++) {
            thisProduct = currentBtn.closest('.product').find(arraySelector[i]).attr('name');
            if (thisProduct != null) {
                selector = arraySelector[i];
                break;
            }
        }

        var thisProductItem = currentBtn.closest('.product').find('.quantity').attr('name');
        var PostValues = {};
        var produits = "";

        if (!currentBtn.hasClass('disabled')) {
            //remettre tous les autres select � 0 pour ne rajouter que ce produit
            $('.extension_Products ' + selector).each(function () {
                if ($(this).attr('name').split('-')[2] != thisProduct.split('-')[2]) {
                    $(this).val(0);
                }
                PostValues[$(this).attr('name')] = $(this).val();
                if ($(this).val() != 0) {
                    if (produits == "") {
                        produits = $(this).attr('name').split('-')[1];
                    }
                    else {
                        produits = produits + ";" + $(this).attr('name').split('-')[1];
                    }
                }
            });

            if ($('.thumbnailSelection').length !== 0) {
                $('.extension_Products .product').each(function () {
                    if ($(this).find('.quantity').attr('name') != thisProductItem) {
                        $(this).removeClass('chosen');
                        $(this).find('.quantity').val(0);
                        $(this).find('.quantityDisplay').val(0);
                        $(this).find('.quantityDisplay').removeClass('chosen');
                        $(this).find('.btn-ajout').addClass("disabled").prop("disabled", true);
                    }

                    $(this).find('.quantity').each(function () {
                        PostValues[$(this).attr('name')] = $(this).val();
                    });
                });
            }

            $.ajax({
                url: "/API/" + ProductModuleId_ModuleID + "/AddCart",
                data:
                    PostValues
                ,
                type: "PATCH",
                datatype: "json/application",
                success: function (data) {
                    if (data.status == "error") {
                        $('.addCartInformationTextError').html(data.message);
                        $('.addCartInformationError').prependTo(currentBtn.closest('.addButton'));
                        $('.addCartInformationError').fadeIn('slow').delay(ProductModuleId_MandatoryMessageDisplayTime);
                        $('.addCartInformationError').slideUp(800);
                        $(".loading-component").fadeOut();
                        GetRefreshableModules(ProductModuleId_ModuleID, currentBtn, produits, true);
                    }
                    else if (data.status == "successRedirect") {
                        window.location.href = data.url;
                    }
                    else {
                        GetRefreshableModules(ProductModuleId_ModuleID, currentBtn, produits);
                        AjaxPush();
                    }
                },
                error: function (data) {
                    console.log('AJAXError on getting notifications');
                },
            });
        }
    });

    $('body').on('change', '.product.non-optional select', function () {
        if ($(this).val() > 0) {
            $(this).closest('.productLine').find('.btn-ajout').removeClass("disabled").prop("disabled", false);
        }
        else {
            $(this).closest('.productLine').find('.btn-ajout').addClass("disabled").prop("disabled", true);
        }

        var valid = false;

        $('.product.non-optional select').each(function () {
            if ($(this).val() > 0) {
                valid = true;
            }
        });

        //if (valid) {
        //    $('.tunnel .btn-next').removeClass("disabled").prop("disabled", false);
        //}
        //else {
        //    $('.tunnel .btn-next').addClass("disabled").prop("disabled", true);
        //}
    });

    //gestion de l'affichage du prix total selon le produit d'upsell s�lectionn�
    $('body').on('change', '#productsModal .upsellchoice', function (e, bypass) {
        e.preventDefault();
        //on cache tous les prix totaux de la liste
        $(this).closest('.upsellListe').find('.productPrice.totalprice').hide();
        //on montre celui du radio button qu'on vient de cocher
        $(this).closest('.productLine').find('.productPrice.totalprice').show();

        var totaltochange = $(this).closest('.upsellListe').parent().find('.productPrice.baseupsell[id="baseupsell-' + $(this).attr('name') + '"]');
        //si on conserve le produit d'origine, on d�barre le prix total de base !!! 
        if ($(this).val().split('-')[1] == '0') {
            totaltochange.attr('style', 'text-decoration:none;');
        }
        //si on choisit un autre produit, on barre le prix total de base
        else {
            totaltochange.attr('style', 'text-decoration:line-through;');
        }
    });

    //gestion de l'affichage du prix total sur le produit de crosssell selon la quantit� s�lectionn�e
    $('body').on('change', '#productsModal select.productqty', function (e, bypass) {
        e.preventDefault();
        //on recalcule le prix total et on l'affiche
        var newprice = $(this).val() * $(this).closest('.crossUpColumn').find('.productPrice:not(.totalprice)').data('price');
        $(this).closest('.crossUpColumn').find('.productPrice.totalprice').data('price', newprice);
        toCurrency(parseFloat(newprice), $(this).closest('.crossUpColumn').find('.productPrice.totalprice'));
    });

    //remplacement par des produits d'upsell et/ou ajout de crosssell depuis la popup
    $('body').on('click', '#productsModal .replaceButton', function (e, bypass) {
        e.preventDefault();
        replaceProducts($(this).closest('.modal-content'));
    });

    $('body').on('click', '#productsModal .modal-dialog .modal-content .modal-footer .btn-default', function (e) {
        if ($('.btn-ajout').length == 0) {
            e.preventDefault();
            $(".btn-next").trigger("click");
        }
    });

    $('body').on('click', '.crosssellchoice', function (e, bypass) {
        if ($(this).closest('.crossProduct').hasClass('selectCrossUp')) {
            $(this).closest('.crossProduct').removeClass('selectCrossUp');
            $(this).text(addBtnLabel);
        }
        else {
            $(this).closest('.crossProduct').addClass('selectCrossUp');
            $(this).text(delBtnLabel);
        }
    });

    $('body').on('click', '.upsellchoice', function (e, bypass) {
        $(this).closest('.productUp').find('.crossUpColumn').removeClass('selectCrossUp');
        $(this).closest('.productUp').find('.crossUpColumn .btn').show();
        $(this).closest('.crossUpColumn').addClass('selectCrossUp');
        $(this).closest('.crossUpColumn .btn').hide();

    });

});

function ready_extension_Products() {
    $('[data-bs-toggle="tooltip"]').tooltip();

    $('.product').find('.btn-ajout').addClass('disabled').prop("disabled", true);

    if ($().select2) {
        $('.products .select2').select2({
            placeholder: "Places",
            allowClear: true,
            minimumResultsForSearch: -1
        });
    }

    if ($('.product.non-optional select').length <= 0) {
        if ($('.extension_Cart .products').length > 0) {
            //$('.tunnel .btn-next').prop("disabled", false);
            //$('.extension_Cart .tunnel-suivant .btn-tunnel-next').prop("disabled", false);
        }
        $(this).closest('.productLine').find('.btn-ajout').removeClass("disabled").prop("disabled", false);
    }

    //mise en page des lignes de produits
    //if ($('.productLine').length > 2) {
    //    $('.productLine:nth-child(even)').css('background', '#F7F7F7');
    //}

    //gestion de l'absence d'image
    $('.products .product').each(function (index, produit) {
        var $produit = $(produit);

        if ($produit.find('img').length === 0) {
            $produit.addClass('noImg');
        }
    });

    //volet d�pliant description longue
    if ($('.description.long').length !== 0) {

        var $toggle = $('.descrToggle');
        $('.descrToggle .fa-chevron-right').remove();
        $toggle.append('<i class="fa fa-chevron-right"></i>');
        $('.description.long').css('height', $toggle.outerHeight() + 'px');

        $toggle.click(function () {
            var $descr = $(this).parent().find('.description.long');
            if ($descr.hasClass('open')) {
                $descr.removeClass('open');
                $(this).find('i').removeClass('fa-chevron-down').addClass('fa-chevron-right');
                $(this).attr("aria-expanded", false);
            } else {
                $descr.css('height', 'auto').addClass('open');
                $(this).find('i').removeClass('fa-chevron-right').addClass('fa-chevron-down');
                $(this).attr("aria-expanded", true);
            }
        });
    }

    //gestion des produits en vue vignette avec bouton +/- et input quantit�
    // Comportement : si le minimum du produit est 4 on doit pouvoir repasser � 0 le nb de places ou 4 mais on ne peut pas selectionner 2 places

    if ($('.thumbnailSelection').length !== 0) {
        handleHeights();
        $('#module_' + ProductModuleId_ModuleID + ' .minus').on('click', function (event) {
            event.preventDefault();

            var $input = $(this).parent().find('.quantity');
            var $display = $(this).parent().find('.quantityDisplay');
            var min = parseInt($input.attr('data-min'));
            var originalVal = parseInt($input.val());
            let self = $(this);
            var newVal = originalVal - 1;
            if (newVal < min) {
                newVal = 0;
                self.find('span.sr-only.number').html(parseInt(newVal));
                $input.val(0);
                $display.val(0);
                $display.attr("value", 0);
            }
            else if (newVal == min) {
                newVal = min;
                self.find('span.sr-only.number').html(parseInt(newVal));
                $input.val(min);
                $display.val(min);
                $display.attr("value", min);
            }
            else {
                newVal = originalVal - 1;
                self.find('span.sr-only.number').html(parseInt(newVal - 1));
                $input.val(parseInt(newVal));
                $display.val(parseInt(newVal));
                $display.attr("value", parseInt(newVal));
            }
            self.find('span.sr-only.to').attr('aria-hidden', 'false');
            self.parent().find('.plus span.sr-only.number').html(parseInt(newVal + 1));
            handleTotal($('.quantityDisplay'), '.productLine');

            if ($display.val() === "0" && $display.hasClass('chosen')) {
                $display.removeClass('chosen');
                $(this).closest('.product').removeClass('chosen');
                checkBtnNext($(this));
            }
        });
        $('#module_' + ProductModuleId_ModuleID + ' .plus').on('click', function (event) {
            event.preventDefault();
            var $input = $(this).parent().find('.quantity');
            var $display = $(this).parent().find('.quantityDisplay');
            let self = $(this);
            var newVal = originalVal;
            var min = parseInt($input.attr('data-min'));
            var max = parseInt($input.attr('data-max'));
            if (max === 0) {
                max = 999;
            }

            var originalVal = parseInt($input.val());

            if (originalVal < max) {
                if (originalVal < min) {
                    newVal = min;
                    self.find('span.sr-only.number').html(parseInt(newVal));
                }
                else {
                    newVal = originalVal + 1;
                    self.find('span.sr-only.number').html(parseInt(newVal + 1));
                }
                $input.val(parseInt(newVal));
                $display.val(parseInt(newVal));
                $display.attr("value", parseInt(newVal));
            }
            self.find('span.sr-only.to').attr('aria-hidden', 'false');
            self.parent().find('.minus span.sr-only.number').html(parseInt(newVal - 1));
            handleTotal($('.quantityDisplay'), '.productLine');

            if ($display.val() !== 0) {
                $display.addClass('chosen');
                $(this).closest('.product').addClass('chosen');
                checkBtnNext($(this));
            }

        });

        $('#module_' + ProductModuleId_ModuleID + ' .quantityDisplay').on('change', function (event) {

            var $input = $(this).parent().find('.quantity');
            var $display = $(this).parent().find('.quantityDisplay');
            var min = parseInt($(this).attr('data-min'));
            var max = parseInt($(this).attr('data-max'));
            let self = $(this).parent();
            var newVal = $(this).val();

            if ($(this).val() > max) {
                $input.val(max);
                $(this).val(max);
                newVal = max;
                self.find('.minus span.sr-only.number').html(parseInt(newVal - 1));
                self.find('.plus span.sr-only.number').html(parseInt(newVal));
            }
            else if ($(this).val() == 0) {
                newVal = 0;
                $input.val(0);
                $display.val(0);
                $display.attr(0);
                $(this).val(0);
                self.find('.minus span.sr-only.number').html(parseInt(newVal));
                self.find('.plus span.sr-only.number').html(parseInt(newVal + 1));
            }
            else if ($(this).val() < min || $(this).val() === '') {
                newVal = min;
                $input.val(min);
                $display.val(min);
                $display.attr("value", min);
                $(this).val(min);
                self.find('.minus span.sr-only.number').html(parseInt(newVal));
                self.find('.plus span.sr-only.number').html(parseInt(newVal + 1));
            }
            else {
                newVal = parseInt($(this).val());
                $input.val($(this).val());
                $display.val(parseInt($(this).val()));
                $display.attr("value", parseInt($(this).val()));
                self.find('.minus span.sr-only.number').html(parseInt(newVal - 1));
                self.find('.plus span.sr-only.number').html(parseInt(newVal + 1));
            }

            self.find('.btn span.sr-only.to').attr('aria-hidden', 'false');
            handleTotal($('.quantityDisplay'), '.productLine');

            if ($display.val() !== 0) {
                $display.addClass('chosen');
                $(this).closest('.product').addClass('chosen');
                checkBtnNext($(this));
            }
            else if ($display.val() === "0" && $display.hasClass('chosen')) {
                $display.removeClass('chosen');
                $(this).closest('.product').removeClass('chosen');
                checkBtnNext($(this));
            }

        });

    }
};
