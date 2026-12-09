/* Expos Paris – petit serveur Cloudflare (Worker) : favoris et « à voir » communs à tous les appareils d'une personne.
 *
 * Seules les adresses /api/… passent par ce code (réglage « run_worker_first » de wrangler.jsonc) ; le reste du site
 * est servi tel quel depuis le dossier site/.
 *
 * Identité : Cloudflare Access protège le site et joint à chaque requête un jeton signé (en-tête
 * Cf-Access-Jwt-Assertion) qui porte l'adresse e-mail de la personne connectée. Le jeton est vérifié ici (signature,
 * équipe ACCESS_EQUIPE, application ACCESS_AUD, date d'expiration) avant toute lecture ou écriture. Tant que ces deux
 * réglages sont vides, la synchronisation est désactivée (réponse 503) et l'application garde les favoris dans le
 * navigateur, comme avant.
 *
 * Stockage : un « Durable Object » (stockage gratuit de Cloudflare, créé automatiquement au déploiement), une entrée
 * par personne : { id de fiche: { favori, avoir, t } } où t est l'heure du dernier changement (millisecondes).
 * Entre deux appareils, le changement le plus récent l'emporte, fiche par fiche.
 *
 * Le robot de synchro quotidienne (GitHub Actions) lit tous les favoris pour les alertes e-mail avec un « jeton de
 * service » Cloudflare Access dont l'identifiant est ACCESS_SERVICE : GET /api/favoris/tous.
 */

const MAX_ENTREES = 3000;
const MAX_OCTETS = 300_000;
const OUBLI_MS = 180 * 86_400_000; // une fiche retirée des favoris est oubliée au bout de 6 mois

const json = (corps, statut = 200) => new Response(JSON.stringify(corps), {
  status: statut,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" },
});

/* ---------- Vérification du jeton Cloudflare Access (RS256, sans dépendance) ---------- */

const b64url = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "=")), (c) => c.charCodeAt(0));
const texte = (octets) => new TextDecoder().decode(octets);

export function lireJeton(jeton) {
  const morceaux = String(jeton || "").split(".");
  if (morceaux.length !== 3) return null;
  try {
    return { entete: JSON.parse(texte(b64url(morceaux[0]))), contenu: JSON.parse(texte(b64url(morceaux[1]))), morceaux };
  } catch {
    return null;
  }
}

const cles = new Map(); // équipe -> { quand, cles: [jwk] }
async function clesEquipe(equipe, recharger = false) {
  const enCache = cles.get(equipe);
  if (enCache && !recharger && Date.now() - enCache.quand < 3_600_000) return enCache.cles;
  const rep = await fetch(`https://${equipe}/cdn-cgi/access/certs`);
  if (!rep.ok) throw new Error(`certificats Access illisibles (${rep.status})`);
  const { keys = [] } = await rep.json();
  cles.set(equipe, { quand: Date.now(), cles: keys });
  return keys;
}

