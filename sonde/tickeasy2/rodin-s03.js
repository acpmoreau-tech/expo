// https://musee-rodin.tickeasy.com/BundleEx/Login00000/js?v=0CS3DN2-ehJ_BH_KzsdIbkvYZ2S6MKd4UtCyvTxVKdM1
var CaptchaCallback = function () {
    $('.g-recaptcha').each(function (index, el) {
        var siteKey = $(this).data('sitekey');
        if ($(this).data('size') == "invisible") {
            grecaptcha.render(el, { 'sitekey': siteKey, 'size': "invisible" });
            grecaptcha.execute();
        }
        else {
            grecaptcha.render(el, { 'sitekey': siteKey });
        }
    });
};

//Ferme le menu si on clique en dehors de celui-ci
$(document).click(function (e) {
    e.stopPropagation();
    var container = $(".dropdown");

    if (container.has(e.target).length === 0) {
        $(".login-menu-btn").attr('aria-expanded', "false");
    }
});

var alreadyRunning = false;
var timerInterval = null;
$(document).ready(function () {
    var checkingAttempts;
    // Gestion menu déroulant
    $('.login-menu-btn').on('click', function () {
        let $self = $(this);
        var menuExpanded = $self.attr('aria-expanded');
        if (menuExpanded === "false") {
            menuExpanded = "true";
            $(".accountModule.dropdown").addClass("open");
        }
        else {
            menuExpanded = "false";
            $(".accountModule.dropdown").removeClass("open");
        }
        $self.attr('aria-expanded', menuExpanded);
    });
    // Ferme le menu au esc 
    $(".login-menu-btn, .login-submenu").on('keydown', function (e) {
        if (e.which == 27 && $(".login-menu-btn").attr('aria-expanded') === "true") {
            $(".login-menu-btn").attr('aria-expanded', "false");
        }
    });

    $(".login-form input").on('keypress', function (e) {
        if (e.which == 13 && $("#password").val() != "") {
            $(this).closest("form").submit();
        }
    });

    // MOT DE PASSE OUBLIE

    //On affiche le formulaire "Mdp oublié" si un message d'erreur est à afficher ...
    if ($('.forget-form').find('.ticket-warning').length) {
        $('.login-form-content').hide();
        $('.login-field').prop('disabled', true);
        $('.forget-form-content').show();
    }

    if ($('.formitem').find('.error.ticket-warning').length) {
        // Ajout d'une classe error au body si une erreur est présente
        $('body').addClass('error');
    }

    $('#forget-password').on('click', function () {
        $('.login-form-content').hide();
        $('.login-field').prop('disabled', true);
        $('.forget-form-content').show();
    });


    $('body').on('click', '#send-email-validation', function () {
        $.ajax({
            url: "/API/" + $("#logout-hidden").data("guid") + "/SendEmailValidation",
            data: {
            },
            type: "POST",
            success: function (data) {
                $('#dialogmodal_content').html(data.message);
                var myModal = bootstrap.Modal.getOrCreateInstance('#dialogmodal');
                var modalToggle = document.getElementById('dialogmodal')
                myModal.show(modalToggle)
            },
            error: function () {
            }
        });
    });

    $('body').on('click', '.aboutVersion', function () {
        $('.aboutGAT').modal('show');
    });

    $('body').on('click', '#reset-password-button', function () {
        var contactEmail = $("input[name=email]").val();
        var captchaResponse = $("textarea[name=g-recaptcha-response]").val();
        $.ajax({
            url: "/API/" + $("form.login-form").data("guid") + "/ResetPassword",
            data: {
                "contactEmail": contactEmail,
                "g-recaptcha-response": captchaResponse,
            },
            type: "POST",
            success: function (data) {
                if (data.status == 'success') {
                    $('#error-reset').addClass("hide");
                    //on ouvre la popup 
                    $('.modal-body strong').text(contactEmail);
                    if (typeof bootstrap != 'undefined') {
                        var modalReset = bootstrap.Modal.getOrCreateInstance('#reset-pwd');
                        var modalToggle = document.getElementById('reset-pwd')
                        modalReset.show(modalToggle)
                    }
                    else {
                        $("#reset-pwd").modal({
                            backdrop: 'static',
                            keyboard: false
                        });
                    }
                } else {
                    //on affiche le message d'erreur
                    $('#error-reset').empty();
                    $('#error-reset').append(data.error);
                    $('#error-reset').addClass("ticket-warning").addClass("alert").addClass("alert-danger");
                    $('#error-reset').removeClass("hide");

                }
            },
        });
    });

    // MODIFICATION DE MOT DE PASSE


    $('body').on('click', '#edit-password-button', function (e) {
        var oldPwd = "";
        if ($("#oldPwd").length) {
            oldPwd = $("#oldPwd").val();
        }
        var newPwd = $("#newPwd").val();
        var login = $("#email").val();
        var newPwdConfirm = $("#newPwdConfirm").val();
        var captchaResponse = $("textarea[name=g-recaptcha-response]").val();
        $.ajax({
            url: "/API/" + $("form.edit-form").data("guid") + "/EditPassword",
            data: {
                "oldPwd": oldPwd,
                "newPwd": newPwd,
                "newPwdConfirm": newPwdConfirm,
                "noCheckOld": $(this).hasClass('reset-password'),
                "g-recaptcha-response": captchaResponse,
                "login": login,
                "token": $('input[name="__RequestVerificationToken"]').val(),
                "hashLogin": $('input[name="hashLogin"]').val()
            },
            type: "POST",
            beforeSend: function () {
                $('.loading-component').show();
            },
            success: function (data) {
                $('.loading-component').hide();
                if (data.status == 'success') {
                    $('#error-edit').addClass("hide");

                    if (typeof bootstrap != 'undefined') {
                        var modalEdit = bootstrap.Modal.getOrCreateInstance('#edit-pwd');
                        var modalToggle = document.getElementById('edit-pwd') // relatedTarget
                        modalEdit.show(modalToggle)
                    }
                    else {
                        $("#edit-pwd").modal({
                            backdrop: 'static',
                            keyboard: false
                        });
                    }

                } else {
                    //on affiche le message d'erreur
                    $('#error-edit').empty();
                    $('#error-edit').append(data.error);
                    $('#error-edit').addClass("ticket-warning").addClass("alert").addClass("alert-danger");
                    $('#error-edit').removeClass("hide");
                }
            },
            error: function (data) {
            }
        });
    });

    if ($("#cms-container")) {
        $("#cms-container").css("min-height", $(window).height());
    }
    $(window).on('resize', function () {
        if ($("#cms-container")) {
            $("#cms-container").css("min-height", $(window).height());
        }
    });

    $("#logout").on('click', function (e) {
        e.preventDefault();
        $(this).closest('form').submit();
    });

    $('#username').on('input', function () {
        checkPasswordAttempts(checkingAttempts);
    });

    if ($('.remaining-time').text().trim() !== '') {
        if (!alreadyRunning) {
            alreadyRunning = true;
            clearInterval(timerInterval); 
            timerInterval = setInterval(updateTimer, 1000);
        }
    }

    if (!$().uniform) {
        return;
    }

    var test = $("input[type=checkbox]:not(.toggle, .not-uniform), input[type=radio]:not(.toggle, .star, .not-uniform)");
    if (test.length > 0) {
        test.each(function () {
            if ($(this).parents(".checker").length == 0) {
                $(this).show();
                $(this).uniform();
            }
        });
    }

    var lcid = $("form.login-form.logout").data("lcid");
    if (lcid != undefined) {
        $.each(document.cookie.split("; "), function (k, v) {
            if (/^_ga=/.test(v)) {
                var ncid = v.substr(4);
                var url = "/API/" + $("form.login-form.logout").data("guid") + "/SetLcid";
                if (ncid != lcid) $.post(url, { cid: ncid });
            }
        });
    }
});

