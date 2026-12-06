// https://musee-rodin.tickeasy.com/BundleEx/Products00/js?v=8ptpdduqSexvU0f0SobDD4T6UC11i3TY9P5e0db12Vk1
// Permet de fermer le warning avec le bouton echap

$(document).keyup(function (event) {
    if (event.which === 27) {
        $('.tooltip').tooltip('hide');
    }
});

function handleHeights() {
    //on préremplit l'afficheur avec les valeurs par défaut
    var $input = $('.thumbnailSelection');
    var hTitle = 0;
    $input.each(function () {
        var $hiddenInput = $(this).find('.quantity');
        var originalVal = parseInt($hiddenInput.val()) || 0;
        $(this).find('.quantityDisplay').text(originalVal);
    });

    $('.thumbnailSelection .category').css('min-height', hTitle + 'px');
}

function toCurrency(value, element) {
    $.ajax({
        url: "/API/" + ProductModuleId_ModuleID + '/GetAmountWithTheCurrency',
        type: "POST",
        data: {
            "amount": value.toFixed(2),
        },
        success: function (data) {
            element.text(data);
        },
    });
}

function reloadModules() {
    // Rechargement des modules Panier
    if ($('body').find('.extension_Cart').length > 0) {

        $.each($('.extension_Cart'), function (index, element) {
            var cartModuleID = $(element).attr('id').replace('module_', '');
            $.ajax({
                url: "/API/" + cartModuleID,
                data: {
                },
                type: "POST",
                beforeSend: function () {
                    $('.loading-component').show();
                },
                success: function (data) {
                    $(element).html(data.content);
                },
                error: function (data) {
                    console.log(data);
                },
                complete: function () {
                    $('.loading-component').hide();
                }
            });
        })
    }
}

function replaceProducts(liste) {
    var productIdAndQtys = [];
    liste.find('.selectCrossUp').each(function () {
        var productValues = 'true-' + $(this).find('.hiddenPrice').data('oldproductid') + '-' + $(this).find('.hiddenPrice').data('productid');
        if ($(this).hasClass("crossProduct")) {
            productValues = productValues + '-false-';
        }
        else {
            productValues = productValues + '-true-';
        }
        productValues = productValues + $(this).find('.productqty').val() + '-false';
        productIdAndQtys.push(productValues);
    })

    $.ajax({
        url: "/API/" + ProductModuleId_ModuleID + "/ReplaceProducts",
        data: {
            productIdAndQtys: productIdAndQtys,
            ajaxCall: $('.btn-ajout').length > 0
        },
        type: "POST",
        beforeSend: function () {
            $('.loading-component').show();
        },
        success: function (data) {
            if (data.status == 'error') {
                console.log(data);
                $('.mainError span, .loading-component').hide();
                $('.mainError, .mainError .subError.book').show();
            } else {
                $('.mainError').hide();

                if (data.listProductDoNotAdd != undefined) {
                    var jsonList = JSON.parse(data.listProductDoNotAdd);
                    for (var i = 0; i < jsonList.length; i++) {
                        $(':input[name^="product-' + jsonList[i].toString() + '"]').val(0);
                        $(':input[id^="product-' + jsonList[i].toString() + '"]').val(0);
                        $('select[name^="product-' + jsonList[i].toString() + '"]').val(0);
                        console.log();
                    }
                }

                reloadModules();
            }
        },
        complete: function () {
            if ($('.btn-ajout').length == 0) {
                $(".btn-next").trigger("click");
            }
        }
    });
    $('.loading-component').hide();
    hideModalUpCross();
}

function hideModalUpCross() {
    const modalUp = document.querySelector('#productsModal');
    const modal = bootstrap.Modal.getInstance(modalUp);
    modal.hide();
}

