// https://statics.digitick.com/ext/billetterie5/ressource/composant/CSS5c_Objet/js/general.js?v=7086a462cf63b9341a640e6c656191e2
function Objet(params) {
	Composant.call(this, params);
}

Objet.prototype = new Composant();

Objet.prototype.toogleInfoComp = function() {
	if ($(this.id + " .infocomp").is(":hidden")) {
		$(this.id + " .infocomp").slideDown("fast");
		$(this.id + " #infocompobjetbouton").html(globalsTexts["objet"][0]);
	}
	else {
		$(this.id + " .infocomp").slideUp("fast");
		$(this.id + " #infocompobjetbouton").html(globalsTexts["objet"][1]);
	}
};

Objet.prototype.hideInfoComp = function() {
    $(this.id + ' .infocomp').hide();
}

Objet.prototype.overflowInfo = function(infoMovedToBottom) {
    if(!infoMovedToBottom) {
        var $info = $(this.id + ' .info').addClass("infoOverflowed");
        $info.after('<a href="javascript:void(0);" class="overflowInfo">' + globalsTexts["objet"][2] + '</a>');

        var ctx = this;
        $(this.id + ' .overflowInfo').click(function() {
            $(this).remove();
            $info.removeClass("infoOverflowed");
        });
    }
    else {
        var $info = $('#infoMovedToBottom .info').addClass("infoOverflowed");
        $info.after('<a href="javascript:void(0);" id="overflowInfoMovedToBottom">' + globalsTexts["objet"][2] + '</a>');
        
        $('#overflowInfoMovedToBottom').click(function() {
            $(this).remove();
            $info.removeClass("infoOverflowed");
        });
    }    
}

Objet.prototype.moveMainObjectEtape1ToBottom = function() {
    var $infoMovedToBottom = $('<div id="infoMovedToBottom"><span class="titleInfo">' + globalsTexts["objet"][3] + '</span></div>');
    
    var $info = $(this.id + ' .info')
                    .detach()
                    .removeClass("invisible")
                    .appendTo($infoMovedToBottom);
    
    var ctx = this;
    $('#pageEtape1 #compBody #compBodyContent .dataContentComposants form').after(
        $infoMovedToBottom,
        $(ctx.id + " .social").detach()
    );
}
