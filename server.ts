import express, { Request, Response, NextFunction } from 'express';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { comparerAlertes, correspondRegion } from './src/utils/alertesTri';
import { parserDateLimite } from './src/utils/dates';
import { lireOrigine } from './src/utils/sources';
import { AvisSource, DonneesAccueil, JOURS_ATTRIBUTION, preparerAccueil } from './src/utils/accueilAvis';
import { estAttribution, lireType, separerAlertes } from './src/utils/attributions';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ============================================================================
// SERVER LOG CAPTURE RING BUFFER (Diagnostic monitoring)
// ============================================================================

interface ServerLogEntry {
  id: number;
  timestamp: string;
  level: 'info' | 'warn' | 'error';
  message: string;
}

const recentServerLogs: ServerLogEntry[] = [];
let nextLogId = 1;

// Masque les secrets (jetons de session, clé du proxy, mots de passe, jeton de lien de connexion)
// avant toute écriture dans le journal : mémoire du diagnostic ET console du serveur.
function masquerSecrets(texte: string): string {
  let t = String(texte);
  const secretProxy = (process.env.PROXY_SHARED_SECRET || '').trim();
  if (secretProxy.length >= 8) t = t.split(secretProxy).join('***');
  return t
    .replace(/([?&](?:token|proxyKey|jeton|key|secret|password|motDePasse)=)[^&\s)"']+/gi, '$1***')
    .replace(/(Bearer\s+)[A-Za-z0-9._~+\/=-]+/gi, '$1***')
    .replace(/("(?:token|proxyKey|jeton|motDePasse|nouveauMotDePasse|ancienMotDePasse|password|secret)"\s*:\s*")[^"]*(")/gi, '$1***$2')
    .replace(/(#acces=)[0-9a-fA-F]{64}/g, '$1***');
}

function captureLog(level: 'info' | 'warn' | 'error', ...args: any[]) {
  const msg = masquerSecrets(args.map(a => (typeof a === 'object' ? JSON.stringify(a) : String(a))).join(' '));
  recentServerLogs.push({
    id: nextLogId++,
    timestamp: new Date().toISOString(),
    level,
    message: msg
  });
  if (recentServerLogs.length > 60) {
    recentServerLogs.shift();
  }
}

const origLog = console.log;
const origWarn = console.warn;
const origErr = console.error;

const masquerArg = (a: any) =>
  typeof a === 'string' ? masquerSecrets(a) : (a instanceof Error ? masquerSecrets(a.stack || a.message) : a);

console.log = (...args: any[]) => {
  captureLog('info', ...args);
  origLog(...args.map(masquerArg));
};
console.warn = (...args: any[]) => {
  captureLog('warn', ...args);
  origWarn(...args.map(masquerArg));
};
console.error = (...args: any[]) => {
  captureLog('error', ...args);
  origErr(...args.map(masquerArg));
};

const app = express();

// Configuration trust proxy pour récupérer l'adresse IP réelle du client (ex. derrière Cloud Run)
app.set('trust proxy', 1);

const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// ============================================================================
// RATE LIMITING EN MÉMOIRE PAR ADRESSE IP (Sans dépendance externe)
// - /api/auth/login, connexion par lien (/api/auth/lien) et demande pilote (/api/public/pilote) : 10 requêtes / minute
// - /api/public/radar-ticker : 30 requêtes / minute
// - Reste de /api/* : 120 requêtes / minute
// Dépassement -> HTTP 429 + Retry-After + message en français
// Purge automatique des compteurs expirés toutes les 60 secondes
// ============================================================================

interface RateLimitBucket {
  count: number;
  resetTime: number; // timestamp en ms
}

const rateLimitStores = {
  auth: new Map<string, RateLimitBucket>(),
  radar: new Map<string, RateLimitBucket>(),
  api: new Map<string, RateLimitBucket>()
};

// Purge périodique pour éviter toute fuite de mémoire
setInterval(() => {
  const now = Date.now();
  for (const store of Object.values(rateLimitStores)) {
    for (const [ip, bucket] of store.entries()) {
      if (bucket.resetTime <= now) {
        store.delete(ip);
      }
    }
  }
}, 60000).unref();

function getRouteCategory(req: Request): 'auth' | 'radar' | 'api' {
  const rawPath = req.path || '';
  const queryRoute = String(req.query.route || '');
  const bodyRoute = (req.body && typeof req.body === 'object' && req.body.route) ? String(req.body.route) : '';
  const fullContext = `${rawPath} ${queryRoute} ${bodyRoute}`;

  if (fullContext.includes('/auth/login') || fullContext.includes('/auth/lien') || fullContext.includes('/auth/google') || fullContext.includes('/public/pilote')) {
    return 'auth';
  }
  if (rawPath.startsWith('/public/accueil') || rawPath.startsWith('/api/public/accueil')) {
    return 'radar';
  }
  if (rawPath.startsWith('/public/radar-ticker') || rawPath.startsWith('/api/public/radar-ticker') || queryRoute.includes('/public/radar-ticker')) {
    return 'radar';
  }
  return 'api';
}

// Middleware de limitation de débit pour toutes les routes /api/*
app.use('/api', (req: Request, res: Response, next: NextFunction) => {
  const clientIp = (req.ip || req.socket.remoteAddress || '127.0.0.1').trim();
  const category = getRouteCategory(req);

  const limits: Record<'auth' | 'radar' | 'api', number> = {
    auth: 10,
    radar: 30,
    api: 120
  };

  const maxAllowed = limits[category];
  const store = rateLimitStores[category];
  const now = Date.now();

  let bucket = store.get(clientIp);
  if (!bucket || bucket.resetTime <= now) {
    bucket = { count: 1, resetTime: now + 60000 };
    store.set(clientIp, bucket);
    return next();
  }

  if (bucket.count >= maxAllowed) {
    const retryAfterSeconds = Math.max(1, Math.ceil((bucket.resetTime - now) / 1000));
    res.set('Retry-After', String(retryAfterSeconds));
    return res.status(429).json({
      succes: false,
      code: 429,
      message: "Trop de requêtes. Veuillez patienter avant de réessayer.",
      donnees: null,
      timestamp: new Date().toISOString()
    });
  }

  bucket.count++;
  next();
});

// ============================================================================
// PROXY HELPER & ROUTE FORWARDER (Avec AbortController & Retry intelligent)
// ============================================================================

const APPS_SCRIPT_TIMEOUT_MS = Number(process.env.APPS_SCRIPT_TIMEOUT_MS) || 28000;
const APPS_SCRIPT_TIMEOUT_ADMIN_MS = 125000;

const getEffectiveApiUrl = (): string => {
  const raw = (process.env.API_URL || '').trim();
  if (!raw || raw.includes('VOTRE_DEPLOYMENT_ID')) return '';
  if (raw.startsWith('https://script.google.com')) return raw;
  // If user provided deployment ID starting with AKfycb, construct full Web App URL
  if (raw.startsWith('AKfycb')) {
    return `https://script.google.com/macros/s/${raw}/exec`;
  }
  return raw;
};

const isRealApiConfigured = () => {
  const url = getEffectiveApiUrl();
  return Boolean(
    url &&
    url.trim() !== '' &&
    url.startsWith('https://script.google.com') &&
    !url.includes('VOTRE_DEPLOYMENT_ID')
  );
};

// Forwarding helper to Google Apps Script Web App
async function executeForwardRequest(req: Request, targetRoute: string, timeoutMs: number) {
  const url = getEffectiveApiUrl();
  const urlObj = new URL(url);
  urlObj.searchParams.set('route', targetRoute);
  urlObj.searchParams.set('proxyKey', process.env.PROXY_SHARED_SECRET || '');

  // Copy incoming query params
  for (const [key, value] of Object.entries(req.query)) {
    if (key !== 'route') {
      urlObj.searchParams.set(key, String(value));
    }
  }

  // Check auth token from header or query
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    urlObj.searchParams.set('token', authHeader.substring(7));
  } else if (req.query.token) {
    urlObj.searchParams.set('token', String(req.query.token));
  }

  // IP reelle du client (jamais celle fournie par l'appelant) : Apps Script la lit via
  // e.parameter.ip (saasExtraireIp) pour journaliser les sessions et les audits.
  // req.socket est absent sur la requete factice construite par estAdministrateur/resoudreClient
  // pour revalider un jeton : sans l'optionnel ici, cette ligne plantait a chaque appel (l'erreur
  // etait avalee silencieusement plus haut, donc le jeton semblait toujours invalide).
  urlObj.searchParams.set('ip', (req.ip || req.socket?.remoteAddress || '').trim());

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const clientUserAgent = req.headers['user-agent'];
  const options: RequestInit = {
    method: req.method,
    headers: {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
      // Transmis tel quel : Apps Script le lit via e.headers["User-Agent"] (saasExtraireUserAgent).
      ...(clientUserAgent ? { 'User-Agent': clientUserAgent } : {})
    },
    redirect: 'follow',
    signal: controller.signal
  };

  if (req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH') {
    const rawBody = (req.body && typeof req.body === 'object') ? req.body : {};
    const authToken = authHeader?.startsWith('Bearer ') ? authHeader.substring(7) : (req.query.token as string | undefined);
    const bodyWithRoute = {
      ...rawBody,
      route: rawBody.route || targetRoute,
      ...(authToken && !rawBody.token ? { token: authToken } : {})
    };
    options.body = JSON.stringify(bodyWithRoute);
  }

  try {
    const response = await fetch(urlObj.toString(), options);
    clearTimeout(timer);
    const text = await response.text();

    try {
      const parsed = JSON.parse(text);
      return { ok: true, isJson: true, data: parsed, httpStatus: response.status };
    } catch {
      return {
        ok: false,
        isJson: false,
        data: {
          succes: false,
          code: 502,
          message: "Réponse inattendue du service de données, réessayez dans un instant.",
          donnees: null,
          timestamp: new Date().toISOString()
        },
        httpStatus: response.status
      };
    }
  } catch (err: any) {
    clearTimeout(timer);
    const isTimeout = err.name === 'AbortError' || err.code === 20 || String(err.message).includes('aborted');
    return {
      ok: false,
      isJson: false,
      isTimeout,
      data: {
        succes: false,
        code: isTimeout ? 504 : 502,
        message: isTimeout
          ? "Délai d’attente dépassé lors de la communication avec le service de données."
          : `Erreur de connexion avec l'API Google Apps Script : ${err.message || 'Échec réseau'}`,
        donnees: null,
        timestamp: new Date().toISOString()
      },
      httpStatus: isTimeout ? 504 : 502
    };
  }
}

async function forwardToAppsScript(req: Request, targetRoute: string) {
  const isPostAdmin = (req.method === 'POST' || req.method === 'PUT') && targetRoute.startsWith('/admin/');
  const timeoutMs = isPostAdmin ? APPS_SCRIPT_TIMEOUT_ADMIN_MS : APPS_SCRIPT_TIMEOUT_MS;

  // Première tentative
  const firstAttempt = await executeForwardRequest(req, targetRoute, timeoutMs);

  // Si réponse JSON valide (même avec succes: false / 401 / 403 / 404), on retourne directement
  if (firstAttempt.isJson) {
    return firstAttempt.data;
  }

  // Seules les requêtes GET sont relancées en cas d'échec réseau, timeout ou non-JSON
  if (req.method === 'GET') {
    await new Promise(resolve => setTimeout(resolve, 800));
    const retryAttempt = await executeForwardRequest(req, targetRoute, timeoutMs);
    if (retryAttempt.isJson) {
      return retryAttempt.data;
    }
    return retryAttempt.data;
  }

  return firstAttempt.data;
}

// Vérifie que l'appelant est un administrateur connecté (en-tête Authorization uniquement,
// jamais dans l'adresse). Résultat gardé 60 s (accepté) ou 15 s (refusé) pour ne pas solliciter
// Apps Script à chaque appel. Sans en-tête, aucun appel à Apps Script n'est fait.
const adminCache = new Map<string, { ok: boolean; exp: number }>();
// Appels /auth/verify déjà en vol par jeton : plusieurs requêtes (ex. plusieurs écrans qui se
// chargent juste après la connexion) partagent le même appel à Apps Script au lieu d'en relancer
// un chacune, ce qui évitait aussi de retomber plusieurs fois de suite sur une session tout juste
// écrite (et pas forcément encore relisible) dans la feuille SAAS_SESSIONS.
const adminEnVol = new Map<string, Promise<boolean>>();
let verifsAdminFenetre = { debut: 0, n: 0 };
async function estAdministrateur(req: Request): Promise<boolean> {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) return false;
  const token = auth.substring(7).trim();
  if (!token || token.length > 512) return false;

  const cached = adminCache.get(token);
  if (cached && cached.exp > Date.now()) return cached.ok;

  const dejaEnVol = adminEnVol.get(token);
  if (dejaEnVol) return dejaEnVol;

  const appel = (async () => {
    // Plafond : au plus 20 vérifications par minute auprès d'Apps Script (les réponses en cache ou
    // déjà en vol ne comptent pas), pour qu'une série de faux jetons ne consomme pas le quota.
    const maintenant = Date.now();
    if (maintenant - verifsAdminFenetre.debut > 60_000) verifsAdminFenetre = { debut: maintenant, n: 0 };
    if (verifsAdminFenetre.n >= 20) return false;
    verifsAdminFenetre.n++;

    let ok = false;
    try {
      if (isRealApiConfigured()) {
        const rep = await forwardToAppsScript(
          { method: 'GET', query: {}, headers: { authorization: `Bearer ${token}` } } as any,
          '/auth/verify'
        );
        ok = Boolean(rep && rep.succes === true && rep.donnees && rep.donnees.role === 'ADMIN');
      }
    } catch {
      ok = false;
    }

    if (adminCache.size >= 500) adminCache.clear();
    adminCache.set(token, { ok, exp: Date.now() + (ok ? 60_000 : 15_000) });
    return ok;
  })();

  adminEnVol.set(token, appel);
  try {
    return await appel;
  } finally {
    adminEnVol.delete(token);
  }
}

// Résout l'idClient du titulaire du jeton (en-tête Authorization uniquement), via /auth/verify.
// Même logique de cache que estAdministrateur : 60 s si résolu, 15 s si non, pour ne pas
// solliciter Apps Script à chaque appel.
const clientCache = new Map<string, { idClient: string | null; exp: number }>();
// Même principe de partage des appels en vol que pour estAdministrateur : évite qu'un lot
// d'écrans client chargés juste après la connexion (dashboard, régions, procédures, chronologie,
// top MO, alertes, compteur) relance chacun son propre /auth/verify sur un jeton tout juste émis.
const clientEnVol = new Map<string, Promise<string | null>>();
let verifsClientFenetre = { debut: 0, n: 0 };
async function resoudreClient(req: Request): Promise<string | null> {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) return null;
  const token = auth.substring(7).trim();
  if (!token || token.length > 512) return null;

  const cached = clientCache.get(token);
  if (cached && cached.exp > Date.now()) return cached.idClient;

  const dejaEnVol = clientEnVol.get(token);
  if (dejaEnVol) return dejaEnVol;

  const appel = (async () => {
    const maintenant = Date.now();
    if (maintenant - verifsClientFenetre.debut > 60_000) verifsClientFenetre = { debut: maintenant, n: 0 };
    if (verifsClientFenetre.n >= 20) return null;
    verifsClientFenetre.n++;

    let idClient: string | null = null;
    try {
      if (isRealApiConfigured()) {
        const rep = await forwardToAppsScript(
          { method: 'GET', query: {}, headers: { authorization: `Bearer ${token}` } } as any,
          '/auth/verify'
        );
        if (rep && rep.succes === true && rep.donnees && rep.donnees.idClient) {
          idClient = String(rep.donnees.idClient);
        }
      }
    } catch {
      idClient = null;
    }

    if (clientCache.size >= 500) clientCache.clear();
    clientCache.set(token, { idClient, exp: Date.now() + (idClient ? 60_000 : 15_000) });
    return idClient;
  })();

  clientEnVol.set(token, appel);
  try {
    return await appel;
  } finally {
    clientEnVol.delete(token);
  }
}

function scanSourceForDirectCalls(): Array<{ file: string; line: number; snippet: string }> {
  const results: Array<{ file: string; line: number; snippet: string }> = [];
  const srcDir = path.resolve(__dirname, 'src');

  function scanDir(dir: string) {
    if (!fs.existsSync(dir)) return;
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        scanDir(fullPath);
      } else if (/\.(tsx?|jsx?|html|css)$/.test(entry.name)) {
        try {
          const content = fs.readFileSync(fullPath, 'utf-8');
          const lines = content.split('\n');
          lines.forEach((line, index) => {
            const trimmed = line.trim();
            if (
              trimmed.includes('script.google.com') &&
              !trimmed.includes('VOTRE_DEPLOYMENT_ID') &&
              (trimmed.includes('fetch(') || trimmed.includes('axios') || trimmed.includes('http') || trimmed.includes('XMLHttpRequest'))
            ) {
              results.push({
                file: path.relative(__dirname, fullPath),
                line: index + 1,
                snippet: trimmed
              });
            }
          });
        } catch {
          // ignore read error
        }
      }
    }
  }

  scanDir(srcDir);
  return results;
}

