// https://museedemontmartre.tickeasy.com/BundleEx/Menu000000/js?v=zpm95tsotcC5fKm18rmGaKs_k3U2vZl_hRVOWrcQHvQ1
$(document).ready(function () {

    $("#left-nav li.active").parent('ul').addClass("visible");
    $("#left-nav li.active").parents('li:last').addClass("open");
   

    /* Correction de l'avatar qui à la base est dans _JangoFett. */
    /* Je fais la correction ici car le module Menu est présent dans toutes les pages Admin */
    /* et cela évite de refaire l'intégralité des DLL graphiques */
    $('.titleImgUser').html('Image');
    $('.changeImgUser').html('Change');
    $('.deleteImgUser').html('Delete');
    if($('#user_avatar').attr('src') == 'http://galaxyfoot.fr/wp-content/uploads/irec.png')
    {
        $('#user_avatar').attr('src', 'http://www.vivaticket.com/img/vivaticket_logo.svg');
    }
});;
