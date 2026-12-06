// https://statics.digitick.com/ext/billetterie5/ressource/js/gestionFormatPaysEtat.js?v=7086a462cf63b9341a640e6c656191e2
var TYPE_NOUVEAU_CLIENT = 1;
var TYPE_RENOMMAGE = 2;
var TYPE_STRUCTURE_FORM = 3;
var TYPE_STRUCTURE = 4;
var TYPE_CONF_COORD = 5;

/**
 *  Cette fonction permet de faire remonter la liste des etats anglasaxons selon le pays
 *  @param int paysId id du pays concernen
 *  @param string name nom de l element "pays" dans le dom
 *  @param type type de formulaire (nouveauClient, renommage billet, structure)
 **/   
function getListStateData (paysId, name, type){ 
    var $selectEtatDom = null;
    var $relatedElements = {};
    var idRenommage = 0;
    
    switch(type){
        case TYPE_NOUVEAU_CLIENT:
            $selectEtatDom = $('select[name="nouveauetat"]');
        break;
        
        case TYPE_RENOMMAGE:
            id = name.replace(/^([a-zA-Z]+)_([0-9]+)_([0-9]+)$/, '$3');
            $selectEtatDom = $('select[name="champsRequis_19_' + id + '"]');
        break;
        
        case TYPE_STRUCTURE_FORM:
            $selectEtatDom = $('#formatpaysetat');
        break;
        
        case TYPE_STRUCTURE:
            $selectEtatDom = $('#formatPaysEtatId');   
        break;
        
        case TYPE_CONF_COORD:
            $selectEtatDom = $('select[name="formatPaysEtatId"]');   
        break;
        
        default:
            return false;
    }
    
    if($selectEtatDom.length > 0){
        $selectEtatDom.html("");
        
        $.ajax({
            data: {
    	        px: 	            25,
    	        ajaxAction:    		"getListState",
    	        paysId:             paysId
    		},
            dataType: "json",
            success: function(datas){
                //si une liste existe alors on affiche le select
                if(typeof(datas.listStateData) == "object"){
                    for(var i in datas.listStateData){
                        var etat = datas.listStateData[i];
                        if( $selectEtatDom.find('option[value="' + etat.id +'"]').length == 0){
                            $selectEtatDom.append('<option value="' + etat.id +'"> ' + etat.nom +'</option>');
                        }
                    }
                    afficheMasqueEtat($selectEtatDom, type,true);
                }    
                else{
                    $selectEtatDom.html("");
                    afficheMasqueEtat($selectEtatDom, type);
                    
                }
            }
            
        });
    }
}

/**
 *  Cette fonction permet d afficher/masquer le champs ETAT
 *  @param DOM_Element element ETAT
 *  @param int type de formulaire
 *  @param boolean permet de savoir s il faut afficher/masquer
 **/   
function afficheMasqueEtat (selectEtatElement,type, toShow){
    switch(type){
        case TYPE_NOUVEAU_CLIENT:
            if(toShow){
                selectEtatElement.removeClass("invisible");
                $('.tableColonne2.etat, .tableColonne1.etat').removeClass("invisible");
            } else{
                selectEtatElement.addClass("invisible");
                $('.tableColonne2.etat, .tableColonne1.etat').addClass("invisible");    
            }    
        break;
        
        case TYPE_RENOMMAGE:
            if(toShow){
                selectEtatElement.removeClass("hidden")
                                 .parents('.champSup:first').show();    
            } else{
                selectEtatElement.addClass("hidden")
                                 .parents('.champSup:first').hide();    
            }
        break;
        
        case TYPE_STRUCTURE_FORM:
            if(toShow){
                selectEtatElement.parents('div.lineStructureForm:first').removeClass("hidden");
            } else{
                selectEtatElement.parents('div.lineStructureForm:first').addClass("hidden");
            }
        break;
        
        case TYPE_STRUCTURE:
            if(toShow){
                $('#validRechercheStructure.formatPays').hide();
                $('div.etat').removeClass("hidden");
            } else{
                $('#validRechercheStructure.formatPays').show();
                $('div.etat').addClass("hidden");
            }            
        break;
        
        case TYPE_CONF_COORD:
            if(toShow){
                selectEtatElement.parents('tr:first').removeClass("invisible");
            } else{
                selectEtatElement.parents('tr:first').addClass("invisible");
            }            
        break;
        
        default:
            return false;
    }    
}