// ============================================================================
// API ROUTES HANDLER (/api/*)
// ============================================================================

app.get('/api/diagnostic/status', async (req: Request, res: Response) => {
  const effectiveUrl = getEffectiveApiUrl();
  const configured = isRealApiConfigured();
  const masked = effectiveUrl ? (effectiveUrl.length > 35 ? effectiveUrl.substring(0, 35) + '...' : effectiveUrl) : '';
  const admin = await estAdministrateur(req);
  const proxySecret = (process.env.PROXY_SHARED_SECRET || '').trim();
  const proxySecretConforme = proxySecret.length >= 32;

  res.set('Cache-Control', 'no-store');
  res.json({
    succes: true,
    code: 200,
    donnees: {
      apiUrlServer: admin ? effectiveUrl : masked,
      apiUrlServerMasked: masked,
      isConfigured: configured,
      mode: configured ? 'APPS_SCRIPT_PRODUCTION' : 'NON_CONFIGURE',
      ...(admin ? { proxySecretConforme } : {}),
      directCalls: admin ? scanSourceForDirectCalls() : [],
      serverLogs: admin ? recentServerLogs.slice(-20) : [],
      journalReserve: !admin
    },
    timestamp: new Date().toISOString()
  });
});

app.get('/api/config', (_req: Request, res: Response) => {
  const effectiveUrl = getEffectiveApiUrl();
  const configured = isRealApiConfigured();
  res.json({
    succes: true,
    code: 200,
    donnees: {
      isConfigured: configured,
      mode: configured ? 'APPS_SCRIPT_PRODUCTION' : 'NON_CONFIGURE',
      apiUrlDisplay: configured ? effectiveUrl.substring(0, 35) + '...' : 'Non configuré',
      googleClientId: (process.env.GOOGLE_CLIENT_ID || '').trim() || null,
      version: '1.0.0-PROD'
    },
    timestamp: new Date().toISOString()
  });
});

