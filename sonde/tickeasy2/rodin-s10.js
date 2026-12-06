// https://musee-rodin.tickeasy.com/BundleEx/Tunnel0000/js?v=K32uhhTPz71rT2oph4AHGrlvFt1pH5blAglXYxOffDg1

function AjaxPush() {
    $.ajax({
        url: "/SAPI/CMS0000000/AjaxPush",
        type: "POST",
        success: function (data) {
            $('body').append("<script>" + data + "</script>")
        },
    });
}
;