//gestion des produits d'upselling et/ou de crossselling
function upsellingPopup(produits, checkupsell, checkcrosssell, withChangeStep, currentBtn, ajaxCall) {
    $.ajax({
        url: '/API/' + ProductModuleId_ModuleID + '/FetchUpsellingCrosssellingProducts',
        type: "POST",
        data: {
            'produits': produits, 'checkupsell': checkupsell, 'checkcrosssell': checkcrosssell, 'ajaxCall': ajaxCall
        },
        success: function (data) {
            upsell_alreadyDisplay = true;
            //on propose les produits dans la popup
            if (data != null && (data.upsellproducts.length || data.crosssellproducts.length)) {
                //Instantiate template productsPopup
                var template = $('#productsPopup').html();

                var listsupsell = [];
                var listscrosssell = [];

                if (data.upsellproducts.length) {
                    $.each(data.upsellproducts, function (index, listeupsell) {
                        var products = [];
                        var firstProduct = true;
                        $.each(listeupsell.Produits, function (index, item) {
                            var product = {
                                oldid: listeupsell.OldId,
                                newid: item.NewId,
                                newlabel: item.NewLabel,
                                description: item.Description,
                                image: item.Image,
                                callprice: item.CallPrice,
                                totalprice: item.TotalPrice,
                                selectedquantity: item.SelectedQuantity,
                                salemaximumquantity: item.SaleMaximumQuantity,
                                saleminimumquantity: item.SaleMinimumQuantity,
                                ismodifiablequantity: item.IsModifiableQuantity,
                                isfirst: firstProduct,
                                qteratiox: item.QteRatioX,
                                qteratioy: item.QteRatioY,
                            };
                            products.push(product);
                            firstProduct = false;
                        });
                        var listupsell = {
                            products: products,
                            oldlabel: listeupsell.OldLabel,
                            oldpicture: listeupsell.OldPicture,
                            oldid: listeupsell.OldId,
                            addquantity: listeupsell.AddQuantity,
                            unitprice: listeupsell.UnitPrice,
                            totalprice: listeupsell.TotalPrice,
                        };
                        listsupsell.push(listupsell);
                    });
                }
                if (data.crosssellproducts.length) {
                    $.each(data.crosssellproducts, function (index, listecrosssell) {
                        var products = [];
                        $.each(listecrosssell.Produits, function (index, item) {
                            var product = {
                                oldid: listecrosssell.OldId,
                                newid: item.NewId,
                                newlabel: item.NewLabel,
                                description: item.Description,
                                image: item.Image,
                                callprice: item.CallPrice,
                                totalprice: item.TotalPrice,
                                selectedquantity: item.SelectedQuantity,
                                salemaximumquantity: item.SaleMaximumQuantity,
                                saleminimumquantity: item.SaleMinimumQuantity,
                                ismodifiablequantity: item.IsModifiableQuantity,
                                stock: item.Stock,
                                qteratiox: item.QteRatioX,
                                qteratioy: item.QteRatioY,
                            };
                            products.push(product);
                        });
                        var listcrosssell = {
                            products: products,
                            oldlabel: listecrosssell.OldLabel,
                            oldid: listecrosssell.OldId,
                            addquantity: listecrosssell.AddQuantity,
                            unitprice: listecrosssell.UnitPrice,
                            totalprice: listecrosssell.TotalPrice,
                        };
                        listscrosssell.push(listcrosssell);
                    });
                }

                //élaboration du template
                $('#productsModal').remove();
                template = ` <div class="modal fade modal-lg" id="productsModal" tabindex="-1" role="dialog" aria-describedby="bodyUpCrossSelling" >
                                        <div class="modal-dialog">
                                            <div class="modal-content">
                                                <div id="bodyUpCrossSelling" class="modal-body">
                                                    <div class="divUpSellList">`;

                $.each(listsupsell, function (index, listupsell) {
                    template += `<input type="hidden" class="upsellchoice" name="` + listupsell.oldid + `" value="upsellchosen-0">
                            <div class="productUp">
                                <div class="divUpSellProduct">
                                    <h3>` + labelProductAdded + `</h3>
                                    <div class="selectCrossUp crossUpColumn">`;
                                    if (displayProductOriginPicture) {
                                        template += `<div class="crossUpColumn-image">
                                        <img alt="" class="img-fluid img-upsell" src="` + listupsell.oldpicture + `" itemprop="image"></div>`;
                                     }
                    template += `       <div class="crossUpColumn-label"><label>` + listupsell.oldlabel + `</label></div>
                                        <div class="crossUpColumn-qte">`+ listupsell.addquantity + `</div>
                                        <div class="crossUpColumn-price productPrice" id="baseupsell-` + listupsell.oldid + `" data-price="` + listupsell.totalprice + `"></div>
                                        <div class="crossUpColumn-select"><button type="button" class="btn btn-default upsellchoice selectUpSell" id="upsellchoice-0" name="`+ listupsell.oldid + `" style="display: none;">` + labelBtnSelectUpSelling + `</button></div>
                                    </div>
                                    <div class="replaceUpSellProduct">
                                        <h4>`+ labelUpSelling + `</h4>`;
                    $.each(listupsell.products, function (indexProduct, product) {
                        template += `<div class="crossUpColumn">
                                            <input type="hidden" class="hiddenPrice" name="price-` + product.newid + `" data-productid="` + product.newid + `" data-oldproductid="` + product.oldid + `" />`
                        if (product.image !== null && product.image != "") {
                            template += `<div class="crossUpColumn-image"><img alt="" class="img-fluid img-upsell" src="` + product.image + `" itemprop="image" /></div>`;
                        }
                                           
                        template += `<div class="crossUpColumn-label"><div><label>`+ product.newlabel + `</label></div>`;
                        if (product.description !== null && product.description != "") {
                            template += `<div itemprop="description">` + product.description + `</div>`;
                        }
                        template += `</div >
                                            <div class="crossUpColumn-qte"><p class="crossUpColumn-qte-label">` + labelCrossUpQuantity + `</p>`;
                        if (product.ismodifiablequantity) {
                            template += `<select class="select2 productqty">`;
                            for (var i = product.saleminimumquantity; i <= product.salemaximumquantity; i++) {
                                template += `<option value="` + i + `"`;
                                if (product.selectedquantity == i) {
                                    template += `selected`
                                }
                                template += `> ` + i + ` </option >`;
                            }
                            template += `</select >`;
                        } else {
                            template += `<input type="text" itemprop="qty" content="" class="productqty productcrossupqty inputupqte" value="` + product.selectedquantity + `" readonly />`;
                        }

                        template += `</div >
                                            <div class="crossUpColumn-price"><p class="crossUpColumn-price-label">` + labelCrossUpPrice + `</p><span class="productPrice totalprice" itemprop="totalprice" content="" data-price="` + product.totalprice + `"></span><input type="hidden" class="productPrice" data-price="` + product.callprice + `" /></div>
                                            <div class="crossUpColumn-select"><button type="button" class="btn btn-default upsellchoice unselectUpSell" id="upsellchoice-`+ product.newid + `" name="` + product.oldid + `">` + labelBtnSelectUpSelling + `</button></div>
                                            </div>
                                            <hr />`;
                    });
                    template += `</div>
                            </div>
                        </div>`;
                });

                template += `</div>
                                <hr />
                                <div class="divCrossSell">`;

                $.each(listscrosssell, function (index, listcrosssell) {
                    template += `<div class="divCrossSellList">
                                        <h3>`+ labelCrossSelling + `</h3>`;
                    $.each(listcrosssell.products, function (indexProduct, product) {
                        template += `<div class="crossProduct crossUpColumn">
                                            <input type="hidden" class="hiddenPrice" name="price-` + product.newid + `" data-productid="` + product.newid + `" data-oldproductid="` + product.oldid + `" />`;
                        if (product.image !== null && product.image != "") {
                            template += `<div class="crossUpColumn-image"><img alt="" class="img-fluid img-crosssell" src="` + product.image + `" itemprop="image" /></div>`;
                        }
                        template += `<div class="crossProduct-label"><div><label>` + product.newlabel + `</label></div>`;

                        if (product.description != null && product.description != "") {
                            template += `<div itemprop="description">` + product.description + `</div>`;
                        }
                        template += `</div >
                                            <div class="crossProduct-qte"><p class="crossProduct-qte-label">` + labelCrossUpQuantity + `</p>`;
                        if (product.ismodifiablequantity) {
                            template += `<select class="select2 productqty">`;
                            for (var i = product.saleminimumquantity; i <= product.salemaximumquantity; i++) {
                                template += `<option value="` + i + `"`;
                                if (product.selectedquantity == i) {
                                    template += `selected`
                                }
                                template += `>` + i + `</option >`;
                            }
                            template += `</select >`;
                        } else {
                            template += `<input type="text" itemprop="qty" content="" class="productqty productcrossupqty inputcrossqte" value="` + product.selectedquantity + `" readonly />`;
                        }
                        template += `</div >
                                            <div class="crossProduct-price"><p class="crossProduct-price-label">` + labelCrossUpPrice + `</p><span class="productPrice totalprice" itemprop="totalprice" content="" data-price="` + product.totalprice + `"></span><input type="hidden" class="productPrice" data-price="` + product.callprice + `" /></div>
                                            <div class="crossProduct-select"><button type="button" class="btn btn-default crosssellchoice" id="crosssellchoice-` + product.newid + `" name="` + product.oldid + `">` + labelBtnAddCrossSelling + `</button></div>
                                        </div>
                                        <hr />`;
                    });
                    template += `</div>`;
                });
                template += `</div>
                                        </div>
                                        <div class="modal-footer">
                                            <button type="button" class="btn btn-default" data-bs-dismiss="modal" `
                if (withChangeStep)
                    template += `onclick="GetRefreshableModules(ProductModuleId_ModuleID, $(this), '');"`
                template += `>` + labelBtnCancel + `</button>`;
                if (listsupsell.length > 0 || listscrosssell.length > 0) {
                    template += `<button type="button" class="btn btn-primary replaceButton inactive" `
                    if (withChangeStep) {
                        template += `onclick="GetRefreshableModules(ProductModuleId_ModuleID, $(this), '');"`
                    }
                    template += `>` + labelBtnOrder + `</button>`;
                }
                template += `</div>
                                    </div>
                                </div>
                            </div>`;

                //si la popup n'a pas déjà été ouverte, on la crée
                if (!$('#productsModal').length) {
                    //result.insertAfter($('.extension_Products'));
                    $(template).insertAfter($('.extension_Products'));
                }
                //$('#productsModal').html(result.html());

                $('#productsModal').find('.productPrice').each(function (index) {
                    toCurrency(parseFloat($(this).data('price')), $(this));
                });

                $('#productsModal').find('.hiddenPrice').each(function (index) {
                    $.ajax({
                        url: "/API/" + ProductModuleId_ModuleID + '/GetProductUnitPrice',
                        type: "POST",
                        data: {
                            "productId": $(this).data('productid'),
                        },
                        success: function (data) {
                            $(this).data('price', data);
                        },
                    });
                });

                $(".upsellListe").last().addClass("last");
                $(".crosssellListe").first().addClass("first");

                //on ouvre la popup
                var modalProducts = new bootstrap.Modal(document.getElementById('productsModal'), {
                    backdrop: 'static',
                    keyboard: false
                })

                modalProducts.show()
            }
            else {
                if (withChangeStep) {
                    nextStep(currentBtn);
                }
                if ($('.btn-ajout').length == 0) {
                    $(".btn-next").trigger("click");
                }
            }
        },
    });
}