// ============================================================================
// PUBLIC RADAR TICKER (Lot 1c : Résistance aux pannes, Cache 24h & Déduplication de promesses)
// - Cache frais : 5 minutes (PUBLIC_RADAR_FRESH_TTL_MS = 5 min)
// - Rétention de repli : 24 heures (PUBLIC_RADAR_MAX_STALE_MS = 24 h)
// - Promesse unique en vol : évite les appels simultanés vers Apps Script
// - En cas d'échec après expiration des 5 min : renvoie les dernières données réelles avec perime: true
// - Sans données réelles en mémoire : renvoie la réponse vide standard
// ============================================================================

interface LastRealRadarSnapshot {
  data: any;
  timestamp: number;
}

let lastRealRadarSnapshot: LastRealRadarSnapshot | null = null;
let inFlightRadarPromise: Promise<any> | null = null;

const PUBLIC_RADAR_FRESH_TTL_MS = 5 * 60 * 1000;       // 5 minutes de validité nominale
const PUBLIC_RADAR_MAX_STALE_MS = 24 * 60 * 60 * 1000; // 24 heures de rétention maximale en cas de panne

async function fetchRadarTickerShared(): Promise<any> {
  if (inFlightRadarPromise) {
    return inFlightRadarPromise;
  }

  inFlightRadarPromise = (async () => {
    try {
      const apiResponse = await forwardToAppsScript(
        { method: 'GET', query: {}, headers: {} } as any,
        '/public/radar-ticker'
      );
      if (apiResponse && apiResponse.succes && apiResponse.donnees && !apiResponse.donnees.simulation) {
        lastRealRadarSnapshot = {
          data: apiResponse.donnees,
          timestamp: Date.now()
        };
      }
      return apiResponse;
    } catch (err) {
      console.warn('[Radar Public Ticker] Erreur lors du rafraîchissement Apps Script:', err);
      return null;
    } finally {
      inFlightRadarPromise = null;
    }
  })();

  return inFlightRadarPromise;
}

app.get('/api/public/radar-ticker', async (_req: Request, res: Response) => {
  const now = Date.now();

  // 1. Cache nominal frais (< 5 minutes)
  if (lastRealRadarSnapshot && (now - lastRealRadarSnapshot.timestamp < PUBLIC_RADAR_FRESH_TTL_MS)) {
    return res.json({
      succes: true,
      code: 200,
      message: "Radar Ticker récupéré du cache frais (TTL 5 min)",
      donnees: {
        ...lastRealRadarSnapshot.data,
        perime: false
      },
      timestamp: new Date().toISOString()
    });
  }

  // 2. Si l'API réelle est configurée, tentative de rafraîchissement (partagée entre requêtes concurrentes)
  if (isRealApiConfigured()) {
    const apiResponse = await fetchRadarTickerShared();
    if (apiResponse && apiResponse.succes && apiResponse.donnees && !apiResponse.donnees.simulation) {
      return res.json({
        succes: true,
        code: 200,
        message: "Radar Ticker actualisé depuis Apps Script",
        donnees: {
          ...apiResponse.donnees,
          perime: false
        },
        timestamp: new Date().toISOString()
      });
    }
  }

  // 3. Repli résistant : si Apps Script a échoué mais qu'une réponse réelle existe depuis < 24 h
  if (lastRealRadarSnapshot && (now - lastRealRadarSnapshot.timestamp < PUBLIC_RADAR_MAX_STALE_MS)) {
    return res.json({
      succes: true,
      code: 200,
      message: "Radar Ticker renvoyé depuis la dernière synchronisation réelle (données en cache périmées)",
      donnees: {
        ...lastRealRadarSnapshot.data,
        perime: true
      },
      timestamp: new Date().toISOString()
    });
  }

  // 4. Repli vide sans aucune donnée réelle en mémoire (ne fabrique JAMAIS de fausses données)
  return res.json({
    succes: true,
    code: 200,
    message: "Aucun avis public disponible : données d'exemple côté interface.",
    donnees: {
      simulation: true,
      perime: false,
      blips: [],
      derniereSynchro: null,
      statutSynchro: null,
      totalAvisAnalysesPeriode: null,
      sourcesOverview: null
    },
    timestamp: new Date().toISOString()
  });
});

// ============================================================================
// ACCUEIL PUBLIC : avis ouverts par métier et par source (lecture seule, sans IA)
// - Source : copie Supabase, limitée aux échéances à venir. Cache de 5 minutes.
// - Repli : les quelques avis du radar public, avec partiel: true et aucun total annoncé.
// - Champs publics seulement : ni statut, ni lien, ni donnée client.
// ============================================================================

let cacheAccueil: { donnees: DonneesAccueil; timestamp: number } | null = null;
let accueilEnCours: Promise<DonneesAccueil | null> | null = null;

async function chargerAccueil(): Promise<DonneesAccueil | null> {
  // Début du jour à Douala (UTC+1) ; l'heure exacte est contrôlée ensuite par estOuvert
  const jour = new Date(Date.now() + 3600000).toISOString().slice(0, 10);
  const depuis = new Date(Date.now() - JOURS_ATTRIBUTION * 86400000).toISOString().slice(0, 10);
  const [lignes, attribues] = await Promise.all([
    supabaseSelect('avis', `date_limite=gte.${encodeURIComponent(`${jour}T00:00:00+01:00`)}`),
    // Marchés attribués récents. En cas d'échec, l'accueil s'affiche sans eux.
    supabaseSelect('avis', `type_publication=eq.Attribution&date_publication=gte.${depuis}`)
  ]);
  if (lignes && lignes.length > 0) {
    const versSource = (a: any): AvisSource => ({
      id: String(a.id_avis || ''),
      titre: a.titre,
      autorite: a.autorite,
      region: a.region,
      source: a.source,
      montant: a.montant === null || a.montant === undefined ? null : Number(a.montant),
      dateLimite: a.date_limite,
      dateLimiteEstimee: a.date_limite_estimee,
      datePublication: a.date_publication,
      dateCollecte: a.date_collecte,
      statut: a.statut,
      typePublication: a.type_publication,
      procedure: a.procedure
    });
    const avis = lignes.map(versSource);
    const derniere = avis.map((a) => a.dateCollecte || '').sort().pop() || null;
    const donnees = preparerAccueil(avis, { derniereCollecte: derniere, attributions: (attribues || []).map(versSource) });
    if ((donnees.metiers[0].total || 0) > 0) return donnees;
  }

  // Repli : avis réels du radar public (12 au plus)
  if (!isRealApiConfigured()) return null;
  const radar = await fetchRadarTickerShared();
  const blips = radar?.succes && !radar.donnees?.simulation ? radar.donnees?.blips : lastRealRadarSnapshot?.data?.blips;
  if (!Array.isArray(blips) || blips.length === 0) return null;
  return preparerAccueil(
    blips.map((b: any): AvisSource => ({
      id: String(b.idAO || ''),
      titre: b.titreAO,
      autorite: b.maitreOuvrage,
      region: b.region,
      source: b.sourceNom,
      montant: b.montantEstime,
      dateLimite: b.dateLimite,
      datePublication: b.datePublication
    })),
    { partiel: true, derniereCollecte: radar?.donnees?.derniereSynchro || null }
  );
}