function checkPasswordAttempts(checkingAttempts) {
    //mettre à jour le nb de tentatives restantes     
    var username = $("#username").val();
    if (checkingAttempts)
        checkingAttempts.abort();
    checkingAttempts = $.ajax({
        url: "/API/" + $("form.login-form").data("guid") + "/CheckPasswordAttempts",
        data: {
            "username": username,
        },
        type: "POST",
        success: function (data) {
            if (data.status == 'success') {
                $("#leftattempts").html('');
                if (data.remainingAttempts == 0) {
                    //affichage du compte à rebours
                    const remainingTimeSplitted = data.remainingTime.split(':');
                    const minutes = parseInt(remainingTimeSplitted[1], 10).toString().padStart(2, '0');
                    const secondes = parseInt(remainingTimeSplitted[2], 10).toString().padStart(2, '0');
                    $('.remaining-time').html(minutes + ':' + secondes);
                    if (!alreadyRunning) {
                        alreadyRunning = true;
                        clearInterval(timerInterval); 
                        timerInterval = setInterval(updateTimer, 1000);
                    }
                } else {
                    alreadyRunning = false;
                    $('#error-edit').empty();
                    $("#leftattempts").html('');
                    $('.remaining-time').html('');
                }
            }
        },
        error: function (data) {
        }
    });
}

