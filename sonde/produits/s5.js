// https://statics.digitick.com/ext/billetterie5/ressource/composant/CSS5c_Dialogue/js/general.js?v=7086a462cf63b9341a640e6c656191e2
function Dialogue(params) {
    Composant.call(this, params);
}

Dialogue.prototype = new Composant();

//Proprietes d'affichage des erreurs
Dialogue.prototype.hasDisplayErrorsOnFields = false;
Dialogue.prototype.hasDisplayErrorsOnTooltip = false;
//Liste d'erreur et paramétrage
Dialogue.prototype.listErrors = null;
Dialogue.prototype.tooltipParameters = null;
Dialogue.prototype.parameters = null;
Dialogue.prototype.listElementTypeForbidden = null;

Dialogue.prototype.displayAll = function( html ) {
    $('.compDialogue').slideUp( 'fast', function() {
        $('.compDialogue .contentComposants .dataContentComposants').html(html);
        $('.compDialogue').hide().slideDown( 'fast' );    
    });    
}

Dialogue.prototype.display = function( html ) {
    var ctx = this;
    var $selector = $(this.id);
    
    $selector.slideUp( 'fast', function() {   
        $(ctx.id + ' .contentComposants .dataContentComposants').html(html);
        $selector.hide().slideDown( 'fast' );
    });    
}

/*
list = array('message' => array(), 'erreur' => array());
*/
Dialogue.prototype.displayArray = function( list ) {
    var ctx = this;
    var $selector = $(this.id);

    var html;

    $selector.slideUp( 'fast', function() {
        html = '';
        if(!phptojs.empty(list.erreur)) {
            html = '<div class="listeErreur">';
            for( var txt in list.erreur) {
                html += '<span>' + list.erreur[txt] + '</span>';
            }
            html += '</div>';
        }
        if(!phptojs.empty(list.message)) {
            html += '<div class="listeMessage">';
            for( var txt in list.message) {
                html += '<span>' + list.message[txt] + '</span>';
            }
            html += '</div>';
        }
        $(ctx.id + ' .contentComposants .dataContentComposants').html(html);
        $selector.hide().slideDown( 'fast' );
    });
}