app.get('/api/public/accueil', async (_req: Request, res: Response) => {
  let donnees = cacheAccueil && Date.now() - cacheAccueil.timestamp < PUBLIC_RADAR_FRESH_TTL_MS ? cacheAccueil.donnees : null;
  if (!donnees) {
    accueilEnCours = accueilEnCours || chargerAccueil()
      .catch((err) => {
        console.warn('[Accueil public] Lecture impossible :', (err as Error).message);
        return null;
      })
      .finally(() => { accueilEnCours = null; });
    donnees = await accueilEnCours;
    // Un repli partiel n'est pas gardé en cache : la copie Supabase est retentée à la visite suivante
    if (donnees && !donnees.partiel) cacheAccueil = { donnees, timestamp: Date.now() };
  }
  return res.status(donnees ? 200 : 503).json({
    succes: Boolean(donnees),
    code: donnees ? 200 : 503,
    message: donnees ? 'Avis ouverts pour la page d\'accueil.' : 'Avis momentanément indisponibles.',
    donnees,
    timestamp: new Date().toISOString()
  });
});

// ============================================================================
// CONNEXION ADMINISTRATEUR PAR GOOGLE
// - Le navigateur envoie le jeton Google (credential) ; l'adresse n'est JAMAIS prise dans le corps.
// - Google vérifie la signature et l'expiration (tokeninfo) ; on contrôle l'audience, l'émetteur et l'adresse vérifiée.
// - Apps Script ouvre la session seulement si le secret dédié GOOGLE_ADMIN_SECRET est présenté
//   et si l'adresse correspond à un compte ADMIN actif.
// - Réponse d'échec neutre : aucune indication sur l'existence du compte.
// ============================================================================
const reponseRefusGoogle = (res: Response, code = 401, message = 'Accès refusé.') =>
  res.status(code).json({ succes: false, code, message, donnees: null, timestamp: new Date().toISOString() });

app.post('/api/auth/google', async (req: Request, res: Response) => {
  const clientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
  const secretGoogle = (process.env.GOOGLE_ADMIN_SECRET || '').trim();
  if (!clientId || secretGoogle.length < 32 || !isRealApiConfigured()) {
    return reponseRefusGoogle(res, 503, 'Connexion Google indisponible.');
  }

  const credential = req.body && typeof req.body.credential === 'string' ? req.body.credential.trim() : '';
  if (!credential || credential.length > 4096) return reponseRefusGoogle(res);

  let info: any = null;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    const r = await fetch(
      'https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(credential),
      { signal: ctrl.signal }
    );
    clearTimeout(timer);
    if (!r.ok) return reponseRefusGoogle(res);
    info = await r.json();
  } catch {
    return reponseRefusGoogle(res, 502, 'Connexion Google momentanément indisponible.');
  }

  const emetteurOk = info && (info.iss === 'https://accounts.google.com' || info.iss === 'accounts.google.com');
  const expOk = info && Number(info.exp) * 1000 > Date.now();
  const verifie = info && (info.email_verified === true || info.email_verified === 'true');
  const email = info && typeof info.email === 'string' ? info.email.trim().toLowerCase() : '';
  if (!info || info.aud !== clientId || !emetteurOk || !expOk || !verifie || !email) {
    return reponseRefusGoogle(res);
  }

  try {
    const rep = await forwardToAppsScript(
      {
        method: 'POST',
        query: {},
        headers: {},
        body: { route: '/auth/google-admin', email, secretGoogle }
      } as any,
      '/auth/google-admin'
    );
    if (rep && rep.succes === true && rep.donnees && rep.donnees.role === 'ADMIN') {
      return res.status(200).json(rep);
    }
    return reponseRefusGoogle(res, rep && rep.code === 503 ? 503 : 401, rep && rep.code === 503 ? 'Connexion Google indisponible.' : 'Accès refusé.');
  } catch {
    return reponseRefusGoogle(res, 502, 'Connexion Google momentanément indisponible.');
  }
});

// ============================================================================
// CHANTIER 2 — LECTURE RAPIDE DEPUIS SUPABASE (repli automatique sur Apps Script)
// Le classeur Google Sheets reste la référence ; ces deux routes ne font QUE
// lire une copie en lecture seule, alimentée par apps-script/SaaS_30_SyncSupabase.gs.
// Aucune écriture ici. Si Supabase n'est pas configuré, injoignable ou en erreur,
// on repart automatiquement sur le comportement actuel (proxy vers Apps Script).
// ============================================================================

const SUPABASE_URL = (process.env.SUPABASE_URL || '').trim();
const SUPABASE_PUBLISHABLE_KEY = (process.env.SUPABASE_PUBLISHABLE_KEY || '').trim();
const SUPABASE_READ_TIMEOUT_MS = 4000;
const SUPABASE_PAGE_SIZE = 1000; // PostgREST plafonne à 1000 lignes par requête par défaut.

const isSupabaseConfigured = () => Boolean(SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY);

// Récupère TOUTES les lignes d'une table (optionnellement filtrées côté serveur, ex.
// "id_client=eq.CLI_001"), par pages de SUPABASE_PAGE_SIZE (en-tête Range), pour ne jamais
// tronquer silencieusement au-delà de la limite par défaut de PostgREST.
async function supabaseSelect(table: string, filtre?: string): Promise<any[] | null> {
  if (!isSupabaseConfigured()) return null;
  const toutes: any[] = [];
  let depart = 0;
  const qs = filtre ? `select=*&${filtre}` : 'select=*';
  try {
    for (;;) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), SUPABASE_READ_TIMEOUT_MS);
      const fin = depart + SUPABASE_PAGE_SIZE - 1;
      const response = await fetch(`${SUPABASE_URL}/rest/v1/${table}?${qs}`, {
        headers: {
          apikey: SUPABASE_PUBLISHABLE_KEY,
          Authorization: `Bearer ${SUPABASE_PUBLISHABLE_KEY}`,
          Range: `${depart}-${fin}`
        },
        signal: controller.signal
      });
      clearTimeout(timer);
      if (!response.ok && response.status !== 206) return null;
      const page = await response.json();
      if (!Array.isArray(page)) return null;
      toutes.push(...page);
      if (page.length < SUPABASE_PAGE_SIZE) break;
      depart += SUPABASE_PAGE_SIZE;
    }
    return toutes;
  } catch (err) {
    console.warn('[Chantier 2] Lecture Supabase indisponible, repli sur Apps Script :', (err as Error).message);
    return null;
  }
}

// Même logique de normalisation que saasAvisNormaliser_ (Apps Script) : minuscules, sans accents.
function supaNormaliser(valeur: any): string {
  if (valeur === null || valeur === undefined) return '';
  return String(valeur)
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/\s+/g, ' ').trim();
}

function supaFacette(lignes: any[], champ: string) {
  const effectifs: Record<string, number> = {};
  lignes.forEach((a) => {
    const v = a[champ];
    if (v === null || v === undefined || v === '') return;
    effectifs[v] = (effectifs[v] || 0) + 1;
  });
  return Object.keys(effectifs)
    .map((v) => ({ valeur: v, nombre: effectifs[v] }))
    .sort((x, y) => y.nombre - x.nombre || String(x.valeur).localeCompare(String(y.valeur)));
}

// Convertit une ligne Supabase (colonnes snake_case) vers la forme attendue par l'interface
// (identique à ce que renvoie saasAvisSansInterne_ côté Apps Script).
function supaAvisVersForme(a: any) {
  return {
    idAvis: a.id_avis,
    numeroAvis: a.numero_avis,
    titre: a.titre,
    autorite: a.autorite,
    region: a.region,
    source: a.source,
    sourceType: a.source_type,
    procedure: a.procedure,
    montant: a.montant,
    montantTexte: a.montant_texte,
    dateLimite: a.date_limite,
    dateLimiteEstimee: a.date_limite_estimee,
    dateLimiteTexte: a.date_limite_texte,
    datePublication: a.date_publication,
    dateCollecte: a.date_collecte,
    statut: a.statut,
    lien: a.lien,
    lienDao: a.lien_dao,
    typePublication: a.type_publication,
    attributaire: a.attributaire,
    montantAttribue: a.montant_attribue,
    dateAttribution: a.date_attribution,
    _ligne: a.ligne,
    _recherche: a.recherche || '',
    _tsCollecte: a.date_collecte ? new Date(a.date_collecte).getTime() : null,
    _tsLimite: a.date_limite ? new Date(a.date_limite).getTime() : null,
    // Le jour de collecte (fuseau Douala) est déjà dans les 10 premiers caractères
    // de l'ISO stocké (yyyy-MM-ddTHH:mm:ss+01:00) : pas besoin de recalcul de fuseau.
    _jourCollecte: a.date_collecte ? String(a.date_collecte).slice(0, 10) : null
  };
}

