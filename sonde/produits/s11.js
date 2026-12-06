// https://statics.digitick.com/ext/billetterie5/ressource/design/css5_proxima/js/scripts.js
$(document).ready(function () {
    $('.current-month.weekday').click(function () {
        if (!$(this).hasClass('disabled')) {
            $('html, body').animate({scrollTop: $('#nbrAbonnementTitle').offset().top}, 800);
        }
    });

    // Smooth scroll to cashless - decalage sur smartphones ok
    $('.btn-scroll-to-cashless').click(function () {
        var page = $(this).attr('href');
        var speed = 800;
        var yPos = $(page).offset().top;
        $('html, body').animate({scrollTop: yPos - 120}, speed);
        return false;
    });

    // Hack Panier Gratuit
    $('#paiementFree').parents('.dataContentComposants').css('background', 'transparent');

    // Change input type - composants (deja client - nouveau client)
    // $('.compDejaClient #dejatel, .compNouveauClient #nouveautel, .compNouveauClient #nouveaucp').prop('type','tel');
    $('.compDejaClient #dejatel, .compNouveauClient #nouveautel, .compNouveauClient #nouveaucp').attr('type', 'tel');

    // Pseudo collapse paiement n fois - Mon compte
    $('.johnnyLaClasse').click(function () {
        var infoHeight = $(this).closest('.compCompteTransaction').find('.recurringPaymentInfo').height();
        if ($(this).closest('.compCompteTransaction').find('.compRecurringPayments .dataContentComposants').height() === infoHeight + 50) {
            $(this).closest('.compCompteTransaction').find('.compRecurringPayments .dataContentComposants').css('height', 0);
        }
        else {
            $(this).closest('.compCompteTransaction').find('.compRecurringPayments .dataContentComposants').css('height', infoHeight + 50);
        }
    });

});

// iOS : background-attachment:fixed sur body dfile  mme fond en position:fixed dans une div (au load, aprs les CSS).

$(window).on('load', function () {
    var n = navigator, ua = n.userAgent || '';
    if (!/iPhone|iPad|iPod/i.test(ua) && !(n.platform === 'MacIntel' && n.maxTouchPoints > 1)) {
        return;
    }
    if (document.getElementById('proxima-ios-bg-fix')) {
        return;
    }
    var b = document.body, s = getComputedStyle(b), img = s.backgroundImage;
    if (!img || img === 'none') {
        return;
    }
    var d = document.createElement('div');
    d.id = 'proxima-ios-bg-fix';
    d.setAttribute('aria-hidden', 'true');
    d.style.cssText = 'position:fixed;top:0;left:0;right:0;bottom:0;width:100%;height:100%;min-height:-webkit-fill-available;z-index:-1;pointer-events:none;' +
        'background-image:' + img + ';background-position:' + s.backgroundPosition + ';background-size:' + s.backgroundSize +
        ';background-repeat:' + s.backgroundRepeat + ';background-color:' + s.backgroundColor;
    b.insertBefore(d, b.firstChild);
    b.style.setProperty('background-image', 'none', 'important');
    b.style.setProperty('background-color', 'transparent', 'important');
});
