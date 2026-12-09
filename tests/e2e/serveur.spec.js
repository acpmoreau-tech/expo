// Petit serveur des favoris (worker/index.mjs), testé sans navigateur : jetons Cloudflare Access fabriqués ici
// avec une clé de test, stockage simulé en mémoire.
const { test, expect } = require("@playwright/test");
const { webcrypto } = require("node:crypto");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

test.beforeEach(({}, testInfo) => test.skip(testInfo.project.name !== "ordinateur", "sans navigateur : une seule fois"));

const EQUIPE = "famille.cloudflareaccess.com";
const AUD = "aud-de-l-application";

const b64 = (o) => Buffer.from(typeof o === "string" ? o : JSON.stringify(o)).toString("base64url");

async function preparer() {
  const serveur = await import(pathToFileURL(path.join(__dirname, "../../worker/index.mjs")).href);
  const paire = await webcrypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
  const kid = `cle-${Math.random()}`; // une clé neuve par test (le serveur garde les clés en mémoire une heure)
  const jwk = { ...(await webcrypto.subtle.exportKey("jwk", paire.publicKey)), kid };
  const autre = await webcrypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign"]);
  // Certificats de l'équipe Access servis par un faux réseau.
  globalThis.fetch = async (url) => {
    if (String(url) === `https://${EQUIPE}/cdn-cgi/access/certs`) return new Response(JSON.stringify({ keys: [jwk] }));
    return new Response("inconnu", { status: 404 });
  };
  async function jeton(contenu, cle = paire.privateKey) {
    const tete = b64({ alg: "RS256", kid });
    const corps = b64({ iss: `https://${EQUIPE}`, aud: [AUD], exp: Math.floor(Date.now() / 1000) + 600, ...contenu });
    const signature = await webcrypto.subtle.sign("RSASSA-PKCS1-v1_5", cle, new TextEncoder().encode(`${tete}.${corps}`));
    return `${tete}.${corps}.${Buffer.from(signature).toString("base64url")}`;
  }
  // Stockage simulé : un Durable Object « Favoris » unique, en mémoire.
  const donnees = new Map();
  const stockage = {
    get: async (k) => structuredClone(donnees.get(k)),
    put: async (k, v) => { donnees.set(k, structuredClone(v)); },
    list: async ({ prefix }) => new Map([...donnees].filter(([k]) => k.startsWith(prefix))),
  };
  const objet = new serveur.Favoris({ storage: stockage });
  const env = {
    ACCESS_EQUIPE: EQUIPE, ACCESS_AUD: AUD, ACCESS_SERVICE: "robot.access",
    FAVORIS: { idFromName: (n) => n, get: () => ({ fetch: (url, init) => objet.fetch(new Request(url, init)) }) },
    ASSETS: { fetch: async () => new Response("page du site") },
  };
  const appel = async (chemin, { jwt, methode = "GET", corps, type = "application/json", reglages = env } = {}) => {
    const headers = {};
    if (jwt) headers["cf-access-jwt-assertion"] = jwt;
    if (corps !== undefined) headers["content-type"] = type;
    const rep = await serveur.default.fetch(new Request(`https://expo.exemple.dev${chemin}`, {
      method: methode, headers, body: corps === undefined ? undefined : JSON.stringify(corps) }), reglages);
    return { statut: rep.status, corps: rep.headers.get("content-type")?.includes("json") ? await rep.json() : await rep.text() };
  };
  return { serveur, jeton, appel, env, autre, donnees };
}

