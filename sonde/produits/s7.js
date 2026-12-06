// https://statics.digitick.com/ext/billetterie5/ressource/composant/CSS5c_OperationsMarketing/js/general.js?v=7086a462cf63b9341a640e6c656191e2
$(document).ready (function () {
    $('.operationMarketing').click (function () {
        var imageId = $(this).attr('data-imageid');
        
        $.ajax ({
            async : false,
            type: 'POST',
            dataType: 'json',
            data : {
                px : 171,
                requestedAction : 'updateClickCount',
                imageClicked : imageId
            },
            success : function () {
            }
        });
    });
});
