// https://statics.digitick.com/ext/billetterie5/ressource/js/composant.js?v=7086a462cf63b9341a640e6c656191e2
function Composant(params) {
	if(params) {
		if(params.numero) {
			this.numero = params.numero;
		}
		else {
			throw new Error("Please give a numero !");
		}

		if(params.language) {
			this.language = params.language;
		}
		else {
			throw new Error("Please give a language !");
		}

		if(params.id) {
			this.id = "#" + params.id;
		}
		else {
			throw new Error("Please give an id !");
		}

		if(params.varname) {
			this.varname = params.varname;
		}
		else {
			throw new Error("Please give a varname !");
		}

		if (params.hasPlugin) {
			this.plugin = this.createBroadcasterPlugin();

		} else {
			this.plugin = null;
		}
	}
}

// DestinÃ© Ã  accueillir le moteur de broadcast Broadcaster
Composant.broadcaster = null;

/**
 * CrÃ©e le plugin dÃ©diÃ© au broadcaster
 * @return {BroadcasterPlugin}
 */
Composant.prototype.createBroadcasterPlugin = function() {
    var plugin;
    var functionName = Composant.broadcaster.constructor.toString().match(/function\s+([^\s(]+)\s*\(/)[1];

    if (Composant.broadcaster !== null &&  functionName === "Broadcaster") {
        plugin = new BroadcasterPlugin(functionName);
        Composant.broadcaster.addPlugin(plugin);
    }
    return plugin;
}

Composant.prototype.stopEvent = function(e) {
	if (e.stopPropagation) {
		e.stopPropagation();
		e.defaultPrevented();
	}
	else { // ie
		e.cancelBubble = true;
		e.returnValue = false;
	}
	return false;
}