// Reproduit fidèlement saasAdminAvisList (SaaS_23_AvisCollectes.gs) : mêmes filtres,
// même tri, mêmes facettes, même pagination — mais sur la copie Supabase.
async function tryAdminAvisFromSupabase(query: any) {
  const lignesBrutes = await supabaseSelect('avis');
  if (!lignesBrutes) return null;
  const tous = lignesBrutes.map(supaAvisVersForme);

  const p = query || {};
  const limit = Math.min(100, Math.max(1, parseInt(p.limit, 10) || 25));
  const offset = Math.max(0, parseInt(p.offset, 10) || 0);

  function filtreTexte(v: any) {
    const n = supaNormaliser(v);
    return (n === '' || n === 'tous') ? '' : n;
  }
  const fSource = filtreTexte(p.source);
  const fStatut = filtreTexte(p.statut);
  const fType = filtreTexte(p.typePublication);
  const q = supaNormaliser(p.q);
  const dateFrom = /^\d{4}-\d{2}-\d{2}$/.test(String(p.dateFrom || '')) ? String(p.dateFrom) : '';
  const dateTo = /^\d{4}-\d{2}-\d{2}$/.test(String(p.dateTo || '')) ? String(p.dateTo) : '';
  const sortBy = ['dateCollecte', 'dateLimite', 'montant'].indexOf(String(p.sortBy)) >= 0 ? String(p.sortBy) : 'dateCollecte';
  const sortOrder = String(p.sortOrder).toLowerCase() === 'asc' ? 'asc' : 'desc';

  const filtres = tous.filter((a: any) => {
    if (fSource && supaNormaliser(a.source) !== fSource) return false;
    if (fStatut && supaNormaliser(a.statut) !== fStatut) return false;
    if (fType && supaNormaliser(a.typePublication) !== fType) return false;
    if (q && a._recherche.indexOf(q) === -1) return false;
    if (dateFrom || dateTo) {
      if (!a._jourCollecte) return false;
      if (dateFrom && a._jourCollecte < dateFrom) return false;
      if (dateTo && a._jourCollecte > dateTo) return false;
    }
    return true;
  });

  function valeurTri(a: any) {
    if (sortBy === 'montant') return a.montant;
    if (sortBy === 'dateLimite') return a._tsLimite;
    return a._tsCollecte;
  }
  const sens = sortOrder === 'asc' ? 1 : -1;
  filtres.sort((a: any, b: any) => {
    const va = valeurTri(a), vb = valeurTri(b);
    const aNul = (va === null || va === undefined), bNul = (vb === null || vb === undefined);
    if (aNul && bNul) return (b._ligne || 0) - (a._ligne || 0);
    if (aNul) return 1;
    if (bNul) return -1;
    if (va !== vb) return (va - vb) * sens;
    return (b._ligne || 0) - (a._ligne || 0);
  });

  const page = filtres.slice(offset, offset + limit).map((a: any) => {
    const { _recherche, _tsCollecte, _tsLimite, _jourCollecte, _ligne, ...reste } = a;
    return reste;
  });

  return {
    succes: true,
    code: 200,
    message: 'Avis collectés récupérés.',
    donnees: {
      total: filtres.length,
      limit,
      offset,
      count: page.length,
      avis: page,
      facettes: {
        sources: supaFacette(tous, 'source'),
        statuts: supaFacette(tous, 'statut'),
        typesPublication: supaFacette(tous, 'typePublication')
      }
    },
    timestamp: new Date().toISOString()
  };
}

// Convertit une ligne Supabase "alertes_client" vers la forme AdminClientAlertItem attendue.
function supaAlerteVersForme(al: any) {
  return {
    idMatch: al.id_match,
    _ligne: al.ligne,
    idAO: al.id_avis,
    numeroAvis: al.numero_avis,
    idClient: al.id_client,
    nomClient: al.nom_client,
    emailDestinataire: al.email_destinataire,
    dateMatch: al.date_match,
    statut: al.statut_pipeline,
    dateEnvoi: al.date_envoi,
    score: al.score,
    justification: al.justification,
    scoreMots: al.score_mots,
    scoreIA: al.score_ia,
    titre: al.titre,
    maitreOuvrage: al.maitre_ouvrage,
    region: al.region,
    montant: al.montant,
    dateLimite: al.date_limite,
    lienDetail: al.lien_detail,
    lienDAO: al.lien_dao
  };
}

// Reproduit fidèlement saasAdminClientAlerts (SaaS_20_Admin.gs) sur la copie Supabase.
async function tryAdminClientAlertsFromSupabase(query: any) {
  const idClient = String(query?.idClient || '').trim();
  if (!idClient) return null;
  const lignesBrutes = await supabaseSelect('alertes_client');
  if (!lignesBrutes) return null;

  const p = query || {};
  const statutFiltre = String(p.statut || '').toUpperCase();
  const scoreMin = p.scoreMin !== undefined ? parseFloat(p.scoreMin) : null;
  const search = String(p.search || '').toLowerCase();
  const limit = Math.min(500, Math.max(1, Number(p.limit) || 25));
  const offset = Math.max(0, Number(p.offset) || 0);

  const alertes = lignesBrutes
    .filter((al: any) => al.id_client === idClient)
    .map(supaAlerteVersForme)
    .filter((al: any) => {
      if (statutFiltre && statutFiltre !== 'TOUS' && String(al.statut).toUpperCase() !== statutFiltre) return false;
      if (scoreMin !== null && (Number(al.score) || 0) < scoreMin) return false;
      if (search) {
        const hay = `${al.numeroAvis} ${al.titre} ${al.maitreOuvrage} ${al.justification}`.toLowerCase();
        if (hay.indexOf(search) === -1) return false;
      }
      return true;
    });

  // Même tri que saasAdminClientAlerts (dateMatch desc) ; departage par position dans
  // ALERTES_A_ENVOYER (ascendant) pour reproduire l'ordre d'un tri stable sur le classeur.
  alertes.sort((a: any, b: any) => {
    const diff = new Date(b.dateMatch).getTime() - new Date(a.dateMatch).getTime();
    if (diff !== 0) return diff;
    return (a._ligne || 0) - (b._ligne || 0);
  });

  const total = alertes.length;
  const page = alertes.slice(offset, offset + limit).map((a: any) => { const { _ligne, ...reste } = a; return reste; });

  return {
    succes: true,
    code: 200,
    message: 'Alertes récupérées.',
    donnees: { total, limit, offset, count: page.length, alertes: page },
    timestamp: new Date().toISOString()
  };
}

// Convertit une ligne Supabase "alertes_client" vers la forme TenderAlert attendue côté client
// (mêmes noms de champs que saasChargerAlertesClient, apps-script/SaaS_11_Alerts.gs).
function supaAlerteClientVersForme(al: any) {
  return {
    idMatch: al.id_match,
    idAO: al.id_avis,
    numeroAvis: al.numero_avis || '',
    dateMatch: al.date_match || '',
    statutPipeline: String(al.statut_pipeline || '').toUpperCase(),
    dateEnvoi: al.date_envoi || '',
    score: Number(al.score) || 0,
    justification: al.justification || '',
    scoreMots: Number(al.score_mots) || 0,
    scoreIA: Number(al.score_ia) || 0,
    titre: al.titre || '',
    maitreOuvrage: al.maitre_ouvrage || '',
    region: al.region || '',
    procedure: al.procedure || '',
    montant: al.montant || '',
    dateLimite: al.date_limite || '',
    datePublication: al.date_publication || '',
    lienDetail: al.lien_detail || '',
    lienDAO: al.lien_dao || '',
    source: al.source || '',
    typePublication: al.type_publication || 'Appel_Offres',
    lu: Boolean(al.lu),
    etat: al.etat || 'NOUVEAU',
    noteClient: al.note_client || '',
    dateLu: al.date_lu || '',
    dateAction: al.date_action || '',
    decision: al.decision || 'EN_ATTENTE',
    decisionJustification: al.decision_justification || '',
    decisionLienComplementaire: al.decision_lien_complementaire || '',
    decisionPar: al.decision_par || '',
    dateDecision: al.date_decision || '',
    nbNotes: Number(al.nb_notes) || 0,
    estExpire: Boolean(al.est_expire)
  };
}