//gestion des produits de crossselling obligatoire
function XsellingAddMandatory(produits, checkupsell, checkcrosssell, reload) {
    $.when(XsellingAddMandatoryPromise(produits, checkupsell, checkcrosssell)).done(result => {
        if (reload) {
            var cartModule = $('.content').find('.extension_Cart').filter(':not([data-action="Panier_Header"])');
            if (cartModule.length > 0) {
                var promiseList = [];
                $.each(cartModule, function (index, article) {
                    if ($(article).data('action') != undefined) {
                        promiseList.push($.ajax({
                            url: "/API/" + $(article).attr('id').replace('module_', '') + "/" + $(article).data('action'),
                            type: "POST",
                            success: function (data) {
                                // Refresh Module to show updated data
                                $(article).html(data.content);
                            },
                        }));
                    }
                });
                Promise.all(promiseList);
            }
        }
    });
}

function XsellingAddMandatoryPromise(produits, checkupsell, checkcrosssell) {
    return $.ajax({
        url: '/API/' + ProductModuleId_ModuleID + '/FetchXSellingMandatoryProducts',
        type: "POST",
        data: { 'produits': produits, 'checkupsell': checkupsell, 'checkcrosssell': checkcrosssell }
    });
}

function refreshCart(currentBtn, produits, withChangeStep, errorCart = false) {
    $('.addCartInformationError').fadeOut();
    if (!errorCart) {
        $('.addCartInformation').prependTo(currentBtn.closest('.addButton'));
        $('.addCartInformation').fadeIn('slow').delay(1500);
        $('.addCartInformation').slideUp(800);
    }
    $('.quantityDisplay').val(0);
    $('.quantity').val(0);
    if ($(".extension_Structure").length <= 0) {
        $('.extension_Cart .cart').focus();
    }

    //popup d'upselling et/ou crossselling
    if (currentBtn.hasClass('upselling') || currentBtn.hasClass('crossselling')) {
        // Gestion des ajout auto au panier
        XsellingAddMandatory(produits, currentBtn.hasClass('upselling'), currentBtn.hasClass('crossselling'), true);
        // Gestion de l'affchage de la popup
        upsellingPopup(produits, currentBtn.hasClass('upselling'), currentBtn.hasClass('crossselling'), withChangeStep, currentBtn, true);
    }
}