/*
* Gestion des erreurs pour affichage dans une tooltip (initialisation)
* @params listeErreurToPrint Tableau contenant la liste des erreurs relevées à afficher
*           ["error"] => Message d'erreur
*           ["errorTitle"] => Titre de l'erreur
* @params parametrageErreur : Tableau du parametrage indexe par cle (nom de l'erreur)
*           ["offset"] => Decalage du tooltip en fonction du div associe    
*           ["offset"]["TOP"] => Decalage vers le bas
*           ["offset"]["LEFT"] => Decalage vers la droite 
*           ["position"] => situe la tooltip par rapport a la div associée (ie top left, bottom right ...)
*           ["divToAppend"] => La div dans laquelle on va venir creer le tooltip (container)
*           ["divTodisplaytooltip"] => Definit la Div par rapport à laquelle la tooltip s'affiche(utilisée dans le cas du select ou on a plusieurs select et une seule tooltip)
*           ["selector"] => Definit la Div par rapport à laquelle la tooltip s'affiche
*           ["relative"] => Type de position de la tooltip dans la page ( true = relative ou false = absolute)
*           ["eventFunctionTooltip"] => Execution d'une fonction spécifique à un Event
*           ["events"] => Bind d'events predefinis sur la div appelante (div attachée au tooltip)
* @params parametersComponent : Tableau administrable de puis l'admin contenant le décalage initial de la tooltip sur la CSS
*           ["offset"] => Decalage du tooltip en fonction du div associe    
*           ["offsetTop"] => Decalage du haut vers le bas
*           ["offsetLeft"] => Decalage de la gauche vers la droite 
*           
*/
Dialogue.prototype.initErreurOnTooltip = function(listeErreurToPrint, parametrageErreur, parametersComponent){       
        //Enregistrement des configurations de chaque tooltip
        var dataConfigurationTooltip = [];
        for(var key in listeErreurToPrint){
            // *********************************************************************
            // ************************ Default values *****************************
        	// *********************************************************************
            var offsetTooltip = [0, 0]; 
        	var positionTooltip = "top right";
        	var positionBottomTooltip = "left";
            var selectorTooltip = null; 
            var relativePositionTooltip = true;
            var divTodisplaytooltip = false;
            var eventFunctionTooltip = false;
            // *********************************************************************
            // ************************** Paramétrage ******************************
        	// *********************************************************************
            //Element pris en compte pour l'affichage de la PopUp (ie la popUp s'affiche par rapport à celui-ci) si différent du sélecteur
            if(parametrageErreur[key] && parametrageErreur[key]["divTodisplaytooltip"]){
                divTodisplaytooltip = jQueryLastClosure(parametrageErreur[key]["divTodisplaytooltip"]);
            }
            //Selecteur permettant de récupérer l'element auquel est attaché la tooltip
            if(parametrageErreur[key] && parametrageErreur[key]["selector"]){
                selectorTooltip = jQueryLastClosure(parametrageErreur[key]["selector"]);
            }else{
                selectorTooltip = jQueryLastClosure("input[name=\"" + key + "\"]");
                //Si on ne trouve pas l'element associé à l'erreur
                if(selectorTooltip.length == 0){
                    Dialogue.prototype.replaceErrorOnOldDiv(key, listeErreurToPrint[key]['errorMessage']);
                    //On quitte la boucle et on continue pour les autres erreurs
                    continue;
                }
            }
             //Récupération du type de l'élément appelant la tooltip
            var typeOfElementcalling = selectorTooltip.get(0).type;
            //Si le type de l'element n'est pas dans le tableau listElementTypeForbidden 
            if(typeOfElementcalling && Dialogue.prototype.listElementTypeForbidden[typeOfElementcalling] != undefined){
                //On remet les erreurs dans l'ancienne div
                Dialogue.prototype.replaceErrorOnOldDiv(key, listeErreurToPrint[key]['errorMessage']);
                //On quitte la boucle et on continue pour les autres erreurs
                continue;
            }
            //Définition de la Div dans laquelle le DOM est créé
            if(parametrageErreur[key] && parametrageErreur[key]["divToAppend"]){
                divToAppendTooltip = parametrageErreur[key]["divToAppend"];
            }else{
                divToAppendTooltip = selectorTooltip.parent();
                if(divToAppendTooltip.length > 1){
                    divToAppendTooltip = divToAppendTooltip.first();
                }
            }
            //Si en recherchant on a plusieurs elements et pas de div spécifié pour l'affichage
            if(selectorTooltip.length > 1 && !divTodisplaytooltip){
                divTodisplaytooltip = selectorTooltip.first();
            }
            //Positionnement en relatif
            if(parametrageErreur[key] && parametrageErreur[key]["relative"]){
                relativePositionTooltip = parametrageErreur[key]["relative"];
            }
            //Appel d'une fonction spécifique pour afficher/cacher la tooltip (différente des fonctions par défaut pour les types d'input)
            if(parametrageErreur[key] && parametrageErreur[key]["eventFunctionTooltip"]){
                eventFunctionTooltip = parametrageErreur[key]["eventFunctionTooltip"];
            }
            //Positionnement du tooltip par rapport à la div auquel il est rattaché (top right, bottom left ...)
            if(parametrageErreur[key] && parametrageErreur[key]["position"]){
                positionTooltip = parametrageErreur[key]["position"];
            }
            //On positionne la tooltip en fonction de la position du selector
            else{
                var sizeOfBody = jQueryLastClosure("body").width();
                var offsetLeftElement = selectorTooltip.offset().left;
                if(offsetLeftElement >= (sizeOfBody)/2){
                    positionTooltip = "top left";
                }else if (offsetLeftElement <= (sizeOfBody)/2){
                    positionTooltip = "top right";
                }
            }

            //Positionnement de la fleche de la tooltip par rapport au positionnement de l'element auquel elle est rattaché
            if(parametrageErreur[key] && parametrageErreur[key]["positionBottomTooltip"]){
                positionBottomTooltip = parametrageErreur[key]["positionBottomTooltip"];
            }else if(positionTooltip.indexOf("right")>0){
                positionBottomTooltip = "left";
            }else if(positionTooltip.indexOf("left")>0){
                positionBottomTooltip = "right";
            }
            //Décalage de la popUp par rapport à l'element auquel elle est attachée 
            if(parametrageErreur[key] && parametrageErreur[key]["offset"]){
                offsetTooltip = [parametrageErreur[key]["offset"]["TOP"], parametrageErreur[key]["offset"]["LEFT"]];
            }
            //On calcul le décalage par rapport à la taille de l'élément appelant
            else{
                //Vérification de décalage paramétré sur le composant
                parametersComponent['offsetLeft']   =  (isNaN(parseInt (parametersComponent['offsetLeft'])))?0:parametersComponent['offsetLeft'];
                parametersComponent['offsetTop']    =  (isNaN(parseInt (parametersComponent['offsetTop'])))?0:parametersComponent['offsetTop'];
                
                //Calcul du décallage à appliquer
                var absoluteOffsetLeftTooltip = (divTodisplaytooltip)?(jQueryLastClosure(divTodisplaytooltip).width())/2:(selectorTooltip.width())/2;
               
                var offsetLeftTooltip = (positionTooltip.indexOf("right") == -1)?absoluteOffsetLeftTooltip:-absoluteOffsetLeftTooltip;
                var parametersOffsetLeft = (positionTooltip.indexOf("right") == -1)?parametersComponent['offsetLeft']:-parametersComponent['offsetLeft'];
                offsetTooltip = [parametersComponent['offsetTop'], parametersOffsetLeft+offsetLeftTooltip];
            }
    
            // *********************************************************************
            // ********************* Création de l'erreur **************************
        	// *********************************************************************
            //recuperation du ou des messages d\'erreur
            var titleError = (listeErreurToPrint[key]['errorTitle'] !='')?"<span class=\"errorTitle\">" +listeErreurToPrint[key]['errorTitle']+ "</span>":"";
            var toAppend = "<div id=\"erreur_input"+ key +"\" class=\"erreur_input_tooltip "+ key +"\"><div>"+titleError+"<span class=\"errorContent\">"+listeErreurToPrint[key]['errorMessage']+ "</span></div><div class=\"tooltipBottom_"+positionBottomTooltip+"\"></div></div>";
            
            //Creation d\'une div tooltip pour affichage de l\'erreur
            jQueryLastClosure(divToAppendTooltip).append(toAppend);
            
            //Enregistrement des configurations de chaque tooltip
            dataConfigurationTooltip.push([selectorTooltip, 
                            {
                            //Definition de la div a utiliser en tooltip
                            tip:"#erreur_input"+ key,
                            //definition des events
                           events: { def:     "'',''",    // default show/hide events for an element
                                      input:   "'',''",               // for all input elements
                                      widget:  "'',''",  // select, checkbox, radio, button
                                      tooltip: "'',''"
                                    },
                            relative: relativePositionTooltip,
                            position: positionTooltip,
                            offset: offsetTooltip
                            }, 
                            divTodisplaytooltip, 
                            eventFunctionTooltip]
                        ); 
        }
        
        //On charge les events associé et on affiche les tooltip
        Dialogue.prototype.erreurToolTipShowAndAddEvents(dataConfigurationTooltip);   
                        
}

