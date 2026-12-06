// https://museedemontmartre.tickeasy.com/BundleEx/Language00/js?v=5cKMpuTifrLk4BkMjOh65svcx6HTvzXVxQQSYbr3GWI1
var languageMobile;
var languagedesktop;
var breakpoint = "981px"; 

window.addEventListener(
    "keydown",
    (event) => {
        handleOpen(event)        
    },
    true,
);

window.addEventListener(
    "mouseup",
    (event) => {
        if (!event.target.parentElement.classList.contains('language-link')) handleOpen(event)
    },
    true,
);

$(document).ready(function () {
    
    if (typeof Language_breakpoint !== "undefined") {
        breakpoint = Language_breakpoint + "px";
    }
    languageMobile = $(".is-mobile").prop('outerHTML');
    languagedesktop = $(".is-desktop").prop('outerHTML');
    //language desktop ou smartphone appel via JS car sinon duplication
    if (window.matchMedia("(min-width: " + breakpoint + ")").matches) {
        $(".is-mobile").detach();
        if ($(".is-desktop").length <= 0) {
            $(".languageModule").append(languagedesktop);
        }
    }
    else {
        $(".is-desktop").detach();
        if ($(".is-mobile").length <= 0) {
            $(".languageModule").append(languageMobile);
        }
    }

    window.onresize = reportWindowSize;
    
});

function reportWindowSize() {
    if (window.matchMedia("(min-width: " + breakpoint + ")").matches) {
        $(".is-mobile").detach();
        if ($(".is-desktop").length <= 0) {
            $(".languageModule").append(languagedesktop);
        }
    }
    else {
        $(".is-desktop").detach();
        if ($(".is-mobile").length <= 0) {
            $(".languageModule").append(languageMobile);
        }
    }
}

function handleOpen(event) {

    var container = $(".activeLanguageDisplayer");
    var $list = $("header .languages-list")
    var classNames = ["activeLanguageDisplayer", "languageName", "languageFlag", "language-angle-down"];
    var hasClasses = false;

    if (event.target.classList.length > 0) {
        var elTargeted = $('.' + event.target.classList.value.trim().replace(/\s+/g, '.')).parents('.extension_Language');
        var compteur = 0
        while (!hasClasses && classNames[compteur]) {
            hasClasses = event.target.classList.contains(classNames[compteur])
            compteur++;
        }
    }
    if (event.target.classList.length > 0 && hasClasses && (event.type === 'mouseup' || event.keyCode === 13 || event.keyCode === 32)) {
        if (elTargeted.length > 0) {
            if ($list.css('display') === 'none') {
                $list.show();
                container.attr("aria-expanded", true);
            } else {
                container.attr("aria-expanded", false);
                $list.hide();
            }
        }
        else if (elTargeted.length <= 0 && !hasClasses && container.attr('aria-expanded') == 'true') {
            container.attr('aria-expanded', "false");
            $list.hide();
        }
    }
    else if ((!hasClasses && (event.type === 'mouseup') && container.attr('aria-expanded') == 'true') || 
        (event.keyCode === 27 && container.attr('aria-expanded') == 'true')) {
        container.attr('aria-expanded', "false");
        $list.hide();
    }
};
