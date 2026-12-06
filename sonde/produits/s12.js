// https://statics.digitick.com/ext/billetterie5/ressource/js/../../site/museeorangerie/js/main.js?v=7086a462cf63b9341a640e6c656191e2

document.addEventListener('DOMContentLoaded', function initializeEvents() {
	const targetDiv = document.querySelectorAll(".content-drop");
	const btn = document.querySelectorAll(".toggle-info");

	btn.forEach(function(event, index) {
		event.addEventListener("click", function() {
			targetDiv.forEach(function(div, e) {
				if (e !== index && div.classList.contains("show")) {
					div.classList.remove("show");
					btn[e].classList.remove("active");
				}
			});

			let currentTarget = targetDiv[index];
			currentTarget.classList.toggle("show");
			event.classList.toggle("active");
		});
	});
});

// message d'alerte

document.addEventListener("DOMContentLoaded", function () {
	const alertBanner = document.getElementById("alert-banner");
	const closeButton = document.querySelector(".alert-close");

	const STORAGE_KEY = "alertBannerClosedAt";
	const DELAY_MS = 1 * 60 * 60 * 1000;

	const closedAt = localStorage.getItem(STORAGE_KEY);
	const now = Date.now();

	if (closedAt && now - closedAt < DELAY_MS) {
		alertBanner.style.display = "none";
		return;
	}

	closeButton.addEventListener("click", function () {
		alertBanner.style.display = "none";
		localStorage.setItem(STORAGE_KEY, now);
	});
});

// Mentions legales & Politique de confidentialité

document.addEventListener("DOMContentLoaded", function () {

	function openPdfCentered(url, windowName) {

		var screenWidth = window.screen.width;
		var screenHeight = window.screen.height;

		var width, height;

		// Mobile
		if (screenWidth < 768) {
			width = screenWidth;
			height = screenHeight;
		} else {
		// Desktop
			width = 900;
			height = 1200;
		}

		// Centrer la fenêtre
		var left = Math.max(0, (screenWidth - width) / 2);
		var top = Math.max(0, (screenHeight - height) / 2);

		window.open(
			url,
			windowName,
			"width=" + width +
			",height=" + height +
			",left=" + left +
			",top=" + top +
			",scrollbars=yes,resizable=yes"
		);
	}

	// Mentions légales
	var ml = document.querySelector("#ml2 a");
	if (ml) {
		ml.addEventListener("click", function (e) {
			e.preventDefault();
			openPdfCentered(this.href, "mentionsLegales");
		});
	}

	// Politique de confidentialité
	var rgpd = document.querySelector("#donnesperso2 a");
	if (rgpd) {
		rgpd.addEventListener("click", function (e) {
			e.preventDefault();
			openPdfCentered(this.href, "politiqueConfidentialite");
		});
	}

});

// Cross-selling : sortie du tiroir par la droite
// (clic sur "Poursuivre ma commande" ou "Fermer") avant l'action d'origine

document.addEventListener("click", function (e) {
	if (!e.target.closest) return;
	var zone = e.target.closest("#popCross .footer .button, #popCross .header");
	if (!zone) return;

	// element portant le gestionnaire d'origine (cf. CrossSellingV2.bindCloseButton / bindContinueButton) :
	// - en-tete : #depop ou .header .button (un clic ailleurs dans l'en-tete est redirige vers #depop)
	// - pied : l'element clique, le clic remonte jusqu'a .footer .button
	var origin;
	if (zone.classList.contains("header")) {
		origin = e.target.closest("#depop, .header .button") || zone.querySelector("#depop");
		if (!origin) return;
	} else {
		origin = e.target;
	}
	if (origin.dataset.csReplay === "1") {
		delete origin.dataset.csReplay;
		return;
	}

	var pop = document.getElementById("popCross");
	if (!pop) return;
	if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

	e.preventDefault();
	e.stopImmediatePropagation();

	if (pop.classList.contains("is-leaving")) return;
	pop.classList.add("is-leaving");

	var done = false;
	function replay() {
		if (done) return;
		done = true;
		origin.dataset.csReplay = "1";
		origin.click();
		// on retire la classe seulement une fois la popup masquee/retiree,
		// pour eviter que le tiroir ne reglisse a l'ecran avant le changement de page
		var tries = 0;
		var watch = setInterval(function () {
			tries++;
			var hidden = !document.body.contains(pop) || window.getComputedStyle(pop).display === "none";
			if (hidden || tries > 100) {
				clearInterval(watch);
				pop.classList.remove("is-leaving");
			}
		}, 100);
	}
	var drawer = pop.querySelector(".popupCrossSelling");
	if (drawer) drawer.addEventListener("animationend", replay, { once: true });
	setTimeout(replay, 450);
}, true);