function checkCardProduct(currentElem, cardCode, qte, callback, parentRow = false) {
    if (cardCode !== '') {
        var errorElement = parentRow ? $(currentElem).closest('.row').find('.errorFound').first() : $(currentElem).closest('.productLine').find('.errorFound').first();
        $(errorElement).html('');
        $(errorElement).hide();

        $(".loading-component").fadeIn();
        var productId = parentRow ? $(currentElem).closest('.row').find('select').attr('name') : $(currentElem).closest('.productLine').find('select').attr('name');

        $.ajax({
            url: "/API/" + ProductModuleId_ModuleID + "/CheckCardCode",
            data: {
                productId: productId,
                cardCode: cardCode,
                qte: qte
            },
            type: "POST",
            success: function (data) {
                if (data.status !== "error") {
                    $(errorElement).html('');
                    $(errorElement).hide();

                    return callback(true);
                }
                else {
                    $(errorElement).html(data.message);
                    $(errorElement).show();

                    if (parentRow) {
                        $(currentElem).closest('.row').find('select').val(0);
                        $(currentElem).closest('.row').find('.popWrapperCard').remove();
                    }
                    else {
                        $(currentElem).closest('.productLine').find('select').val(0);
                        $(currentElem).closest('.productLine').find('.popWrapperCard').remove();
                    }

                    var page = $(errorElement);
                    var speed = 750;
                    $('html, body').animate({ scrollTop: $(page).offset().top }, speed);

                    $(currentElem).closest('.productLine').find('select').val(0);
                    return callback(false);
                }
            },
            error: function (jqXHR, textStatus) {
                var msg = jqXHR.statusText + " </br>" + (textStatus !== null ? textStatus : "");
                $(errorElement).html(msg);
                $(errorElement).show();

                var page = $(errorElement);
                var speed = 750;
                $('html, body').animate({ scrollTop: $(page).offset().top }, speed);

                $(currentElem).closest('.productLine').find('select').val(0);
                return callback(false);
            },
            complete: function () {
                $(".loading-component").fadeOut();
            }
        });
    }
    else {
        $(currentElem).closest('.productLine').find('select').val(0);
        return callback(false);
    }
}