// Reprend saasAlertsList (SaaS_11_Alerts.gs) sur la copie Supabase, pour un client, avec deux
// corrections absentes du repli Apps Script : tri par date limite et régions comparées en entier.
async function tryClientAlertsFromSupabase(idClient: string, query: any) {
  const lignesBrutes = await supabaseSelect('alertes_client', `id_client=eq.${encodeURIComponent(idClient)}`);
  if (!lignesBrutes) return null;

  const p = query || {};
  const statutFiltre = String(p.statut || '').toUpperCase();
  const etatFiltre = String(p.etat || '').toUpperCase();
  const luFiltre = String(p.lu || '').toUpperCase();
  const regionFiltre = String(p.region || '').toUpperCase();
  const procedureFiltre = String(p.procedure || '').toUpperCase();
  const scoreMin = p.scoreMin ? Number(p.scoreMin) : null;
  const recherche = String(p.search || '').toLowerCase();
  const dateFrom = p.dateFrom ? new Date(p.dateFrom) : null;
  const dateTo = p.dateTo ? new Date(p.dateTo) : null;
  const expireFiltre = String(p.expire || '').toUpperCase();
  const sortBy = String(p.sortBy || 'date').toLowerCase();
  const sortOrder = String(p.sortOrder || 'desc').toLowerCase();
  const limit = Math.min(200, Math.max(1, Number(p.limit) || 25));
  const offset = Math.max(0, Number(p.offset) || 0);

  const type = lireType(p.type);
  // Avec le filtre type, l'expiration ne vaut que pour les marchés ouverts : une attribution n'a pas d'échéance.
  const expirationOk = (a: any) =>
    (type && estAttribution(a)) || !expireFiltre || (expireFiltre === 'OUI' ? a.estExpire : expireFiltre !== 'NON' || !a.estExpire);

  const toutes = lignesBrutes.map(supaAlerteClientVersForme);
  const retenues = toutes.filter((a: any) => {
    if (statutFiltre && a.statutPipeline !== statutFiltre) return false;
    if (etatFiltre && a.etat !== etatFiltre) return false;
    if (luFiltre === 'OUI' && !a.lu) return false;
    if (luFiltre === 'NON' && a.lu) return false;
    if (!correspondRegion(a.region, regionFiltre)) return false;
    if (procedureFiltre && a.procedure.toUpperCase().indexOf(procedureFiltre) === -1) return false;
    if (scoreMin !== null && a.score < scoreMin) return false;
    if (recherche) {
      const hay = `${a.titre} ${a.maitreOuvrage} ${a.justification} ${a.numeroAvis}`.toLowerCase();
      if (hay.indexOf(recherche) === -1) return false;
    }
    if (dateFrom) {
      const d = new Date(a.dateMatch);
      if (isNaN(d.getTime()) || d < dateFrom) return false;
    }
    if (dateTo) {
      const d = new Date(a.dateMatch);
      if (isNaN(d.getTime()) || d > dateTo) return false;
    }
    return expirationOk(a);
  });

  const { types, origines, alertes: filtrees } = separerAlertes(retenues, type, lireOrigine(p.origine));

  // Compteurs des onglets d'état, limités à la vue en cours (type et expiration)
  const vue = separerAlertes(toutes.filter(expirationOk), type, null).alertes;
  const nbEtat = (etat: string) => vue.filter((a: any) => a.etat === etat).length;
  const etats = { total: vue.length, nouveaux: nbEtat('NOUVEAU'), sauvegardes: nbEtat('SAUVEGARDE'), traites: nbEtat('TRAITE'), ignores: nbEtat('IGNORE') };

  filtrees.sort((a: any, b: any) => comparerAlertes(a, b, sortBy, sortOrder));

  const total = filtrees.length;
  const page = filtrees.slice(offset, offset + limit);

  return {
    succes: true,
    code: 200,
    message: 'Liste récupérée.',
    donnees: { total, limit, offset, count: page.length, alertes: page, origines, types, etats },
    timestamp: new Date().toISOString()
  };
}

// Reproduit fidèlement saasAlertsCount (SaaS_11_Alerts.gs) sur la copie Supabase, pour un client.
async function tryClientAlertsCountFromSupabase(idClient: string) {
  const lignesBrutes = await supabaseSelect('alertes_client', `id_client=eq.${encodeURIComponent(idClient)}`);
  if (!lignesBrutes) return null;

  const toutes = lignesBrutes.map(supaAlerteClientVersForme);
  let nonLues = 0, nouveaux = 0, traites = 0, ignores = 0, sauvegardes = 0, expires = 0;
  toutes.forEach((a: any) => {
    if (!a.lu) nonLues++;
    if (a.etat === 'NOUVEAU') nouveaux++;
    else if (a.etat === 'TRAITE') traites++;
    else if (a.etat === 'IGNORE') ignores++;
    else if (a.etat === 'SAUVEGARDE') sauvegardes++;
    if (a.estExpire) expires++;
  });

  return {
    succes: true,
    code: 200,
    message: 'Compteurs récupérés.',
    donnees: { total: toutes.length, nonLues, nouveaux, traites, ignores, sauvegardes, expires },
    timestamp: new Date().toISOString()
  };
}

// CHANTIER 2 — LOT 2 : statistiques CÔTÉ CLIENT (lecture seule, repli Apps Script).
// Recalcule les mêmes agrégats que saasStatsDashboard/saasStatsByRegion/saasStatsByProcedure/
// saasStatsTimeline/saasStatsTopMO (SaaS_11_Alerts.gs) à partir de la copie Supabase
// "alertes_client", mais dans la forme que ClientDashboard.tsx attend réellement (tableaux nus,
// noms de champs de ClientDashboardStats/RegionStat/ProcedureStat/TimelineStat/TopMO) — forme
// que l'écran attendait déjà sans jamais la recevoir d'Apps Script (décalage préexistant, non lié
// à Supabase : saasStatsByRegion et consorts renvoient { periode, repartition }, pas un tableau nu).
function statsFiltrerParJours(alertes: any[], jours: number) {
  if (!jours || jours <= 0) return alertes;
  const limite = new Date();
  limite.setDate(limite.getDate() - jours);
  return alertes.filter((a: any) => {
    const d = new Date(a.dateMatch);
    return !isNaN(d.getTime()) && d >= limite;
  });
}

function statsMontantNumerique(montant: any): number {
  return Number(String(montant || '').replace(/[^\d]/g, '')) || 0;
}

async function tryClientStatsDashboardFromSupabase(idClient: string, jours: number) {
  const lignesBrutes = await supabaseSelect('alertes_client', `id_client=eq.${encodeURIComponent(idClient)}`);
  if (!lignesBrutes) return null;

  const recentes = statsFiltrerParJours(lignesBrutes.map(supaAlerteClientVersForme), jours);

  let scoreSomme = 0, scoreN = 0, nonLues = 0, traitees = 0, sauvegardees = 0;
  recentes.forEach((a: any) => {
    if (a.score > 0) { scoreSomme += a.score; scoreN++; }
    if (!a.lu) nonLues++;
    if (a.etat === 'TRAITE') traitees++;
    else if (a.etat === 'SAUVEGARDE') sauvegardees++;
  });
  const scoreMoyen = scoreN > 0 ? Number((scoreSomme / scoreN).toFixed(2)) : 0;

  let prochaineEcheance = '';
  let prochaineDate: Date | null = null;
  recentes.forEach((a: any) => {
    if (estAttribution(a)) return; // quelques attributions portent une date limite estimée, sans valeur
    const d = parserDateLimite(a.dateLimite);
    if (!d || d < new Date()) return;
    if (!prochaineDate || d < prochaineDate) { prochaineDate = d; prochaineEcheance = a.dateLimite; }
  });

  return {
    succes: true, code: 200, message: 'Dashboard récupéré.',
    donnees: {
      totalAlertes: recentes.length, nonLues, traitees, sauvegardees, scoreMoyen,
      prochaineEcheance, montantTotalCible: 0
    },
    timestamp: new Date().toISOString()
  };
}

async function tryClientStatsByRegionFromSupabase(idClient: string, jours: number) {
  const lignesBrutes = await supabaseSelect('alertes_client', `id_client=eq.${encodeURIComponent(idClient)}`);
  if (!lignesBrutes) return null;

  const recentes = statsFiltrerParJours(lignesBrutes.map(supaAlerteClientVersForme), jours);
  const parRegion = new Map<string, { count: number; montantTotal: number }>();
  recentes.forEach((a: any) => {
    const r = (a.region || 'Non précisée').toUpperCase();
    if (!parRegion.has(r)) parRegion.set(r, { count: 0, montantTotal: 0 });
    const v = parRegion.get(r)!;
    v.count++;
    v.montantTotal += statsMontantNumerique(a.montant);
  });

  const repartition = Array.from(parRegion.entries())
    .map(([region, v]) => ({ region, count: v.count, montantTotal: v.montantTotal }))
    .sort((a, b) => b.count - a.count);

  return { succes: true, code: 200, message: 'OK', donnees: repartition, timestamp: new Date().toISOString() };
}

async function tryClientStatsByProcedureFromSupabase(idClient: string, jours: number) {
  const lignesBrutes = await supabaseSelect('alertes_client', `id_client=eq.${encodeURIComponent(idClient)}`);
  if (!lignesBrutes) return null;

  const recentes = statsFiltrerParJours(lignesBrutes.map(supaAlerteClientVersForme), jours);
  const parProc = new Map<string, number>();
  recentes.forEach((a: any) => {
    const p = (a.procedure || 'AUTRE').toUpperCase();
    parProc.set(p, (parProc.get(p) || 0) + 1);
  });
  const total = recentes.length || 1;
  const repartition = Array.from(parProc.entries())
    .map(([procedure, count]) => ({ procedure, label: procedure, count, percentage: Math.round((count / total) * 100) }))
    .sort((a, b) => b.count - a.count);

  return { succes: true, code: 200, message: 'OK', donnees: repartition, timestamp: new Date().toISOString() };
}

