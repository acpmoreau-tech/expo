// https://museedemontmartre.tickeasy.com/Content/common/maintenance/maintenance.js
/* Scripts de maintenance dev */

// Vérification du mot se passe saisi
function CheckPassword() {
  $.ajax({
    url: "/SAPI/GATWebserv/CheckPasswordTest",
    data: { password: $("#password-mode-test").val() },
    type: "POST",
    success: function (data) {
      if (data == true) {
        $("#myPasswordModal").modal("hide");
        $(".page-content").css({ opacity: 1 });
        $(".page-header").css({ opacity: 1 });
        $(".sticky-footer").css({ opacity: 1 });
      }
    },
  });
}
// Initialisation necessaires à l'affichage des élements de maintenance
function InitMaintenance() {
  if (TypeBDD != undefined && TypeBDD == 1) {
    $.ajax({
      url: "/SAPI/GATWebserv/GetPasswordTestHasRead",
      type: "POST",
      success: function (data) {
        if (data == undefined || data == "") {
          $("#myPasswordModal").modal({
            backdrop: false,
            keyboard: false,
          });
          $("#myPasswordModal").modal("handleUpdate");
          $(".page-content").css({ opacity: 0.2 });
          $(".page-header").css({ opacity: 0.2 });
          $(".sticky-footer").css({ opacity: 0.2 });
        }
      },
    });
    $(".test-band").show();
  } else {
    $(".test-band").hide();
  }

  $("button[name=valid_password_test]").on("click", function () {
    CheckPassword();
  });

  $("#password-mode-test").on("keypress", function (e) {
    if (e.which == 13) {
      CheckPassword();
    }
  });
}

//Nouvel Init Maintenance suite màj bootstrap
function InitMaintenanceNew() {
  if (TypeBDD != undefined && TypeBDD == 1) {
    $.ajax({
      url: "/SAPI/GATWebserv/GetPasswordTestHasRead",
      type: "POST",
      success: function (data) {
        if (data == undefined || data == "") {
          var myModal = new bootstrap.Modal(
            document.getElementById("myPasswordModal"),
            {
              backdrop: "static",
              keyboard: false,
            }
          );
          myModal.toggle();
          $("#myPasswordModal").modal("handleUpdate");
          $(".page-content").css({ opacity: 0.2 });
          $(".page-header").css({ opacity: 0.2 });
          $(".sticky-footer").css({ opacity: 0.2 });
        }
      },
    });
    $(".test-band").show();
  } else {
    $(".test-band").hide();
  }

  $("button[name=valid_password_test]").on("click", function () {
    CheckPassword();
  });

  $("#password-mode-test").on("keypress", function (e) {
    if (e.which == 13) {
      CheckPassword();
    }
  });
}
