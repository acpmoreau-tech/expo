// https://musee-rodin.tickeasy.com/BundleEx/Tunnel0000/Default/js?v=8-y2aOve2Q5UkZMOJH6HJ0W7jS61C72ADrU9bS73GQI1
$(document).ready(function () {
    $(".btn-next").on("click", function (e) {
        if ($("#delayed-payment-form, #bookingwidget-form, #hotel-form, #restaurant-form").length > 0) {
            e.preventDefault();
            if (!$(this).hasClass("disabled")) {
                $("#delayed-payment-form, #bookingwidget-form, #hotel-form, #restaurant-form").attr("action", window.location.pathname).submit();
            }
        }
    });
});;
