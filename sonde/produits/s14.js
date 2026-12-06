// https://statics.digitick.com/ext/billetterie5/ressource/js/componentManager.js?v=7086a462cf63b9341a640e6c656191e2
var componentManager = {
    components: [],
    origin_page: 0,
    langue: "",
    add: function(name, divContainer, numero, callback) {
        this.components.push({
            name: name,
            divContainer: divContainer,
            numero: numero,
            callback: callback
        });
    },
    load: function() {
        var data = {
            px: 176,
            action: "ajax",
            op: this.origin_page,
            langue: this.langue,
            currentUrl : window.location.href,
            "components[]": this.components.reduce(function(list,component,index) {list[index] = [component.name + ':' + component.numero]; return list}, [])

        };

        var pattern = new RegExp('web_billetterie_css5_digitick_' + globalsParameters.SITE +  '=');
        if(!document.cookie.match(pattern)) {
            data.nslbx = 1;
        }

        $.ajax({
            data: data,
            type: "get",
            traditional: false,
            dataType : "json",
            xhrFields: {
                withCredentials: true
            },
            success: function(response, textStatus) {
                componentManager.display(response);
            }
        });
    },
    findByNameAndNumero: function(name, numero) {
        for(var c in this.components) {
            if (this.components[c].name == name && this.components[c].numero == numero) return this.components[c];
        }
    },
    display: function(response) {
        for(var c in response) {
            componentName = c.split(':')[0];
            componentNumero = c.split(':')[1];
            component = componentManager.findByNameAndNumero(componentName,componentNumero);


            if (response[c].html != '') {
                $('div[id="' + component.divContainer + '"]').replaceWith(response[c].html);
            }

            // Ajout des fichiers JS
            if (response[c].jsList.length > 0) {
                for (var key in response[c].jsList){
                    componentManager.getScript($(response[c].jsList[key]).attr('src'));
                }
            }

            // Ajout du code JS
            if (response[c].jsCode != '') {
                $('head').append('<script type="text/javascript">'+response[c].jsCode+'</script>');
            }

            // Ajout du code JS exÃ©cuter Ã  la fin
            if (response[c].jsCodeOnReady != '') {
                $('head').append('<script type="text/javascript">'+response[c].jsCodeOnReady+'</script>');
            }

            // Ajout du code CSS
            if (response[c].cssCode != '') {
                $('head').append('<style>'+response[c].cssCode+'</style>')
            }

            if(component.callback) {
                component.callback(response[c]);
            }
        
        }
    },
    getScript: function(url) {
        $.ajax({
            dataType: "script",
            type: "get",
            cache: true,
            url: url
        });
    }
};

$( document ).ready(function() {
    componentManager.load();
});