//Affiche les tooltips configurees et appelle la fonction pour lier les evenements
Dialogue.prototype.erreurToolTipShowAndAddEvents = function(dataConfigurationTooltip){

    //On parcourt les elements sauvegardes
    for ( var i in dataConfigurationTooltip ) {
        var erreurTooltip = null;
        //Initialisation si on definit specifiquement une div a laquelle attacher le tooltip
        if( dataConfigurationTooltip[i][2]!==false){
            erreurTooltip =  dataConfigurationTooltip[i][2];
        }else{
            erreurTooltip =  dataConfigurationTooltip[i][0];
        }
        //Configuration du tooltip et affichage
        erreurTooltip.tooltip( dataConfigurationTooltip[i][1]);
        erreurTooltip.tooltip().show();
        //events(selector, eventType, divToDisplay, eventFunction)
        this.AddEventClick( dataConfigurationTooltip[i][0], dataConfigurationTooltip[i][2],  dataConfigurationTooltip[i][3]);
    }
}

//Ajout des events provoquant l'apparition ou la disparition du tooltip
Dialogue.prototype.AddEventClick = function (selector, divToDisplay, functionEventTooltip){
    //On verifie si le selecteur est aussi l'element a partir duquel on affiche la tooltip
    var elementCallingTooltip = null;
    if(divToDisplay !== false){
        elementCallingTooltip = divToDisplay;
    }else{
        elementCallingTooltip = selector;
    }
    
    //Récupération du type de l'élément appelant la tooltip
    typeOfElementcalling = elementCallingTooltip.get(0).type;

    if(functionEventTooltip == false && typeOfElementcalling){
        switch(typeOfElementcalling){
            case "checkbox":  
                selector.click(function(){
                    if(jQueryLastClosure(this).is(':checked')){
                        elementCallingTooltip.tooltip().hide();
                    }
                    else{
                        elementCallingTooltip.tooltip().show();
                    }
                });
            break;
            case "password":
            case "text": //input type texte qui ne doivent pas etre vides
               selector.live("keyup",function(evt){
                        if(jQueryLastClosure(this).val()!=''){
                            elementCallingTooltip.tooltip().hide();   
                        }
                        else{   
                            elementCallingTooltip.tooltip().show(); 
                        }
                    });                
            break;
            case "select-one"://select dont la somme doit etre differente de 0             
                selector.each(function(){
                    jQueryLastClosure(this).change(function(evt){
                        if(jQueryLastClosure(this).val()>0){
                            elementCallingTooltip.tooltip().hide();
                        }
                        else{
                            var resultat = 0;
                            //On verifie que tous les select soient a 0 pour affiche la tooltip
                            selector.each(function(){
                                if(jQueryLastClosure(this).val()>0){resultat=1;}
                            });
                            if(resultat ==0){
                               elementCallingTooltip.tooltip().show(); 
                            }
                        }
                    });
                });
                break;
            case "radio": //on cache le message d'erreur si on selectionne un radio
                selector.each(function(){
                    jQueryLastClosure(this).click(function(evt){
                            elementCallingTooltip.tooltip().hide();
                    });
                });
            break;
            default : 
        }
    }else if (functionEventTooltip != false){
        //Permet de rajouter une fonction spacifique a appeler si les fonctions precedentes ne correspondent pas au besoin
        if ( typeof(this.AddEventClick.functions[functionEventTooltip]) == "function" ) {
            this.AddEventClick.functions[functionEventTooltip](elementCallingTooltip);
        }
    }
}