// Affichage de la saisie de la carte pour les rechargements
function appendCardCode(elem, qte, parentRow = false) {
    if ($('#cardCodeForReload').val().toString() !== '') {
        checkCardProduct(elem, $('#cardCodeForReload').val(), qte, function (result) { }, parentRow);
    }
    else {
        //var template = $('#CardPopup').html();
        var template = `
            <div class="popWrapperCard">
                <div class="checkText">
                    <label for="popCardCode" class="inline">` + productsModule_VardCodeToReload + `</label>
                    <input type="text" id="popCardCode">
                    <button type="button" class="btn btn-primary validCard">` + productsModule_Validate + `</button>
                </div>
            </div>`;

        if (!$(elem).closest('form').find('.popWrapperCard').length && !$(elem).closest('.row').find('.popWrapperCard').length) {
            $(elem).closest('.row').addClass('cardCode');
            $(elem).closest('.row').append(template);
            $(elem).closest('.row').find('.popWrapperCard').show('fast');
        }
        else {
            if (!$(elem).closest('.row').find('.popWrapperCard').length) {
                $(elem).val(0);
            }
        }
    }
}

//Ajout de notification
function appendPopup(elem, productId, parent, specifView = false) {
    //Get notifications
    $.ajax({
        url: "/API/" + ProductModuleId_ModuleID + "/GetNotifications",
        data: {
            productId: productId
        },
        type: "POST",
        success: function (data) {
            var classId = '.popWrapper';
            var line = '.row';

            if (specifView) {
                var param = productId.replace('product-', '');
                var strId = param.split('-')[0];
                classId = '.popWrapper#' + strId;
                line = '.productLine';
            }

            if (!$(elem).closest(line).find(classId).length) {
                $.each(data.notifications, function (key, notification) {
                    var product_id_notifs = productId.split('product-')[1];
                    $(elem).attr("aria-labelledby", "product-" + product_id_notifs + " notif-" + product_id_notifs);
                    $(elem).siblings("a.btn").attr("aria-labelledby", "product-" + product_id_notifs + " notif-" + product_id_notifs);
                    var template = `<div class="popWrapper" data-notification-required="` + notification.RequiredAcceptation + `" id="notif-` + product_id_notifs + `">`;
                    if (notification.Title !== null && notification.Title !== "") {
                        template += `<div class="popHeader"><h3 style="all:inherit">` + notification.Title + `</h3></div>`;
                    }

                    if (notification.Description !== null && notification.Description !== "") {
                        template += `<div class="popDescr"><p style="all:inherit">` + notification.Description + `</p></div>`;
                    }

                    if (notification.RequiredAcceptation === true) {
                        template += `<div class="checkText">
                                            <input type="checkbox" id="popCheck-` + product_id_notifs + `">
                                            <label for="popCheck-` + product_id_notifs + `" class="inline">` + notification.CheckboxLabel + `</label>
                                        </div>`;
                    }

                    template += `</div>`;

                    if (specifView) {
                        $(elem).closest(line).addClass('notification');
                        parent.append(template);
                        $(elem).closest(line).find('.popWrapper').show('fast');
                    }
                    else {
                        $(elem).closest('.row').addClass('notification');
                        parent.append(template);
                        $(elem).closest('.row').find('.popWrapper').show('fast');
                    }
                });
            }
        },
        error: function (data) {
            console.log('AJAXError on getting notifications');
        },
        complete: function () {
            checkBtnNext(elem);
        },
    });
}

