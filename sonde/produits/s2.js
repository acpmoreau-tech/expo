// https://statics.digitick.com/ext/billetterie5/ressource/composant/CSS5c_CarrouselMiseEnAvant/js/general.js?v=7086a462cf63b9341a640e6c656191e2
//fix pour utiliser a la fois la version en cours de billetterie 4 1.2.6 et la nouvelle version pour le composant mise en avant et lancer le plugin skitters dans le context jquery 1.6
$(document).ready(function(){
    var CarrouselPrintCountManager = function () {
        this.updateCarrouselPrintCountBuffer = new Array ();
        this.ajaxPage = 170;
        this.actionUpdatePrintCount = 'updatePrintCount';
        this.imageClickedId = 0;
    }
    CarrouselPrintCountManager.prototype = {
        bufferPrintImage : function (img) {
            var data = this.readImageDataSet(img);
            if (!this.isImageBuffered(data.imageid)) {
                this.updateCarrouselPrintCountBuffer.push(data.imageid);
            }
        },
        imageClicked : function (img) {
            var data = this.readImageDataSet(img);
            this.imageClickedId = data.imageid;
        },
        updateCountImage : function () {
            var listImageId = this.updateCarrouselPrintCountBuffer.join (',');
            var self = this;
            $.ajax ({
                async : false,
                type: 'POST',
                dataType: 'json',
                data : {
                    px : self.ajaxPage,
                    requestedAction : self.actionUpdatePrintCount,
                    listImageId : listImageId,
                    imageClicked : self.imageClickedId
                },
                success : function () {
                }
            });
        },
        isImageBuffered : function (imageId) {
            for (var i = 0, len = this.updateCarrouselPrintCountBuffer.length; i < len; i++) {
                if (this.updateCarrouselPrintCountBuffer[i] == imageId) return true;
            }
            return false;
        },
        readImageDataSet : function (image) {
            var imageAttr = $(image)[0].attributes;
            var attr = {};
            var PREFIX = 'data-';
            var PATTERN = /^data\-(.*)$/;
            for (key in imageAttr) {
                if(imageAttr[key] != null) {
                    var attrName = '';
                    if(imageAttr[key]['name'] != undefined) {
                        attrName = imageAttr[key]['name'];
                    }
                    var attrValue = imageAttr[key]['value'];
                    var match = PATTERN.exec (attrName);
                    if (attrValue != undefined && match) {
                        attr [match[1]] = attrValue;
                    }
                }
            }
            return attr;
        }
    };
    var carrouselPrintCountManager = new CarrouselPrintCountManager();
    var updateCarrouselPrintCount  = function (imageNodeId) {
        carrouselPrintCountManager.bufferPrintImage ($('#' + imageNodeId));
    };
    var clickImageCarrousel = function (imageNodeId) {
        carrouselPrintCountManager.imageClicked($('#' + imageNodeId));
    };
    $(window).unload (function () {
        carrouselPrintCountManager.updateCountImage();
    });
    
    if(typeof($.prototype.skitter)== 'function'){
        $(".box_skitter").skitter({
            animation: carrouselAnimation,
 			dots: carrouselDots,
 			numbers_align: "right",
 			hideTools: true,
            label: false,
            interval: 2500,
            showImage : updateCarrouselPrintCount,
            imageClicked : clickImageCarrousel
        });
    }
});

                               