async function tryClientStatsTimelineFromSupabase(idClient: string, jours: number) {
  const lignesBrutes = await supabaseSelect('alertes_client', `id_client=eq.${encodeURIComponent(idClient)}`);
  if (!lignesBrutes) return null;

  const toutes = lignesBrutes.map(supaAlerteClientVersForme);
  const map = new Map<string, { total: number; scoreSomme: number; scoreN: number }>();
  toutes.forEach((a: any) => {
    const d = new Date(a.dateMatch);
    if (isNaN(d.getTime())) return;
    const key = d.toISOString().slice(0, 10);
    if (!map.has(key)) map.set(key, { total: 0, scoreSomme: 0, scoreN: 0 });
    const v = map.get(key)!;
    v.total++;
    if (a.score > 0) { v.scoreSomme += a.score; v.scoreN++; }
  });

  const serie = [];
  const auj = new Date();
  for (let i = jours - 1; i >= 0; i--) {
    const d = new Date(auj);
    d.setDate(d.getDate() - i);
    const key = d.toISOString().slice(0, 10);
    const v = map.get(key) || { total: 0, scoreSomme: 0, scoreN: 0 };
    serie.push({ date: key, alertes: v.total, scoreMoyen: v.scoreN > 0 ? Number((v.scoreSomme / v.scoreN).toFixed(2)) : 0 });
  }

  return { succes: true, code: 200, message: 'OK', donnees: serie, timestamp: new Date().toISOString() };
}

async function tryClientStatsTopMOFromSupabase(idClient: string, jours: number, limit: number) {
  const lignesBrutes = await supabaseSelect('alertes_client', `id_client=eq.${encodeURIComponent(idClient)}`);
  if (!lignesBrutes) return null;

  const recentes = statsFiltrerParJours(lignesBrutes.map(supaAlerteClientVersForme), jours);
  const compteur = new Map<string, { avisCount: number; montantCumule: number }>();
  recentes.forEach((a: any) => {
    const mo = (a.maitreOuvrage || '').trim();
    if (!mo) return;
    if (!compteur.has(mo)) compteur.set(mo, { avisCount: 0, montantCumule: 0 });
    const v = compteur.get(mo)!;
    v.avisCount++;
    v.montantCumule += statsMontantNumerique(a.montant);
  });

  const top = Array.from(compteur.entries())
    .map(([nom, v]) => ({ nom, avisCount: v.avisCount, montantCumule: v.montantCumule }))
    .sort((a, b) => b.avisCount - a.avisCount)
    .slice(0, limit);

  return { succes: true, code: 200, message: 'OK', donnees: top, timestamp: new Date().toISOString() };
}

app.get('/api/client/stats/dashboard', async (req: Request, res: Response) => {
  const idClient = await resoudreClient(req);
  if (!idClient) {
    return res.status(401).json({ succes: false, code: 401, message: 'Authentification requise.', donnees: null, timestamp: new Date().toISOString() });
  }
  try {
    const rapide = await tryClientStatsDashboardFromSupabase(idClient, Number(req.query.jours) || 30);
    if (rapide) return res.json(rapide);
  } catch (err) {
    console.warn('[Chantier 2] Echec de la lecture rapide (stats dashboard), repli sur Apps Script :', err);
  }
  const apiResponse = await forwardToAppsScript(req, '/client/stats/dashboard');
  return res.status(apiResponse.code || 200).json(apiResponse);
});

app.get('/api/client/stats/by-region', async (req: Request, res: Response) => {
  const idClient = await resoudreClient(req);
  if (!idClient) {
    return res.status(401).json({ succes: false, code: 401, message: 'Authentification requise.', donnees: null, timestamp: new Date().toISOString() });
  }
  try {
    const rapide = await tryClientStatsByRegionFromSupabase(idClient, Number(req.query.jours) || 90);
    if (rapide) return res.json(rapide);
  } catch (err) {
    console.warn('[Chantier 2] Echec de la lecture rapide (stats région), repli sur Apps Script :', err);
  }
  const apiResponse = await forwardToAppsScript(req, '/client/stats/by-region');
  return res.status(apiResponse.code || 200).json(apiResponse);
});

app.get('/api/client/stats/by-procedure', async (req: Request, res: Response) => {
  const idClient = await resoudreClient(req);
  if (!idClient) {
    return res.status(401).json({ succes: false, code: 401, message: 'Authentification requise.', donnees: null, timestamp: new Date().toISOString() });
  }
  try {
    const rapide = await tryClientStatsByProcedureFromSupabase(idClient, Number(req.query.jours) || 90);
    if (rapide) return res.json(rapide);
  } catch (err) {
    console.warn('[Chantier 2] Echec de la lecture rapide (stats procédure), repli sur Apps Script :', err);
  }
  const apiResponse = await forwardToAppsScript(req, '/client/stats/by-procedure');
  return res.status(apiResponse.code || 200).json(apiResponse);
});

app.get('/api/client/stats/timeline', async (req: Request, res: Response) => {
  const idClient = await resoudreClient(req);
  if (!idClient) {
    return res.status(401).json({ succes: false, code: 401, message: 'Authentification requise.', donnees: null, timestamp: new Date().toISOString() });
  }
  try {
    const rapide = await tryClientStatsTimelineFromSupabase(idClient, Number(req.query.jours) || 30);
    if (rapide) return res.json(rapide);
  } catch (err) {
    console.warn('[Chantier 2] Echec de la lecture rapide (stats chronologie), repli sur Apps Script :', err);
  }
  const apiResponse = await forwardToAppsScript(req, '/client/stats/timeline');
  return res.status(apiResponse.code || 200).json(apiResponse);
});

app.get('/api/client/stats/top-mo', async (req: Request, res: Response) => {
  const idClient = await resoudreClient(req);
  if (!idClient) {
    return res.status(401).json({ succes: false, code: 401, message: 'Authentification requise.', donnees: null, timestamp: new Date().toISOString() });
  }
  try {
    const rapide = await tryClientStatsTopMOFromSupabase(idClient, Number(req.query.jours) || 90, Number(req.query.limit) || 10);
    if (rapide) return res.json(rapide);
  } catch (err) {
    console.warn('[Chantier 2] Echec de la lecture rapide (stats top MO), repli sur Apps Script :', err);
  }
  const apiResponse = await forwardToAppsScript(req, '/client/stats/top-mo');
  return res.status(apiResponse.code || 200).json(apiResponse);
});

app.get('/api/admin/avis', async (req: Request, res: Response) => {
  if (!(await estAdministrateur(req))) {
    return res.status(401).json({ succes: false, code: 401, message: 'Authentification administrateur requise.', donnees: null, timestamp: new Date().toISOString() });
  }
  try {
    const rapide = await tryAdminAvisFromSupabase(req.query);
    if (rapide) return res.json(rapide);
  } catch (err) {
    console.warn('[Chantier 2] Echec de la lecture rapide (avis), repli sur Apps Script :', err);
  }
  const apiResponse = await forwardToAppsScript(req, '/admin/avis');
  return res.status(apiResponse.code || 200).json(apiResponse);
});

app.get('/api/admin/clients/alerts', async (req: Request, res: Response) => {
  if (!(await estAdministrateur(req))) {
    return res.status(401).json({ succes: false, code: 401, message: 'Authentification administrateur requise.', donnees: null, timestamp: new Date().toISOString() });
  }
  try {
    const rapide = await tryAdminClientAlertsFromSupabase(req.query);
    if (rapide) return res.json(rapide);
  } catch (err) {
    console.warn('[Chantier 2] Echec de la lecture rapide (alertes), repli sur Apps Script :', err);
  }
  const apiResponse = await forwardToAppsScript(req, '/admin/clients/alerts');
  return res.status(apiResponse.code || 200).json(apiResponse);
});

// CHANTIER 2 — LOT 1 : liste et compteur d'alertes CÔTÉ CLIENT (lecture seule, repli Apps Script).
// Tout ce qui écrit (marquer lu, décision, notes, recherches sauvegardées, détail d'une alerte
// qui marque automatiquement "lu") reste exclusivement sur Apps Script : voir /api/* plus bas.
app.get('/api/client/alerts', async (req: Request, res: Response) => {
  const idClient = await resoudreClient(req);
  if (!idClient) {
    return res.status(401).json({ succes: false, code: 401, message: 'Authentification requise.', donnees: null, timestamp: new Date().toISOString() });
  }
  try {
    const rapide = await tryClientAlertsFromSupabase(idClient, req.query);
    if (rapide) return res.json(rapide);
  } catch (err) {
    console.warn('[Chantier 2] Echec de la lecture rapide (alertes client), repli sur Apps Script :', err);
  }
  // Repli : Apps Script ne connaît pas les filtres « origine » et « type ». On lui demande alors
  // ses résultats en une fois (500 au plus, sa limite), puis on filtre, trie et pagine ici.
  const origine = lireOrigine(req.query.origine);
  const type = lireType(req.query.type);
  if (origine || type) {
    const { origine: _o, type: _t, ...autresFiltres } = req.query;
    if (type === 'ATTRIBUTION') delete autresFiltres.expire;
    const complete = await forwardToAppsScript(
      { method: 'GET', headers: req.headers, ip: req.ip, socket: req.socket, query: { ...autresFiltres, limit: '500', offset: '0' } } as any,
      '/client/alerts'
    );
    if (complete.succes && Array.isArray(complete.donnees?.alertes)) {
      const { origines, alertes } = separerAlertes(complete.donnees.alertes as any[], type, origine);
      alertes.sort((a, b) =>
        comparerAlertes(a, b, String(req.query.sortBy || 'date').toLowerCase(), String(req.query.sortOrder || 'desc').toLowerCase())
      );
      const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 25));
      const offset = Math.max(0, Number(req.query.offset) || 0);
      const page = alertes.slice(offset, offset + limit);
      complete.donnees = { total: alertes.length, limit, offset, count: page.length, alertes: page, origines };
    }
    return res.status(complete.code || 200).json(complete);
  }
  const apiResponse = await forwardToAppsScript(req, '/client/alerts');
  return res.status(apiResponse.code || 200).json(apiResponse);
});