test.describe("serveur des favoris", () => {
  test("favoris d'une personne : lus et enregistrés d'un appareil à l'autre, le plus récent l'emporte", async () => {
    const { jeton, appel } = await preparer();
    const anne = await jeton({ email: "Anne@Exemple.fr" });
    const t1 = Date.now() - 60_000, t2 = Date.now() - 30_000, t0 = Date.now() - 90_000;
    expect(await appel("/api/favoris", { jwt: anne })).toEqual({ statut: 200, corps: { entrees: {} } });

    // Téléphone : ajoute deux favoris.
    let r = await appel("/api/favoris", { jwt: anne, methode: "PUT", corps: { entrees: {
      "t:monet": { favori: true, avoir: false, t: t1 }, "t:photo": { favori: false, avoir: true, t: t1 } } } });
    expect(r.statut).toBe(200);
    // Ordinateur : avait retiré Monet plus tard, et une ancienne version de la photo.
    r = await appel("/api/favoris", { jwt: anne, methode: "PUT", corps: { entrees: {
      "t:monet": { favori: false, avoir: false, t: t2 }, "t:photo": { favori: false, avoir: false, t: t0 },
      "mauvais": { favori: "oui", t: "hier" } } } });
    expect(r.corps.entrees).toEqual({
      "t:monet": { favori: false, avoir: false, t: t2 }, "t:photo": { favori: false, avoir: true, t: t1 } });

    // Une autre personne a sa propre liste ; l'adresse e-mail est comparée sans majuscules.
    const paul = await jeton({ email: "paul@exemple.fr" });
    expect((await appel("/api/favoris", { jwt: paul })).corps).toEqual({ entrees: {} });
    expect((await appel("/api/favoris", { jwt: await jeton({ email: "anne@exemple.fr" }) })).corps.entrees["t:photo"].avoir).toBe(true);
  });

  test("jetons refusés : absent, mauvaise signature, autre application, expiré", async () => {
    const { jeton, appel, autre } = await preparer();
    expect((await appel("/api/favoris")).statut).toBe(401);
    expect((await appel("/api/favoris", { jwt: await jeton({ email: "a@b.fr" }, autre.privateKey) })).statut).toBe(401);
    expect((await appel("/api/favoris", { jwt: await jeton({ email: "a@b.fr", aud: ["autre"] }) })).statut).toBe(401);
    expect((await appel("/api/favoris", { jwt: await jeton({ email: "a@b.fr", iss: "https://pirate.cloudflareaccess.com" }) })).statut).toBe(401);
    expect((await appel("/api/favoris", { jwt: await jeton({ email: "a@b.fr", exp: 1000 }) })).statut).toBe(401);
    // Écriture sans contenu JSON (formulaire d'un autre site) : refusée.
    const ok = await jeton({ email: "a@b.fr" });
    expect((await appel("/api/favoris", { jwt: ok, methode: "PUT", corps: { entrees: {} }, type: "text/plain" })).statut).toBe(415);
    expect((await appel("/api/favoris", { jwt: ok, methode: "DELETE" })).statut).toBe(405);
  });

  test("pas encore activé : 503, et /api/moi donne les réglages à recopier", async () => {
    const { jeton, appel, env } = await preparer();
    const vide = { ...env, ACCESS_EQUIPE: "", ACCESS_AUD: "" };
    const jwt = await jeton({ email: "anne@exemple.fr" });
    expect((await appel("/api/favoris", { jwt, reglages: vide })).statut).toBe(503);
    expect((await appel("/api/moi", { jwt, reglages: vide })).corps).toEqual({
      synchronisation: "pas encore activée", email: "anne@exemple.fr", equipe: EQUIPE, aud: AUD });
    expect((await appel("/api/moi", { jwt })).corps.synchronisation).toBe("active");
    expect((await appel("/api/inconnu", { jwt })).statut).toBe(404);
    // Le reste du site n'est pas concerné.
    expect(await appel("/index.html")).toEqual({ statut: 200, corps: "page du site" });
  });

  test("robot des alertes : lit les favoris de tout le monde avec son jeton de service, et lui seul", async () => {
    const { jeton, appel } = await preparer();
    const anne = await jeton({ email: "anne@exemple.fr" });
    await appel("/api/favoris", { jwt: anne, methode: "PUT", corps: { entrees: { "t:monet": { favori: true, avoir: false, t: 5 } } } });
    expect((await appel("/api/favoris/tous", { jwt: anne })).statut).toBe(403);
    expect((await appel("/api/favoris/tous", { jwt: await jeton({ common_name: "intrus.access" }) })).statut).toBe(403);
    const r = await appel("/api/favoris/tous", { jwt: await jeton({ common_name: "robot.access" }) });
    expect(r).toEqual({ statut: 200, corps: { personnes: { "anne@exemple.fr": { "t:monet": { favori: true, avoir: false, t: 5 } } } } });
  });

  test("fiches retirées depuis plus de 6 mois oubliées", async () => {
    const { serveur } = await preparer();
    const maintenant = 400 * 86_400_000;
    const r = serveur.fusionner({ a: { favori: false, avoir: false, t: 1 }, b: { favori: true, avoir: false, t: 1 } },
      { c: { favori: false, avoir: false, t: maintenant - 1000 } }, maintenant);
    expect(Object.keys(r).sort()).toEqual(["b", "c"]);
  });
});