function updateTimer() {
    let $el = $('.remaining-time');
    let timeParts = $el.html().split(':');
    let minutes = parseInt(timeParts[0], 10);
    let seconds = parseInt(timeParts[1], 10);
    if (timeParts.length !== 2 || isNaN(minutes) || isNaN(seconds)) return;

    // Décrémentation
    if (seconds === 0) {
        if (minutes === 0) {
            // Temps écoulé
            clearInterval(timerInterval);
            $el.html('00:00');
            return;
        } else {
            minutes--;
            seconds = 59;
        }
    } else {
        seconds--;
    }

    // Affichage avec padding
    let displayMinutes = minutes.toString().padStart(2, '0');
    let displaySeconds = seconds.toString().padStart(2, '0');

    $el.html(`${displayMinutes}:${displaySeconds}`);

};
(function ($) {
    window.mfaValidated = true;
    var $login, $forgot, $mfa, $form, $digits, $error, $mfaCode, guid;

    var $resendLink, initialResendText;
    var isWaiting = false;
    var countdownTimerId = null;
    // clés de stockage localStorage
    var STORAGE_EXPIRE_AT = "mfaResendExpireAt";
    var STORAGE_MESSAGE = "mfaResendMessage";
    var STORAGE_INITIAL = "mfaResendInitial";

    function clearCountdownStorage() {
        localStorage.removeItem(STORAGE_EXPIRE_AT);
        localStorage.removeItem(STORAGE_MESSAGE);
        localStorage.removeItem(STORAGE_INITIAL);
    }

    function focusFirstEmpty($inputs) {
        for (var i = 0; i < $inputs.length; i++) {
            if (!$inputs[i].value) {
                $inputs[i].focus();
                return;
            }
        }
        $inputs[$inputs.length - 1].focus();
    }

    function getCode($inputs) {
        return $inputs.map(function () { return this.value; }).get().join('');
    }

    function setDigitsFromString($inputs, str) {
        var digits = (str || '').replace(/\D/g, '').slice(0, 6).split('');
        $inputs.each(function (idx, el) {
            el.value = digits[idx] || '';
        });
        // focus sur la prochaine vide (ou la dernière remplie)
        focusFirstEmpty($inputs);
    }

    function setError(msg) {
        if (!msg) {
            $error.removeClass("has-error").hide().html("");
        } else {
            $error.html(msg).addClass("has-error").show();
        }
        $mfaCode.addClass("has-error");
        $digits.addClass("mfa-input-error");
    }

    function clearError() {
        $error.removeClass("has-error").hide().html("");
        $mfaCode.removeClass("has-error");
        $digits.removeClass("mfa-input-error");
    }

    function stringFormat(template, ...values) {
        return template.replace(/{(\d+)}/g, function (match, index) {
            return typeof values[index] !== "undefined" ? values[index] : match;
        });
    }

    function startCountdown(timerResend, messageResend) {
        isWaiting = true;

        // stock pour survivre à un refresh
        localStorage.setItem(STORAGE_EXPIRE_AT, Date.now() + timerResend * 1000);
        localStorage.setItem(STORAGE_MESSAGE, messageResend);
        localStorage.setItem(STORAGE_INITIAL, initialResendText);

        // Style désactivé
        $resendLink.css({
            opacity: 0.5,
            pointerEvents: "none",
            cursor: "default"
        });

        // évite d'avoir plusieurs intervals en parallèle
        if (countdownTimerId !== null) {
            clearInterval(countdownTimerId);
        }

        // Texte initial
        $resendLink.text(stringFormat(messageResend, timerResend));

        countdownTimerId = setInterval(function () {
            timerResend--;
            if (timerResend <= 0) {
                clearInterval(countdownTimerId);
                countdownTimerId = null;
                clearCountdownStorage();
                resetLink();
                return;
            }

            $resendLink.text(stringFormat(messageResend, timerResend));
        }, 1000);
    }

    function resetLink() {
        isWaiting = false;
        // si on a un initial en storage, on le récupère
        var storedInitial = localStorage.getItem(STORAGE_INITIAL);
        if (storedInitial) {
            initialResendText = storedInitial;
        }

        $resendLink.text(initialResendText);
        $resendLink.css({
            opacity: 1,
            pointerEvents: "auto",
            cursor: "pointer"
        });
    }

    $(function () {
        var genericError = $("#mfa-error-generic").val();
        var errorCode = $("#mfa-error-code").val();
        $login = $('.login-form-content');
        $forgot = $('.forget-form-content');
        $mfa = $('#mfa-section');
        $digits = $mfa.find('.mfa-digit');
        $form = $("form.mfa-form");
        $error = $("#mfa-error");
        $mfaCode = $form.find(".mfa-code");
        guid = $form.data("guid");

        $resendLink = $("#mfa-resend-code");
        initialResendText = $resendLink.text();

        $("form.login-form").on("submit", function (e) {
            if (!window.mfaValidated) {
                e.preventDefault();
            }
        });

        if ($form.length > 0 && guid) {
            $.ajax({
                url: "/API/" + guid + "/MfaInitErrorMessage",
                type: "POST",
                success: function (data) {

                    if (data.status === "blocked") {
                        setError(data.error);
                        disableMfaInputs();
                    }
                    else if (data.status === "error") {
                        setError(data.error);
                    }
                },
                error: function () {
                    setError(genericError);
                }
            });
        }

        function checkMfaCode(code) {
            var token = $form.find('input[name="__RequestVerificationToken"]').val();

            // Empêche une double soumission
            if (window.mfaCheckInProgress) return;
            window.mfaCheckInProgress = true;
            $.ajax({
                url: "/API/" + guid + "/TestMfaCode",
                data: {
                    "inputCode": code,
                    __RequestVerificationToken: token
                },
                type: "POST",
                success: function (data) {
                    if (data.status == 'success') {
                        window.mfaValidated = true;
                        $('<input>').attr({
                            type: 'hidden',
                            name: 'isMfaValidated',
                            value: 'true'
                        }).appendTo($form);

                        $.ajax({
                            url: "/API/" + guid + "/LoginAfterMfa",
                            type: "POST",
                            data: { __RequestVerificationToken: token },
                            success: function (resp) {
                                if (resp.success) {
                                    $('#isMfaValidated').val('true');
                                    window.location = resp.redirectUrl;
                                }
                            }
                        });
                    } else if (data.status == 'blocked') {

                        setError(data.error);
                        disableMfaInputs();
                    } else {
                        setError(data.error);
                        $digits.val('');
                        $digits.first().focus();
                    }
                },
                error: function () {
                    setError(genericError);
                },
                complete: function () {
                    window.mfaCheckInProgress = false;
                }
            });
        }

        function disableMfaInputs() {
            if ($digits && $digits.length) {
                // Désactiver les 6 cases du code
                $digits
                    .prop("disabled", true)
                    .addClass("mfa-disabled");
            }

            if ($form && $form.length) {
                // Désactiver le bouton de validation (submit) dans le formulaire MFA
                $form
                    .find('button[type="submit"], input[type="submit"], .btnMfaValidate')
                    .prop("disabled", true)
                    .addClass("mfa-disabled");
            }

            if ($resendLink && $resendLink.length) {
                // Désactiver le lien "Renvoyer le code"
                $resendLink
                    .css({
                        opacity: 0.4,
                        pointerEvents: "none",
                        cursor: "default"
                    })
                    .addClass("mfa-disabled");
            }

            // Empêcher de remettre le focus dans les cases
            if ($digits && $digits.length) {
                $digits.on("focus", function (e) {
                    e.preventDefault();
                    $(this).blur();
                });
            }
        }

        var expireAt = parseInt(localStorage.getItem(STORAGE_EXPIRE_AT), 10);
        var messageResend = localStorage.getItem(STORAGE_MESSAGE);
        if (expireAt && messageResend) {
            var remaining = Math.floor((expireAt - Date.now()) / 1000);
            if (remaining > 0) {
                // on relance un compte à rebours avec le temps restant
                startCountdown(remaining, messageResend);
            } else {
                // délai passé pendant qu'on n'était pas sur la page
                clearCountdownStorage();
                resetLink();
            }
        }

        // ——— Annuler MFA -> retour login ———
        $('#btnMfaCancel').on('click', function (e) {
            e.preventDefault(); // optionnel si c'est un <button type="button">
            window.location.href = "/API/" + guid + "/CancelMfa";
        });

        // ——— Navigation clavier : Backspace / Flèches ———
        $digits.on('keydown', function (e) {
            var $current = $(this);
            clearError();
            // Si l'utilisateur tape un chiffre
            if (/^[0-9]$/.test(e.key)) {
                // Remplace le contenu actuel par le nouveau chiffre
                this.value = e.key;
                e.preventDefault();

                // Passe automatiquement au champ suivant
                var $next = $current.next('.mfa-digit');
                if ($next.length) {
                    $next.focus().select();
                } else {
                    // Dernier champ -> vérifie si tous sont remplis
                    var allFilled = true;
                    $digits.each(function () {
                        if (!this.value) {
                            allFilled = false;
                            return false;
                        }
                    });

                    if (allFilled) {
                        // Tous remplis -> déclenche validation automatiquement
                        $('.btnMfaValidate').click();
                    } else {
                        $('.btnMfaValidate').focus();
                    }
                }
                return;
            }

            // Backspace : efface et recule
            if (e.key === 'Backspace') {
                e.preventDefault();
                if (this.value) {
                    this.value = '';
                } else {
                    var $prev = $current.prev('.mfa-digit');
                    if ($prev.length) {
                        $prev.val('').focus().select();
                    }
                }
                return;
            }

            // Flèches gauche/droite
            if (e.key === 'ArrowLeft') {
                e.preventDefault();
                var $prev = $current.prev('.mfa-digit');
                if ($prev.length) $prev.focus().select();
                return;
            }
            if (e.key === 'ArrowRight') {
                e.preventDefault();
                var $next = $current.next('.mfa-digit');
                if ($next.length) $next.focus().select();
                return;
            }

            if (e.key === 'Enter') {
                // on tente une validation
                $('.btnMfaValidate').click();
                e.preventDefault();
                return;
            }
        });

        // ——— Coller dans n'importe quelle case : répartit dans les 6 depuis le début ———
        $digits.on('paste', function (e) {
            var text = (e.originalEvent.clipboardData || window.clipboardData).getData('text') || '';
            if (text) {
                e.preventDefault();
                setDigitsFromString($digits, text); // <-- remplit de #1 à #6
                // Déclenche la validation auto si les 6 chiffres sont remplis
                var code = $digits.map(function () { return this.value; }).get().join('');
                if (code.length === 6) {
                    $('.btnMfaValidate').click();
                }
            }
        });

        // ——— Validation ———
        $('.btnMfaValidate').on('click', function (e) {
            e.preventDefault();
            e.stopPropagation(); 
            window.mfaValidated = false;
            var code = getCode($digits);
            if (code.length !== 6) {
                setError(errorCode);
                return;
            }
            checkMfaCode(code);
            return;
        });

        $resendLink.on("click", function (e) {
            e.preventDefault();

            if (isWaiting) return; // empêche un double clic

            $.ajax({
                url: "/API/" + guid + "/ResendMfaCode",
                type: "POST",
                success: function (data) {
                    if (data.success === "true") {
                        startCountdown(data.timerResend, data.messageResend);
                    } else {
                        setError(data.message);
                    }
                },
                error: function () {
                    setError(genericError);
                }
            });
        });
    });
})(jQuery);
;