// Identité vérifiée : { email } pour une personne, { service } pour un jeton de service ; null sinon.
export async function identite(requete, env) {
  const equipe = String(env.ACCESS_EQUIPE || "").replace(/^https?:\/\//, "").replace(/\/+$/, "");
  const aud = String(env.ACCESS_AUD || "");
  const lu = lireJeton(requete.headers.get("cf-access-jwt-assertion"));
  if (!lu || lu.entete.alg !== "RS256") return null;
  const { contenu, entete, morceaux } = lu;
  const audiences = Array.isArray(contenu.aud) ? contenu.aud : [contenu.aud];
  if (contenu.iss !== `https://${equipe}` || !audiences.includes(aud)) return null;
  const maintenant = Date.now() / 1000;
  if (!(contenu.exp > maintenant) || (contenu.nbf && contenu.nbf > maintenant + 60)) return null;
  let jwk = (await clesEquipe(equipe)).find((k) => k.kid === entete.kid);
  if (!jwk) jwk = (await clesEquipe(equipe, true)).find((k) => k.kid === entete.kid); // clés renouvelées
  if (!jwk) return null;
  const cle = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", cle, b64url(morceaux[2]), new TextEncoder().encode(`${morceaux[0]}.${morceaux[1]}`));
  if (!ok) return null;
  if (contenu.email) return { email: String(contenu.email).trim().toLowerCase() };
  if (contenu.common_name) return { service: String(contenu.common_name) };
  return null;
}

/* ---------- Fusion des favoris de deux appareils ---------- */

// Garde seulement des entrées bien formées : { id: { favori: bool, avoir: bool, t: nombre } }.
export function nettoyer(entrees) {
  const propres = {};
  if (!entrees || typeof entrees !== "object" || Array.isArray(entrees)) return propres;
  for (const [id, e] of Object.entries(entrees).slice(0, MAX_ENTREES)) {
    if (typeof id !== "string" || !id || id.length > 200 || !e || typeof e !== "object") continue;
    const t = Number(e.t);
    if (!Number.isFinite(t) || t <= 0) continue;
    propres[id] = { favori: e.favori === true, avoir: e.avoir === true, t };
  }
  return propres;
}

// Fiche par fiche, le changement le plus récent l'emporte ; les fiches retirées depuis longtemps sont oubliées.
export function fusionner(a, b, maintenant = Date.now()) {
  const tout = { ...a };
  for (const [id, e] of Object.entries(b)) if (!tout[id] || e.t > tout[id].t) tout[id] = e;
  for (const [id, e] of Object.entries(tout)) if (!e.favori && !e.avoir && maintenant - e.t > OUBLI_MS) delete tout[id];
  return tout;
}

/* ---------- Stockage : un seul Durable Object pour le cercle familial, une clé par personne ---------- */

export class Favoris {
  constructor(state) { this.stockage = state.storage; }

  async fetch(requete) {
    const url = new URL(requete.url);
    const email = url.searchParams.get("email");
    if (url.pathname === "/tous") {
      const tous = {};
      for (const [cle, entrees] of await this.stockage.list({ prefix: "u:" })) tous[cle.slice(2)] = entrees;
      return json({ personnes: tous });
    }
    const cle = `u:${email}`;
    const stocke = (await this.stockage.get(cle)) || {};
    if (requete.method === "GET") return json({ entrees: stocke });
    const fusion = fusionner(stocke, nettoyer((await requete.json()).entrees));
    await this.stockage.put(cle, fusion);
    return json({ entrees: fusion });
  }
}

/* ---------- Adresses /api/… ---------- */

async function api(requete, env) {
  const url = new URL(requete.url);
  const configure = !!(env.ACCESS_EQUIPE && env.ACCESS_AUD && env.FAVORIS);

  // Aide au réglage : ce que porte le jeton de la personne connectée (équipe, application), sans rien stocker.
  if (url.pathname === "/api/moi" && requete.method === "GET") {
    const lu = lireJeton(requete.headers.get("cf-access-jwt-assertion"));
    const qui = configure ? await identite(requete, env).catch(() => null) : null;
    return json({
      synchronisation: configure ? (qui ? "active" : "jeton refusé") : "pas encore activée",
      email: qui?.email || lu?.contenu?.email || null,
      equipe: lu?.contenu?.iss ? String(lu.contenu.iss).replace(/^https:\/\//, "") : null,
      aud: lu ? [].concat(lu.contenu.aud)[0] ?? null : null,
    });
  }

  if (url.pathname !== "/api/favoris" && url.pathname !== "/api/favoris/tous") return json({ erreur: "adresse inconnue" }, 404);
  if (!configure) return json({ erreur: "synchronisation pas encore activée" }, 503);
  const qui = await identite(requete, env).catch(() => null);
  if (!qui) return json({ erreur: "connexion Cloudflare Access requise" }, 401);
  const stockage = env.FAVORIS.get(env.FAVORIS.idFromName("famille"));

  if (url.pathname === "/api/favoris/tous") {
    if (requete.method !== "GET") return json({ erreur: "méthode non permise" }, 405);
    if (!qui.service || qui.service !== env.ACCESS_SERVICE) return json({ erreur: "réservé au robot des alertes" }, 403);
    return stockage.fetch("https://favoris/tous");
  }

  if (!qui.email) return json({ erreur: "personne non identifiée" }, 403);
  const interne = `https://favoris/personne?email=${encodeURIComponent(qui.email)}`;
  if (requete.method === "GET") return stockage.fetch(interne);
  if (requete.method !== "PUT") return json({ erreur: "méthode non permise" }, 405);
  // Pas de requête venue d'un autre site : contenu JSON exigé (un autre site ne peut pas l'envoyer sans autorisation).
  if (!(requete.headers.get("content-type") || "").startsWith("application/json")) return json({ erreur: "JSON attendu" }, 415);
  const corps = await requete.text();
  if (corps.length > MAX_OCTETS) return json({ erreur: "trop de favoris" }, 413);
  let entrees;
  try { entrees = nettoyer(JSON.parse(corps).entrees); } catch { return json({ erreur: "JSON illisible" }, 400); }
  return stockage.fetch(interne, { method: "PUT", body: JSON.stringify({ entrees }), headers: { "content-type": "application/json" } });
}

export default {
  async fetch(requete, env) {
    if (new URL(requete.url).pathname.startsWith("/api/")) {
      try { return await api(requete, env); } catch (err) { return json({ erreur: `erreur du serveur : ${err.message}` }, 500); }
    }
    return env.ASSETS.fetch(requete);
  },
};