function checkAllNotifs() {
    $('body .extension_Products select').each(function () {
        checkNotif($(this));
    });
}

//Désactivation ou non des boutons suivant (module cart / tunnel) et ajouter au panier (module produit)
function checkBtnNext(element, productClosest = '.product') {
    var NoSelectValue = true;
    var IsChecked = false;
    var BtnAddProduct = $('.btn-ajout').length;
    // On cherche si un produit a une notification
    var IsRequired = $('body').find('.extension_Products .notification .popWrapper[data-notification-required="true"]').length;
    IsRequired = IsRequired + $('body').find('.extension_Products .cardCode .popWrapperCard').length;
    // Si on a modifié le select on récupé sa valeur
    // Sinon on modifie l'état de la notification du produit donc on va chercher la valeur du select du produit lié à cette notification
    if ($(element).is('select')) {
        $(element).closest($(productClosest)).find('select[name^="product-"]').each(function () {
            if ($(this).val() > 0 && NoSelectValue) {
                NoSelectValue = false;
            }
        });
    }
    else {
        NoSelectValue = ($(element).closest('productLine').find('input.quantityDisplay').val() > 0);
    }
    // On récupére la valeur de la coche de la notification
    IsChecked = $(element).is(":checked");
    if ((IsRequired == 1 && !NoSelectValue && IsChecked) || (IsRequired == 0 && !NoSelectValue)) {
        $(element).closest($(productClosest)).find('.btn-ajout').removeClass('disabled').prop("disabled", false);
        //$('.extension_Tunnel .bottom .tunnel-btn.btn-next').prop("disabled", true);
        //$('.extension_Cart .tunnel-suivant .btn-tunnel-next').prop("disabled", true);
        //if (BtnAddProduct == 0) {
        //    $('.extension_Tunnel .bottom .tunnel-btn.btn-next').prop("disabled", false);
        //    $('.extension_Cart .tunnel-suivant .btn-tunnel-next').prop("disabled", false);
        //}
    } else if (NoSelectValue) {
        $(element).closest($(productClosest)).find('.btn-ajout').addClass('disabled').prop("disabled", true);
        //$('.extension_Tunnel .bottom .tunnel-btn.btn-next').prop("disabled", true);
        //$('.extension_Cart .tunnel-suivant .btn-tunnel-next').prop("disabled", true);
        //if ($('.extension_Cart').find('.products').length) {
        //    $('.extension_Tunnel .bottom .tunnel-btn.btn-next').prop("disabled", false);
        //    $('.extension_Cart .tunnel-suivant .btn-tunnel-next').prop("disabled", false);
        //}
    } else {
        //$('.extension_Cart .tunnel-suivant .btn-tunnel-next').prop("disabled", true);
        //$('.extension_Tunnel .bottom .tunnel-btn.btn-next').prop("disabled", true);
        $(element).closest($(productClosest)).find('.btn-ajout').addClass('disabled').prop("disabled", true);
    }

    if (IsRequired > 1) {
        $('.extension_Tunnel .bottom .tunnel-btn.btn-next').prop("disabled", true);
        $('.extension_Cart .tunnel-suivant .btn-tunnel-next').prop("disabled", true);
    }
    else {
        if (IsRequired == 1 && !IsChecked) {
            $('.extension_Tunnel .bottom .tunnel-btn.btn-next').prop("disabled", true);
            $('.extension_Cart .tunnel-suivant .btn-tunnel-next').prop("disabled", true);
        }
        else {
            $('.extension_Tunnel .bottom .tunnel-btn.btn-next').prop("disabled", false);
            $('.extension_Cart .tunnel-suivant .btn-tunnel-next').prop("disabled", false);
        }
    }
}