//Liste de fonction specifique attachees au composant Erreur
Dialogue.prototype.AddEventClick.functions = {};

//Fonction qui affiche les erreurs sous les champs concernes
Dialogue.prototype.displayErrorsOnFields = function(){
    var patternErreur = "erreur_";
    $(".compDialogue .listeErreur span").each(function() {
        var erreurAttributClass = $(this).attr("class");
        if(typeof erreurAttributClass !== "undefined") {
            var positionPattern = erreurAttributClass.indexOf(patternErreur);
            if(positionPattern > -1) {
                var pclass = erreurAttributClass.substring(positionPattern+patternErreur.length);
                var toAppend = "<span class=\"" + (globalsParameters.IS_DESIGNED ? "help-block" : "erreur_input") + "\">" + $(this).html() + "</span>";
                var $input = $("input[name=\"" + pclass + "\"]");
                if(!globalsParameters.IS_DESIGNED) {
                    $input.addClass("inputError");
                }
                var $td = $input.parents("td").first();
                if(globalsParameters.IS_DESIGNED) {
                    $td.addClass("control-group error");
                }
                if($td.hasClass("tableColonne2") || $td.hasClass("tableColonne1-2") ) {                	
                    $td.append(toAppend);
                } 
                else {
                	$input.after(toAppend);
                }
                $(this).remove();    
            }
        }
    });
    
    $(".inputError:first").focus();
    
    if($(".compDialogue .listeErreur").children().length == 0) {
    	$(".compDialogue .listeErreur").remove();
    }
}


//Replace une erreur dans l'ancien div d'affichage des erreurs
Dialogue.prototype.replaceErrorOnOldDiv = function (key, errorMessage){
    //Création du message d'erreur et récupération de la liste d'erreur
    var erreur = "<span class='erreur_"+key+"'>"+errorMessage+"</span>";
    var $divPageErreur = jQueryLastClosure(".listeErreur");
    //Si la liste existe pas on la créé
    if($divPageErreur.length == 0 ){
        erreur = "<div class='listeErreur'>"+erreur+"</div>";
        $divPageErreur = jQueryLastClosure(".compDialogue .headerComposants .footerComposants .contentComposants");
    }
    //Affichage dans le composant erreur
    $divPageErreur.append(erreur);
    //$(".compDialogue").show();
}

//Chargement du composant erreur
Dialogue.prototype.load = function (){
    $(document).ready(function(){
        //On cache le composant si il est vide (on masque la div contenant l'image du panneau attention)
        if($(".listeErreur").children().length ==0){
           $(".compDialogue").hide(); 
        }
        //Affichage des erreurs sous les champs
        if(Dialogue.prototype.hasDisplayErrorsOnTooltip == true){
            Dialogue.prototype.initErreurOnTooltip(Dialogue.prototype.listErrors, Dialogue.prototype.tooltipParameters, Dialogue.prototype.parameters); 
        }
        //Affichage des erreurs sous forme de tooltip
        if(Dialogue.prototype.hasDisplayErrorsOnFields == true){
           Dialogue.prototype.displayErrorsOnFields();  
        }
    });  
}