app.get('/api/client/alerts/count', async (req: Request, res: Response) => {
  const idClient = await resoudreClient(req);
  if (!idClient) {
    return res.status(401).json({ succes: false, code: 401, message: 'Authentification requise.', donnees: null, timestamp: new Date().toISOString() });
  }
  try {
    const rapide = await tryClientAlertsCountFromSupabase(idClient);
    if (rapide) return res.json(rapide);
  } catch (err) {
    console.warn('[Chantier 2] Echec de la lecture rapide (compteurs client), repli sur Apps Script :', err);
  }
  const apiResponse = await forwardToAppsScript(req, '/client/alerts/count');
  return res.status(apiResponse.code || 200).json(apiResponse);
});

// Portail ARMP dont la page Lien_DAO renvoie une erreur serveur connue : son HTML contient
// quand même un <iframe> pointant vers le vrai PDF. Même logique que
// saasParseurRpaoTelechargerBlobPdf_ (apps-script/SaaS_34_ParseurRPAO.gs), côté Node, pour que
// le bouton "Télécharger le DAO" du client fonctionne au lieu de tomber sur cette erreur.
const DAO_PROXY_HOTE_AUTORISE = 'pridesoft.armp.cm';

async function telechargerDaoArmp_(url: string): Promise<{ ok: true; buffer: Buffer; typeContenu: string } | { ok: false; erreur: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const reponse = await fetch(url, { redirect: 'follow', signal: controller.signal });
    if (!reponse.ok) {
      return { ok: false, erreur: `HTTP ${reponse.status} sur le lien DAO.` };
    }
    const typeContenu = (reponse.headers.get('content-type') || '').toLowerCase();
    const corps = Buffer.from(await reponse.arrayBuffer());
    if (typeContenu.includes('pdf')) {
      return { ok: true, buffer: corps, typeContenu: 'application/pdf' };
    }

    const html = corps.toString('utf-8');
    const correspondance = html.match(/<iframe[^>]+src=["']([^"']+\.pdf)["']/i);
    if (!correspondance) {
      return { ok: false, erreur: `Le contenu récupéré n'est pas un PDF (type reçu : ${typeContenu || 'inconnu'}).` };
    }

    const urlSecours = encodeURI(correspondance[1].replace(/&amp;/g, '&'));
    const reponseSecours = await fetch(urlSecours, { redirect: 'follow', signal: controller.signal });
    if (!reponseSecours.ok) {
      return { ok: false, erreur: `HTTP ${reponseSecours.status} sur le PDF de secours.` };
    }
    const typeSecours = (reponseSecours.headers.get('content-type') || '').toLowerCase();
    const corpsSecours = Buffer.from(await reponseSecours.arrayBuffer());
    if (!typeSecours.includes('pdf')) {
      return { ok: false, erreur: `Le PDF de secours n'est pas non plus un PDF (type reçu : ${typeSecours || 'inconnu'}).` };
    }
    return { ok: true, buffer: corpsSecours, typeContenu: 'application/pdf' };
  } finally {
    clearTimeout(timer);
  }
}

// Relais du DAO ARMP pour le client : n'accepte que des adresses pridesoft.armp.cm (aucune autre
// adresse ne peut transiter par ce relais) afin d'éviter tout détournement en proxy ouvert.
app.get('/api/client/dao-proxy', async (req: Request, res: Response) => {
  // Ce lien est ouvert par un simple clic (nouvel onglet) : aucun en-tête Authorization n'est
  // envoyé, donc le jeton est accepté en paramètre d'adresse, comme pour le proxy générique.
  if (!req.headers.authorization && req.query.token) {
    req.headers.authorization = `Bearer ${req.query.token}`;
  }
  const [idClient, estAdmin] = await Promise.all([resoudreClient(req), estAdministrateur(req)]);
  if (!idClient && !estAdmin) {
    return res.status(401).json({ succes: false, code: 401, message: 'Authentification requise.', donnees: null, timestamp: new Date().toISOString() });
  }

  let urlValidee: URL;
  try {
    urlValidee = new URL(String(req.query.url || ''));
  } catch {
    return res.status(400).json({ succes: false, code: 400, message: 'Adresse invalide.', donnees: null, timestamp: new Date().toISOString() });
  }
  if ((urlValidee.protocol !== 'http:' && urlValidee.protocol !== 'https:') || urlValidee.hostname.toLowerCase() !== DAO_PROXY_HOTE_AUTORISE) {
    return res.status(400).json({ succes: false, code: 400, message: 'Seules les adresses du portail ARMP (pridesoft.armp.cm) sont acceptées.', donnees: null, timestamp: new Date().toISOString() });
  }

  try {
    const resultat = await telechargerDaoArmp_(urlValidee.toString());
    if (!resultat.ok) {
      return res.status(502).json({ succes: false, code: 502, message: resultat.erreur, donnees: null, timestamp: new Date().toISOString() });
    }
    res.setHeader('Content-Type', resultat.typeContenu);
    res.setHeader('Content-Disposition', 'inline; filename="dao-armp.pdf"');
    return res.send(resultat.buffer);
  } catch (err: any) {
    const isTimeout = err.name === 'AbortError';
    return res.status(isTimeout ? 504 : 502).json({
      succes: false,
      code: isTimeout ? 504 : 502,
      message: isTimeout ? 'Délai d’attente dépassé lors de la récupération du DAO.' : `Erreur de récupération du DAO : ${err.message || 'échec réseau'}`,
      donnees: null,
      timestamp: new Date().toISOString()
    });
  }
});

// Proxy router for all other /api/* requests
app.all('/api/*', async (req: Request, res: Response) => {
  const rawSubPath = req.path.replace(/^\/api/, '');
  const queryRoute = req.query.route as string;
  const bodyRoute = req.body?.route as string;
  const requestedRoute = queryRoute || bodyRoute;
  
  const subPath = (rawSubPath === '/proxy' && requestedRoute)
    ? (requestedRoute.startsWith('/') ? requestedRoute : `/${requestedRoute}`)
    : rawSubPath;

  // 1. If real Apps Script URL is set and valid, proxy directly!
  if (isRealApiConfigured()) {
    try {
      const apiResponse = await forwardToAppsScript(req, subPath);
      return res.status(apiResponse.code || 200).json(apiResponse);
    } catch (err: any) {
      console.error(`[API Proxy Error on ${subPath}]:`, err);
      return res.status(502).json({
        succes: false,
        code: 502,
        message: `Erreur de connexion avec l'API Google Apps Script : ${err.message || 'Délai d’attente dépassé'}`,
        donnees: null,
        timestamp: new Date().toISOString()
      });
    }
  }

  // 2. Database connection is not configured -> return 503 for all /api/* routes (including /api/ping)
  return res.status(503).json({
    succes: false,
    code: 503,
    message: "Service momentanément indisponible : la connexion à la base de données n'est pas configurée. Contactez l'administrateur.",
    donnees: null,
    timestamp: new Date().toISOString()
  });
});

// ============================================================================
// VITE MIDDLEWARE OR STATIC PRODUCTION FILES
// ============================================================================

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
  }

  app.listen(Number(PORT), '0.0.0.0', () => {
    console.log(`[Market Advisor CM] Server running on http://0.0.0.0:${PORT}`);
    if (isRealApiConfigured()) {
      console.log(`[Market Advisor CM] API Target: ${getEffectiveApiUrl().substring(0, 35)}...`);
      const proxySecret = (process.env.PROXY_SHARED_SECRET || '').trim();
      if (proxySecret.length < 32) {
        console.warn(`[Market Advisor CM] AVERTISSEMENT : PROXY_SHARED_SECRET est absente ou comporte moins de 32 caractères. Le mode de vérification stricte (ENFORCE) d'Apps Script est inopérant.`);
      }
    } else {
      console.warn(`[Market Advisor CM] AVERTISSEMENT : Variable d'environnement API_URL non configurée. Les routes API répondront HTTP 503.`);
    }
  });
}

startServer();