//Verif de notification
function checkNotif(elem, productId, parent, parentRow = false) {
    if (parseFloat(elem.val()) > 0) {
        if (!$(elem).closest('.row').hasClass('validated') && $("#notif-" + productId.split('product-')[1]).length <= 0) {
            appendPopup(elem, productId, parent, parentRow = false);
        }
        if (!$(elem).closest('.row').hasClass('validatedCard') && $(elem).data('reload') !== undefined && $(elem).data('reload').toString().toLowerCase() === 'true') {
            appendCardCode(elem, parseFloat(elem.val()), parentRow);
        }
    }
    //Cacher la notif
    else if (parseFloat(elem.val()) == 0) {
        $(elem).closest('.row').removeClass('notification validated');
        $(elem).closest('.row').removeClass('cardCode validatedCard');
        $(elem).closest('.row').find('.popWrapper').hide('fast', function () {
            $(elem).closest('.row').find('.popWrapper').remove();
        });
        $(elem).closest('.row').find('.popWrapperCard').hide('fast', function () {
            $(elem).closest('.row').find('.popWrapperCard').remove();
        });
        checkBtnNext(elem);
    }
}

/*Calcul du total*/
function handleTotal(quantityField, productLine) {
    var total = 0;
    quantityField.each(function (index, el) {
        var quantity = parseInt($(this).val());
        var price = parseFloat($(this).closest(productLine).find('.price .amount').text().replace(',', '.'));
        total += (quantity * price);

        $('#total_amount').text(total.toFixed(2));
    });
}

function handleIcon($title, open, close) {
    var $icon = $title.find('.fa');
    if ($icon.hasClass(open)) {
        $icon.removeClass(open).addClass(close);
    } else {
        $icon.removeClass(close).addClass(open);
    }
}

function GetRefreshableModules(moduleId, currentBtn, produits, errorCart = false) {
    $.ajax({
        url: "/SAPI/CMS0000000/GetRefreshableModules",
        type: "POST",
        data: {
            moduleId: moduleId,
        },
        success: function (data) {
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

                                if ($(".extension_Structure").length <= 0) {
                                    if ($("table.products.grouped").length > 0) {
                                        $("table.products.grouped").focus();
                                    } else {
                                        $("div.summary-cart").attr('tabindex', 0);
                                        $("div.summary-cart").focus();
                                        $("div.summary-cart").removeAttr('tabindex');
                                    }
                                }
                            }
                        }
                    });
                }
            });
        },
        complete: function () {
            $('ul#strucTab').find('li.active').addClass('stepComplete');
            // OnePage swith d'étape
            if (!errorCart && currentBtn.closest('.step').length == 1 && currentBtn.closest('.step').data('navigation') == "False") {
                if (currentBtn.hasClass('upselling') || currentBtn.hasClass('crossselling')) {
                    refreshCart(currentBtn, produits, true);
                }
                else {
                    nextStep(currentBtn);
                }
            }
            else {
                refreshCart(currentBtn, produits, false, errorCart);
            }
            $(currentBtn).closest('article').find('.loading-component').fadeOut();
            $('select[name^="product-"]').val('0');
            $('.extension_Products .btn-ajout').addClass('disabled').prop("disabled", true);
            //$('.extension_Tunnel .bottom .tunnel-btn.btn-next').prop("disabled", false);
        }
    });
};
