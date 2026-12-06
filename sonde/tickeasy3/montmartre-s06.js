// https://museedemontmartre.tickeasy.com/BundleEx/Familly000/Default_Vertical/js?v=ZRTRqr-U0COEuReBo4OKDdCk9ugE0LQoEKhHbGfUrGk1
$(document).ready(function () {
    ready_extension_Familly();    
});

function ready_extension_Familly() {
    //volet d�pliant description longue
    if ($('.description.long').length !== 0) {

        var $toggle = $('.descrToggle');

        $toggle.append('<i class="fa fa-chevron-right"></i>');
        $('.description.long').css('height', $toggle.outerHeight() + 'px');
        $toggle.click(function (event) {
            event.preventDefault();
            event.stopPropagation();
            var $descr = $(this).next();
            if ($descr) {
                if ($descr.css("display") !== "none") {
                    $descr.fadeOut()
                    $(this).find('i').removeClass('fa-chevron-down').addClass('fa-chevron-right');
                } else {
                    $descr.fadeIn()
                    $(this).find('i').removeClass('fa-chevron-right').addClass('fa-chevron-down');
                }
            }
        });
    }
};
