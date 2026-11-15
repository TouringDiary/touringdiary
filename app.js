import { createHash as __tdHash } from 'node:crypto';
import { readFileSync as __tdRead } from 'node:fs';
import { dirname as __tdDirname, resolve as __tdResolve } from 'node:path';
import { fileURLToPath as __tdFilename } from 'node:url';
const __tdRoot = __tdDirname(__tdFilename(import.meta.url));
process.chdir(__tdRoot);
const __tdStamp = {"server/auth/devQuickLogin.ts":"273df98c75502094273c3b41bf7bf52582fb37cf0b5a2b419536e21fa632b1ac","server/auth/tdAdmin.ts":"b7b74ad45ef16ce141a91458ff35fede428855d9fabecc122a80895ee0b9bbd0","server/createApp.ts":"87f86ae9e647905d6d671a4ba690afc5579edda03f6aed0a221be640eba05dde","server/loadEnv.ts":"76a5eb79e55fbd8e32a4f3247fac4d0fa133d50f6687dbd3d22e909a80d2b25a","server/middleware/cors.ts":"60bc16caa575acef9ca196f306c3703146e97cb85e0e463a1c7c6827993aa966","server/production.ts":"89414c0f723e4fb33959cbce77f8f757dce0675e58d2bfabc2af907a1d06465d","server/routes/admin.routes.ts":"9ad0a5d343c2a0986077e243aa8eb00ade0c18c402eca2140f72f6812ac750c7","server/routes/auth.routes.ts":"ec918f80c2a215523aa8c81a8d27281ac2473a356916c1843844354b90f03cbe","server/routes/bootstrap.routes.ts":"142e3756183a1d9514a58d05f941a5321a6bae6ad22206582eca007b0d469b50","server/routes/city.routes.ts":"18acadaffe953dc6b67921bce2a7c78ae4526825d56f5b607cc8a5712b61962c","server/routes/content.routes.ts":"b25745ea62091e75b1dc27d076bab9e108371ab5782eeb194c5aa2a1b9527f54","server/routes/favicon.routes.ts":"74a9e3cd3469ccaa55bcd09a3530907b88b03055576c9e657f29756ae0d97250","server/routes/health.routes.ts":"63d9cc9158cf10348e4a07bea46cbe97743e95682752c8a1ba8d5fa0ce34e192","server/routes/reports.routes.ts":"782ce13c89b5a6a02c52f00bd97bb1a6085b7bae4c52bca175115fa8efa5de6f","server/routes/user.routes.ts":"29ddf8325dfd9a17bba3641ec21fa59da2739bd09196eec77dc6fc390069f944","server/services/cityAdminService.ts":"d0b31d969de1ebd6e09e47b75e33f0547f318000413c494cc84a8fdc66fda9b8","server/supabaseAdmin.ts":"c773c343c63e9426a0413ac3a124945dbbda69f52d358029fa62cbf329a62d5d","src/constants/governance.ts":"5fe3860d76ba5e7b7d1e7e61c11911d8fcb4a6821d5d903a91118a948b0fdf46","src/domain/admin/creatableAccountRoles.ts":"ce6f3b2eb08df13765e4d014e2794d5e7e574c1b5257b02f7afefe4aaf381ce9","src/domain/partners/partnerCredentials.ts":"3da233ca1548ee5d9e3f4559b2f1b7c2536a4ebdd5d861e3eb3e5cf9ac685bed"};
for (const [__tdFile, __tdExpected] of Object.entries(__tdStamp)) {
  let __tdActual;
  try {
    __tdActual = __tdHash('sha256').update(__tdRead(__tdResolve(__tdRoot, __tdFile), 'utf8').replaceAll('\r\n', '\n')).digest('hex');
  } catch {
    console.error('[server] app.js non è allineato alle sorgenti: manca ' + __tdFile + '.');
    process.exit(1);
  }
  if (__tdActual !== __tdExpected) {
    console.error('[server] app.js è obsoleto rispetto a ' + __tdFile + '. Eseguire npm run build:server.');
    process.exit(1);
  }
}
// TouringDiary — startup di produzione per cPanel (Setup Node.js App).
// Generato da npm run build:server. Non modificare a mano.
var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __esm = (fn, res) => function __init() {
  return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// server/auth/devQuickLogin.ts
function isDevQuickLoginAllowed(env = process.env) {
  if (env.TD_RUNTIME === PRODUCTION_BUNDLE_RUNTIME) return false;
  if (env.NODE_ENV === "production") return false;
  return true;
}
var PRODUCTION_BUNDLE_RUNTIME;
var init_devQuickLogin = __esm({
  "server/auth/devQuickLogin.ts"() {
    PRODUCTION_BUNDLE_RUNTIME = "production-bundle";
  }
});

// server/loadEnv.ts
import path from "node:path";
import dotenv from "dotenv";
function loadServerEnv() {
  if (loaded) return;
  loaded = true;
  const cwd = process.cwd();
  const publicSegment = cwd.split(path.sep).some((segment) => PUBLIC_CWD_NAMES.has(segment));
  if (publicSegment) {
    console.warn(
      "[server] .env non caricato: la directory di lavoro \xE8 una cartella pubblica. Usare le variabili del pannello."
    );
    return;
  }
  dotenv.config({ path: path.resolve(cwd, ".env") });
}
var PUBLIC_CWD_NAMES, loaded;
var init_loadEnv = __esm({
  "server/loadEnv.ts"() {
    PUBLIC_CWD_NAMES = /* @__PURE__ */ new Set(["public", "public_html", "www", "dist"]);
    loaded = false;
  }
});

// server/middleware/cors.ts
import cors from "cors";
var LOCAL_ORIGINS, corsMiddleware;
var init_cors = __esm({
  "server/middleware/cors.ts"() {
    LOCAL_ORIGINS = [/^http:\/\/localhost(:\d+)?$/, /^http:\/\/127\.0\.0\.1(:\d+)?$/];
    corsMiddleware = cors({
      origin(origin, callback) {
        if (!origin) {
          callback(null, true);
          return;
        }
        if (process.env.NODE_ENV !== "production") {
          if (!LOCAL_ORIGINS.some((pattern) => pattern.test(origin))) {
            console.warn("[CORS] Origin non locale consentita solo in sviluppo:", origin);
          }
          callback(null, true);
          return;
        }
        callback(null, false);
      },
      credentials: true
    });
  }
});

// src/domain/admin/creatableAccountRoles.ts
function creatableRolesFor(actorRole) {
  if (actorRole === "admin_all" || actorRole === "admin_limited") {
    return [...CREATABLE_BY_ACTOR[actorRole]];
  }
  return [];
}
function resolveRequestedAccountRole(role) {
  if (role === void 0 || role === null || role === "") return "user";
  if (typeof role !== "string") return "";
  return role;
}
function canCreateAccountRole(actorRole, requestedRole) {
  return creatableRolesFor(actorRole).includes(requestedRole);
}
var CREATABLE_BY_ACTOR;
var init_creatableAccountRoles = __esm({
  "src/domain/admin/creatableAccountRoles.ts"() {
    CREATABLE_BY_ACTOR = {
      admin_all: ["user", "business", "admin_limited", "admin_all"],
      admin_limited: ["user", "business", "admin_limited"]
    };
  }
});

// src/domain/partners/partnerCredentials.ts
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function isBlank(value) {
  return value === void 0 || value === null || typeof value === "string" && value.trim() === "";
}
function redactPartnerSecrets(value) {
  return walkRedact(value);
}
function walkRedact(value) {
  if (Array.isArray(value)) return value.map((item) => walkRedact(item));
  if (!isRecord(value)) return value;
  const next = {};
  for (const [key, child] of Object.entries(value)) {
    if (key === "credentials" && isRecord(child)) {
      const credentials = { ...child };
      for (const field of SECRET_FIELDS) delete credentials[field];
      next[key] = credentials;
      continue;
    }
    next[key] = walkRedact(child);
  }
  return next;
}
function mergePartnerSecrets(incoming, stored) {
  if (Array.isArray(incoming)) {
    const storedRows = Array.isArray(stored) ? stored : [];
    return incoming.map((item) => {
      if (!isRecord(item)) return item;
      const match = storedRows.find((row) => isRecord(row) && row.id === item.id);
      return mergePartnerSecrets(item, match);
    });
  }
  if (!isRecord(incoming)) return incoming;
  const storedRecord = isRecord(stored) ? stored : {};
  const next = {};
  for (const [key, child] of Object.entries(incoming)) {
    if (key === "credentials") {
      next[key] = mergeCredentials(child, storedRecord.credentials);
      continue;
    }
    next[key] = mergePartnerSecrets(child, storedRecord[key]);
  }
  return next;
}
function mergeCredentials(incoming, stored) {
  const next = isRecord(incoming) ? { ...incoming } : {};
  const previous = isRecord(stored) ? stored : {};
  for (const field of SECRET_FIELDS) {
    if (isBlank(next[field]) && typeof previous[field] === "string" && previous[field] !== "") {
      next[field] = previous[field];
    }
  }
  return next;
}
var SECRET_FIELDS;
var init_partnerCredentials = __esm({
  "src/domain/partners/partnerCredentials.ts"() {
    SECRET_FIELDS = ["access_key", "secret_key"];
  }
});

// server/supabaseAdmin.ts
import { createClient } from "@supabase/supabase-js";
var supabaseUrl, serviceRoleKey, anonKey, supabaseAdmin, supabaseClient;
var init_supabaseAdmin = __esm({
  "server/supabaseAdmin.ts"() {
    init_loadEnv();
    loadServerEnv();
    supabaseUrl = process.env.VITE_SUPABASE_URL;
    serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    anonKey = process.env.VITE_SUPABASE_ANON_KEY;
    if (!supabaseUrl || !anonKey) {
      throw new Error(
        "[supabaseAdmin] Configurazione mancante: definire VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY nelle variabili ambiente"
      );
    }
    supabaseAdmin = serviceRoleKey ? createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false }
    }) : null;
    supabaseClient = createClient(supabaseUrl, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false }
    });
  }
});

// server/auth/tdAdmin.ts
function isTdAdminRole(value) {
  return value === "admin_all" || value === "admin_limited";
}
async function readTdAdmin(req) {
  if (!supabaseAdmin) return null;
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith("Bearer ")) return null;
  const token = authHeader.slice("Bearer ".length).trim();
  if (!token) return null;
  const {
    data: { user },
    error
  } = await supabaseAdmin.auth.getUser(token);
  if (error || !user) return null;
  const { data: profile, error: profileError } = await supabaseAdmin.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (profileError || !profile) return null;
  if (!isTdAdminRole(profile.role)) return null;
  return { userId: user.id, role: profile.role };
}
var init_tdAdmin = __esm({
  "server/auth/tdAdmin.ts"() {
    init_supabaseAdmin();
  }
});

// src/constants/governance.ts
var CITY_STATUS_VALUES, CITY_BADGE_VALUES, EDITORIAL_STATUS_DB_VALUES, POI_STATUS_DB_VALUES;
var init_governance = __esm({
  "src/constants/governance.ts"() {
    CITY_STATUS_VALUES = ["published", "draft", "needs_check"];
    CITY_BADGE_VALUES = ["event", "trend", "season", "editor", "destination"];
    EDITORIAL_STATUS_DB_VALUES = ["draft", "published", "suspended", "canceled"];
    POI_STATUS_DB_VALUES = [...EDITORIAL_STATUS_DB_VALUES, "needs_check"];
  }
});

// server/services/cityAdminService.ts
function isCityStatus(value) {
  return ALLOWED_STATUSES.has(value);
}
function isCityBadge(value) {
  return ALLOWED_BADGES.has(value);
}
function assertAdminClient() {
  if (!supabaseAdmin) {
    throw new Error("Supabase Admin client not initialized");
  }
  return supabaseAdmin;
}
function validateCityWritePayload(cityId, payload) {
  if (payload.id !== cityId) {
    throw new Error("City ID mismatch");
  }
  if (!payload.name?.trim()) {
    throw new Error("City name is required");
  }
  if (payload.status && !ALLOWED_STATUSES.has(payload.status)) {
    throw new Error("Invalid city status");
  }
}
async function persistCityDetails(cityId, payload) {
  validateCityWritePayload(cityId, payload);
  const admin = assertAdminClient();
  const { id: _id, ...updateFields } = payload;
  const { data: existing, error: existingError } = await admin.from("cities").select("id").eq("id", cityId).maybeSingle();
  if (existingError) {
    throw new Error(existingError.message);
  }
  if (existing) {
    const { data: data2, error: error2 } = await admin.from("cities").update(updateFields).eq("id", cityId).select("id, updated_at").single();
    if (error2 || !data2) {
      throw new Error(error2?.message || "City update failed");
    }
    return data2;
  }
  const { data, error } = await admin.from("cities").insert({ id: cityId, ...updateFields }).select("id, updated_at").single();
  if (error || !data) {
    throw new Error(error?.message || "City insert failed");
  }
  return data;
}
async function updateCityStatus(cityId, status) {
  if (!ALLOWED_STATUSES.has(status)) {
    throw new Error("Invalid status");
  }
  const admin = assertAdminClient();
  const updated_at = (/* @__PURE__ */ new Date()).toISOString();
  const { data, error } = await admin.from("cities").update({ status, updated_at }).eq("id", cityId).select("id, status, updated_at").single();
  if (error || !data) {
    throw new Error(error?.message || "Status update failed");
  }
  return data;
}
async function patchCityManifestFields(cityId, patch) {
  if (!patch.name?.trim()) {
    throw new Error("City name is required");
  }
  if (patch.status && !ALLOWED_STATUSES.has(patch.status)) {
    throw new Error("Invalid city status");
  }
  const admin = assertAdminClient();
  const { data, error } = await admin.from("cities").update({
    name: patch.name,
    zone: patch.zone,
    status: patch.status,
    updated_at: patch.updated_at
  }).eq("id", cityId).select("id, updated_at").single();
  if (error || !data) {
    throw new Error(error?.message || "Manifest update failed");
  }
  return data;
}
async function patchCityBadge(cityId, special_badge) {
  if (special_badge != null && !ALLOWED_BADGES.has(special_badge)) {
    throw new Error("Invalid city badge");
  }
  const admin = assertAdminClient();
  const { data, error } = await admin.from("cities").update({ special_badge, updated_at: (/* @__PURE__ */ new Date()).toISOString() }).eq("id", cityId).select("id, updated_at").single();
  if (error || !data) {
    throw new Error(error?.message || "Badge update failed");
  }
  return data;
}
async function patchCityHomeOrder(cityId, home_order) {
  const admin = assertAdminClient();
  const { data, error } = await admin.from("cities").update({ home_order, updated_at: (/* @__PURE__ */ new Date()).toISOString() }).eq("id", cityId).select("id, updated_at").single();
  if (error || !data) {
    throw new Error(error?.message || "Home order update failed");
  }
  return data;
}
var ALLOWED_STATUSES, ALLOWED_BADGES;
var init_cityAdminService = __esm({
  "server/services/cityAdminService.ts"() {
    init_governance();
    init_supabaseAdmin();
    ALLOWED_STATUSES = new Set(CITY_STATUS_VALUES);
    ALLOWED_BADGES = new Set(CITY_BADGE_VALUES);
  }
});

// server/routes/admin.routes.ts
import { Router } from "express";
function actorFrom(res) {
  const value = res.locals.tdAdmin;
  if (typeof value !== "object" || value === null) return null;
  const userId = Object.entries(value).find(([key]) => key === "userId")?.[1];
  const role = Object.entries(value).find(([key]) => key === "role")?.[1];
  if (typeof userId !== "string" || typeof role !== "string" || !isTdAdminRole(role)) return null;
  return { userId, role };
}
function respondCityError(res, error, logLabel) {
  const message = error instanceof Error ? error.message : "";
  if (CITY_VALIDATION_ERRORS.has(message)) {
    res.status(400).json({ success: false, error: message });
    return;
  }
  console.error(logLabel);
  res.status(500).json({ success: false, error: "Operazione sulla citt\xE0 non riuscita." });
}
var router, CITY_VALIDATION_ERRORS, ADMIN_PROFILE_COLUMNS, admin_routes_default;
var init_admin_routes = __esm({
  "server/routes/admin.routes.ts"() {
    init_creatableAccountRoles();
    init_partnerCredentials();
    init_tdAdmin();
    init_cityAdminService();
    init_supabaseAdmin();
    router = Router();
    CITY_VALIDATION_ERRORS = /* @__PURE__ */ new Set([
      "Invalid status",
      "Invalid city status",
      "Invalid city badge",
      "City ID mismatch",
      "City name is required"
    ]);
    router.use(async (req, res, next) => {
      if (!supabaseAdmin) {
        res.status(500).json({ success: false, error: "Missing SUPABASE_SERVICE_ROLE_KEY." });
        return;
      }
      try {
        const admin = await readTdAdmin(req);
        if (!admin) {
          res.status(401).json({ success: false, error: "Autenticazione amministratore richiesta." });
          return;
        }
        res.locals.tdAdmin = admin;
        next();
      } catch {
        console.error("[admin] verifica identit\xE0 non riuscita");
        res.status(500).json({ success: false, error: "Auth admin non disponibile" });
      }
    });
    router.post("/create-user", async (req, res) => {
      try {
        const actor = actorFrom(res);
        if (!actor) {
          return res.status(401).json({ success: false, error: "Autenticazione amministratore richiesta." });
        }
        const body = req.body;
        if (typeof body !== "object" || body === null || Array.isArray(body)) {
          return res.status(400).json({
            success: false,
            error: "Missing required fields (email, password, and a name format)"
          });
        }
        const readText = (field) => {
          const value = Object.entries(body).find(([key]) => key === field)?.[1];
          return typeof value === "string" ? value : "";
        };
        const email = readText("email");
        const password = readText("password");
        const firstName = readText("firstName");
        const lastName = readText("lastName");
        const name = readText("name");
        const role = Object.entries(body).find(([key]) => key === "role")?.[1];
        const testFlag = Object.entries(body).find(([key]) => key === "isTestAccount")?.[1];
        const isTestAccount = testFlag === true;
        const requestedRole = resolveRequestedAccountRole(role);
        if (!canCreateAccountRole(actor.role, requestedRole)) {
          return res.status(403).json({
            success: false,
            error: "Ruolo non consentito per questo amministratore."
          });
        }
        console.log("[AdminCreateUser] Richiesta ricevuta. Ruolo richiesto:", requestedRole);
        const hasName = firstName && lastName || name;
        if (!email || !password || !hasName) {
          console.warn("[AdminCreateUser] Validazione fallita: campi mancanti");
          return res.status(400).json({
            success: false,
            error: "Missing required fields (email, password, and a name format)"
          });
        }
        if (!supabaseAdmin) {
          return res.status(500).json({ success: false, error: "Supabase Admin client not initialized" });
        }
        const safeName = (name || `${firstName} ${lastName}`).trim();
        const { data: existingProfile, error: existingProfileError } = await supabaseAdmin.from("profiles").select("id,email").eq("email", email).maybeSingle();
        if (existingProfileError) {
          console.error("[AdminCreateUser] Lettura profilo non riuscita");
          return res.status(500).json({ success: false, error: "User creation failed" });
        }
        if (existingProfile) {
          console.warn("[AdminCreateUser] Profilo gi\xE0 presente per questa email");
        }
        console.log("[AdminCreateUser] Creazione utente auth");
        const { data: userData, error: createError } = await supabaseAdmin.auth.admin.createUser({
          email,
          password,
          email_confirm: true,
          user_metadata: {
            full_name: safeName,
            firstName,
            lastName,
            role: requestedRole
          }
        });
        if (createError || !userData?.user) {
          console.error("[AdminCreateUser] Creazione auth non riuscita");
          const isConflict = createError?.status === 409 || createError?.message?.includes("already registered");
          return res.status(isConflict ? 409 : 400).json({
            success: false,
            error: isConflict ? "Email already registered" : "User creation failed"
          });
        }
        const referralCode = (safeName.split(" ")[0] + Math.floor(Math.random() * 1e3)).toLowerCase();
        console.log("[AdminCreateUser] Scrittura profilo");
        const { error: profileError } = await supabaseAdmin.from("profiles").upsert(
          {
            id: userData.user.id,
            email,
            name: safeName,
            role: requestedRole,
            status: "active",
            is_test_account: isTestAccount || false,
            referral_code: referralCode,
            xp: 0
          },
          { onConflict: "id" }
        );
        if (profileError) {
          console.error("[AdminCreateUser] Scrittura profilo non riuscita");
          return res.status(500).json({
            success: false,
            error: "Profilo non scritto. L\u2019utente di autenticazione risulta gi\xE0 creato."
          });
        }
        console.log("[AdminCreateUser] Utente creato");
        res.json({
          success: true,
          user: {
            id: userData.user.id,
            email,
            name: safeName
          }
        });
      } catch {
        console.error("[AdminCreateUser] Errore imprevisto");
        res.status(500).json({
          success: false,
          error: "User creation failed"
        });
      }
    });
    router.patch("/cities/:cityId/status", async (req, res) => {
      try {
        const { cityId } = req.params;
        const { status } = req.body;
        if (!status) {
          return res.status(400).json({ success: false, error: "Missing status" });
        }
        if (!isCityStatus(status)) {
          throw new Error("Invalid status");
        }
        const data = await updateCityStatus(cityId, status);
        res.setHeader("Cache-Control", "no-store");
        res.json({ success: true, data });
      } catch (e) {
        respondCityError(res, e, "[Admin] aggiornamento stato citt\xE0 non riuscito");
      }
    });
    router.patch("/cities/:cityId/details", async (req, res) => {
      try {
        const { cityId } = req.params;
        const payload = req.body;
        const data = await persistCityDetails(cityId, payload);
        res.setHeader("Cache-Control", "no-store");
        res.json({ success: true, data });
      } catch (e) {
        respondCityError(res, e, "[Admin] aggiornamento dettagli citt\xE0 non riuscito");
      }
    });
    router.patch("/cities/:cityId/manifest", async (req, res) => {
      try {
        const { cityId } = req.params;
        const patch = req.body;
        const data = await patchCityManifestFields(cityId, patch);
        res.setHeader("Cache-Control", "no-store");
        res.json({ success: true, data });
      } catch (e) {
        respondCityError(res, e, "[Admin] aggiornamento manifest citt\xE0 non riuscito");
      }
    });
    router.patch("/cities/:cityId/badge", async (req, res) => {
      try {
        const { cityId } = req.params;
        const { badge } = req.body;
        if (typeof badge === "string" && !isCityBadge(badge)) {
          throw new Error("Invalid city badge");
        }
        const data = await patchCityBadge(cityId, badge ?? null);
        res.setHeader("Cache-Control", "no-store");
        res.json({ success: true, data });
      } catch (e) {
        respondCityError(res, e, "[Admin] aggiornamento badge citt\xE0 non riuscito");
      }
    });
    router.patch("/cities/:cityId/home-order", async (req, res) => {
      try {
        const { cityId } = req.params;
        const { home_order } = req.body;
        const data = await patchCityHomeOrder(cityId, home_order ?? null);
        res.setHeader("Cache-Control", "no-store");
        res.json({ success: true, data });
      } catch (e) {
        respondCityError(res, e, "[Admin] aggiornamento ordine home non riuscito");
      }
    });
    ADMIN_PROFILE_COLUMNS = "id, name, email, role, status, is_test_account, nation, city, vat_number, company_name, avatar_url, xp, unlocked_rewards, created_at, last_access, referral_code, referred_by, slug";
    router.get("/partner-integrations", async (_req, res) => {
      if (!supabaseAdmin) {
        res.status(500).json({ success: false, error: "Missing SUPABASE_SERVICE_ROLE_KEY." });
        return;
      }
      try {
        const { data, error } = await supabaseAdmin.from("global_settings").select("value").eq("key", "partner_integrations").maybeSingle();
        if (error) {
          console.error("[admin/partner-integrations] lettura non riuscita");
          res.status(500).json({ success: false, error: "Lettura integrazioni non disponibile." });
          return;
        }
        res.setHeader("Cache-Control", "no-store");
        res.json({ success: true, value: redactPartnerSecrets(data?.value ?? {}) });
      } catch {
        res.status(500).json({ success: false, error: "Lettura integrazioni non disponibile." });
      }
    });
    router.put("/partner-integrations", async (req, res) => {
      if (!supabaseAdmin) {
        res.status(500).json({ success: false, error: "Missing SUPABASE_SERVICE_ROLE_KEY." });
        return;
      }
      const incoming = req.body?.value;
      if (typeof incoming !== "object" || incoming === null || Array.isArray(incoming)) {
        res.status(400).json({ success: false, error: "Valore integrazioni non valido." });
        return;
      }
      try {
        const { data: current, error: readError } = await supabaseAdmin.from("global_settings").select("value").eq("key", "partner_integrations").maybeSingle();
        if (readError) {
          console.error("[admin/partner-integrations] lettura precedente non riuscita");
          res.status(500).json({ success: false, error: "Salvataggio integrazioni non riuscito." });
          return;
        }
        if (!current) {
          res.status(404).json({ success: false, error: "Configurazione integrazioni assente." });
          return;
        }
        const value = mergePartnerSecrets(incoming, current.value ?? {});
        const { data: updated, error: writeError } = await supabaseAdmin.from("global_settings").update({ value, updated_at: (/* @__PURE__ */ new Date()).toISOString() }).eq("key", "partner_integrations").select("key");
        if (writeError) {
          console.error("[admin/partner-integrations] salvataggio non riuscito");
          res.status(500).json({ success: false, error: "Salvataggio integrazioni non riuscito." });
          return;
        }
        if (!updated || updated.length === 0) {
          res.status(404).json({ success: false, error: "Configurazione integrazioni assente." });
          return;
        }
        res.json({ success: true });
      } catch {
        res.status(500).json({ success: false, error: "Salvataggio integrazioni non riuscito." });
      }
    });
    router.get("/profiles", async (_req, res) => {
      try {
        if (!supabaseAdmin) {
          res.status(500).json({ success: false, error: "Supabase Admin client not initialized" });
          return;
        }
        const { data, error } = await supabaseAdmin.from("profiles").select(ADMIN_PROFILE_COLUMNS);
        if (error) throw error;
        res.setHeader("Cache-Control", "no-store");
        res.json({ success: true, data: data || [] });
      } catch {
        console.error("[admin/profiles] lettura non riuscita");
        res.status(500).json({ success: false, error: "Lettura profili non disponibile." });
      }
    });
    router.use((req, res) => {
      res.status(404).json({
        success: false,
        error: `Admin route not found: ${req.method} ${req.path}`
      });
    });
    admin_routes_default = router;
  }
});

// server/routes/auth.routes.ts
import { Router as Router2 } from "express";
var router2, auth_routes_default;
var init_auth_routes = __esm({
  "server/routes/auth.routes.ts"() {
    init_devQuickLogin();
    init_supabaseAdmin();
    router2 = Router2();
    router2.post("/login", async (req, res) => {
      if (!isDevQuickLoginAllowed()) {
        res.status(403).json({ success: false, error: "Endpoint non disponibile in produzione." });
        return;
      }
      try {
        const { email } = req.body;
        console.log("[AuthRoutes] Received dev/login request for:", email);
        if (!email || typeof email !== "string") {
          return res.status(400).json({ success: false, error: "Email is required" });
        }
        if (!supabaseAdmin) {
          console.error("[devLogin] ERRORE: SUPABASE_SERVICE_ROLE_KEY non trovata.");
          return res.status(500).json({ success: false, error: "Missing SUPABASE_SERVICE_ROLE_KEY." });
        }
        const { data: testProfile, error: testProfileError } = await supabaseAdmin.from("profiles").select("is_test_account").eq("email", email).maybeSingle();
        if (testProfileError) {
          return res.status(500).json({ success: false, error: testProfileError.message });
        }
        if (!testProfile?.is_test_account) {
          return res.status(403).json({
            success: false,
            error: "Il collaudo rapido \xE8 riservato alle utenze di prova."
          });
        }
        const {
          data: { users }
        } = await supabaseAdmin.auth.admin.listUsers();
        const userInPage1 = users.find((u) => u.email === email);
        if (!userInPage1) {
          console.log(`[devLogin] Utente ${email} non trovato in pagina 1, verifico/creo...`);
          const { data: createdData, error: createError } = await supabaseAdmin.auth.admin.createUser({
            email,
            email_confirm: true
          });
          if (createError && createError.code !== "email_exists" && !createError.message.includes("Database error")) {
            console.error("[devLogin] Errore creazione utente:", createError);
            return res.status(500).json({ success: false, error: createError.message });
          }
          console.log(
            `[devLogin] Stato utente per ${email}: ${createError?.code === "email_exists" ? "Esistente" : `Creato (${createdData.user?.id})`}`
          );
        }
        console.log(`[devLogin] Generazione magiclink per ${email}...`);
        const { data: linkData, error: linkError } = await supabaseAdmin.auth.admin.generateLink({
          type: "magiclink",
          email
        });
        if (linkError || !linkData.properties?.email_otp) {
          console.error(`[devLogin] Link generation error for ${email}:`, linkError);
          const errorMessage = linkError?.message || "Link generation failed";
          return res.status(500).json({ success: false, error: errorMessage });
        }
        const { data: sessionData, error: verifyError } = await supabaseClient.auth.verifyOtp({
          email,
          token: linkData.properties.email_otp,
          type: "magiclink"
        });
        if (verifyError || !sessionData.session) {
          console.error("[devLogin] OTP Verification error:", verifyError);
          return res.status(500).json({ success: false, error: "Verification failed" });
        }
        console.log(`[devLogin] Success: Session obtained for ${email}`);
        return res.json({
          success: true,
          access_token: sessionData.session.access_token,
          refresh_token: sessionData.session.refresh_token,
          user: sessionData.session.user
        });
      } catch (e) {
        console.error("[devLogin] Critical error:", e);
        res.status(500).json({ success: false, error: e instanceof Error ? e.message : String(e) });
      }
    });
    auth_routes_default = router2;
  }
});

// server/routes/bootstrap.routes.ts
import { Router as Router3 } from "express";
var router3, PUBLIC_PROFILE_COLUMNS, TEST_ACCOUNT_COLUMNS, PUBLIC_SPONSOR_COLUMNS, PUBLIC_LEVEL_COLUMNS, bootstrap_routes_default;
var init_bootstrap_routes = __esm({
  "server/routes/bootstrap.routes.ts"() {
    init_partnerCredentials();
    init_devQuickLogin();
    init_tdAdmin();
    init_supabaseAdmin();
    router3 = Router3();
    router3.get("/all", async (req, res) => {
      console.log("[Bootstrap] Inizializzazione richiesta da:", req.headers.origin);
      try {
        if (!supabaseAdmin) {
          return res.status(500).json({ success: false, error: "Supabase Admin client not initialized" });
        }
        const [settingsRes, designRes] = await Promise.all([
          supabaseAdmin.from("global_settings").select("key, value"),
          supabaseAdmin.from("design_system_rules").select("*")
        ]);
        if (settingsRes.error) throw settingsRes.error;
        if (designRes.error) throw designRes.error;
        console.log(
          `[Bootstrap] Successo: ${settingsRes.data?.length} settings e ${designRes.data?.length} design rules`
        );
        const settings = (settingsRes.data || []).map(
          (row) => row.key === "partner_integrations" ? { ...row, value: redactPartnerSecrets(row.value) } : row
        );
        res.setHeader("Cache-Control", "no-store");
        res.json({
          success: true,
          settings,
          designSystem: designRes.data || [],
          timestamp: (/* @__PURE__ */ new Date()).toISOString()
        });
      } catch {
        console.error("[Bootstrap] Errore critico");
        res.status(500).json({
          success: false,
          error: "Bootstrap non disponibile.",
          message: "Il client dovrebbe usare il fallback Supabase"
        });
      }
    });
    router3.get("/cities", async (req, res) => {
      console.log("[Bootstrap-Cities] Richiesta manifest da:", req.headers.origin);
      try {
        if (!supabaseAdmin) {
          return res.status(500).json({ success: false, error: "Supabase Admin client not initialized" });
        }
        const admin = await readTdAdmin(req);
        let manifestQuery = supabaseAdmin.from("seo_city_routes").select("*");
        if (!admin) {
          manifestQuery = manifestQuery.eq("status", "published");
        }
        const { data, error } = await manifestQuery.order("updated_at", { ascending: false });
        if (error) throw error;
        if (data && data.length > 0) {
          console.log("[Bootstrap-Cities]", data.length, Object.keys(data[0] || {}));
        }
        console.log(`[Bootstrap-Cities] Manifest inviato: ${data?.length} citt\xE0 (struttura view SEO)`);
        res.setHeader("Cache-Control", "no-store");
        res.json({
          success: true,
          data: data || [],
          timestamp: (/* @__PURE__ */ new Date()).toISOString()
        });
      } catch (error) {
        console.error("[Bootstrap-Cities] Errore manifest:", error);
        res.status(500).json({ success: false, error: error instanceof Error ? error.message : String(error) });
      }
    });
    router3.get("/messages", async (req, res) => {
      console.log("[Bootstrap-Messages] Richiesta da:", req.headers.origin);
      try {
        if (!supabaseAdmin) {
          return res.status(500).json({ success: false, error: "Supabase Admin client not initialized" });
        }
        const { data, error } = await supabaseAdmin.from("system_messages").select("*").order("label", { ascending: true });
        if (error) throw error;
        console.log(`[Bootstrap-Messages] Inviati: ${data?.length} messaggi`);
        res.setHeader("Cache-Control", "no-store");
        res.json({ success: true, data: data || [] });
      } catch (error) {
        console.error("[Bootstrap-Messages] Errore:", error);
        res.status(500).json({ success: false, error: error instanceof Error ? error.message : String(error) });
      }
    });
    PUBLIC_PROFILE_COLUMNS = "id, name, avatar_url, xp";
    TEST_ACCOUNT_COLUMNS = "id, name, avatar_url, role, email";
    PUBLIC_SPONSOR_COLUMNS = "id, city_id, company_name, contact_name, type, tier, status, start_date, end_date, plan, poi_category, poi_sub_category, poi_id, shop_id, guide_id, operator_id, address, pricing_version_id, request_id, created_at, updated_at";
    PUBLIC_LEVEL_COLUMNS = "level, name, min_xp, icon, color, description";
    router3.get("/profiles", async (_req, res) => {
      try {
        if (!supabaseAdmin) {
          return res.status(500).json({ success: false, error: "Supabase Admin client not initialized" });
        }
        const { data, error } = await supabaseAdmin.from("profiles").select(PUBLIC_PROFILE_COLUMNS);
        if (error) throw error;
        console.log("[Bootstrap-Profiles] rows:", data?.length);
        res.setHeader("Cache-Control", "no-store");
        res.json({ success: true, data: data || [] });
      } catch (error) {
        console.error("[Bootstrap-Profiles] Errore:", error);
        res.status(500).json({ success: false, error: error instanceof Error ? error.message : String(error) });
      }
    });
    router3.get("/test-accounts", async (_req, res) => {
      if (!isDevQuickLoginAllowed()) {
        res.status(403).json({ success: false, error: "Endpoint non disponibile in produzione." });
        return;
      }
      try {
        if (!supabaseAdmin) {
          return res.status(500).json({ success: false, error: "Supabase Admin client not initialized" });
        }
        const { data, error } = await supabaseAdmin.from("profiles").select(TEST_ACCOUNT_COLUMNS).eq("is_test_account", true);
        if (error) throw error;
        res.setHeader("Cache-Control", "no-store");
        res.json({ success: true, data: data || [] });
      } catch {
        console.error("[Bootstrap-TestAccounts] Errore");
        res.status(500).json({ success: false, error: "Account di test non disponibili." });
      }
    });
    router3.get("/levels", async (_req, res) => {
      try {
        if (!supabaseAdmin) {
          return res.status(500).json({ success: false, error: "Supabase Admin client not initialized" });
        }
        const { data, error } = await supabaseAdmin.from("gamification_levels").select(PUBLIC_LEVEL_COLUMNS).order("level", { ascending: true });
        if (error) throw error;
        res.setHeader("Cache-Control", "no-store");
        res.json({ success: true, data: data || [] });
      } catch (error) {
        console.error("[Bootstrap-Levels] Errore:", error);
        res.status(500).json({ success: false, error: error instanceof Error ? error.message : String(error) });
      }
    });
    router3.get("/sponsors", async (_req, res) => {
      try {
        if (!supabaseAdmin) {
          return res.status(500).json({ success: false, error: "Supabase Admin client not initialized" });
        }
        const today = (/* @__PURE__ */ new Date()).toISOString().split("T")[0];
        const { data, error } = await supabaseAdmin.from("sponsors").select(PUBLIC_SPONSOR_COLUMNS).eq("status", "approved").or(`start_date.is.null,start_date.lte.${today}`).or(`end_date.is.null,end_date.gte.${today}`);
        if (error) throw error;
        res.setHeader("Cache-Control", "no-store");
        res.json({ success: true, data: data || [] });
      } catch (error) {
        console.error("[Bootstrap-Sponsors] Errore:", error);
        res.status(500).json({ success: false, error: error instanceof Error ? error.message : String(error) });
      }
    });
    bootstrap_routes_default = router3;
  }
});

// server/routes/city.routes.ts
import { Router as Router4 } from "express";
function isPublicCatalogCity(status, deletedAt) {
  return status === "published" && (deletedAt === null || deletedAt === void 0);
}
var router4, CITY_NOT_PUBLIC_CODE, CITY_CATALOG_UNAVAILABLE_MESSAGE, city_routes_default;
var init_city_routes = __esm({
  "server/routes/city.routes.ts"() {
    init_tdAdmin();
    init_supabaseAdmin();
    router4 = Router4();
    CITY_NOT_PUBLIC_CODE = "CITY_NOT_PUBLIC";
    CITY_CATALOG_UNAVAILABLE_MESSAGE = "Questo contenuto non \xE8 attualmente disponibile perch\xE9 la citt\xE0 \xE8 in manutenzione o non \xE8 pi\xF9 presente nel catalogo. I tuoi salvataggi e la cronologia delle visite sono conservati. Se la citt\xE0 verr\xE0 ripristinata, i contenuti torneranno disponibili automaticamente. Non \xE8 necessario ricreare i tuoi salvataggi.";
    router4.get("/by-slug/:slug", async (req, res) => {
      const slug = req.params.slug?.trim();
      if (!slug) {
        return res.status(400).json({ success: false, error: "Slug non valido" });
      }
      if (!supabaseAdmin) {
        return res.status(500).json({ success: false, error: "Supabase Admin client not initialized" });
      }
      try {
        const bySlug = await supabaseAdmin.from("seo_city_routes").select("city_id, status").eq("city_slug", slug).maybeSingle();
        let cityId = bySlug.data?.city_id ?? null;
        let status = bySlug.data?.status ?? null;
        let deletedAt = null;
        if (!cityId) {
          const byId = await supabaseAdmin.from("cities").select("id, status, deleted_at").eq("id", slug).maybeSingle();
          cityId = byId.data?.id ?? null;
          status = byId.data?.status ?? null;
          deletedAt = byId.data?.deleted_at ?? null;
        } else {
          const cityRow = await supabaseAdmin.from("cities").select("deleted_at, status").eq("id", cityId).maybeSingle();
          if (cityRow.data) {
            status = cityRow.data.status;
            deletedAt = cityRow.data.deleted_at;
          }
        }
        if (!cityId) {
          return res.status(404).json({ success: false, error: "Citt\xE0 non trovata" });
        }
        if (!isPublicCatalogCity(status, deletedAt)) {
          const admin = await readTdAdmin(req);
          if (!admin) {
            return res.status(404).json({
              success: false,
              code: CITY_NOT_PUBLIC_CODE,
              error: CITY_CATALOG_UNAVAILABLE_MESSAGE
            });
          }
          return res.json({ success: true, id: cityId, adminVisible: true });
        }
        return res.json({ success: true, id: cityId, public: true });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return res.status(500).json({ success: false, error: message });
      }
    });
    router4.get("/:cityId/details", async (req, res) => {
      const { cityId } = req.params;
      console.log(`[API-City] Dettagli richiesti per cityId: ${cityId}`);
      try {
        if (!supabaseAdmin) {
          return res.status(500).json({ success: false, error: "Supabase Admin client not initialized" });
        }
        const [cityRes, poisRes, eventsRes, servicesRes, guidesRes, tourOperatorsRes, peopleRes] = await Promise.all([
          supabaseAdmin.from("cities").select("*").eq("id", cityId).maybeSingle(),
          supabaseAdmin.from("pois").select("*").eq("city_id", cityId),
          supabaseAdmin.from("city_events").select("*").eq("city_id", cityId).order("order_index", { ascending: true }),
          supabaseAdmin.from("city_services").select("*").eq("city_id", cityId).order("order_index", { ascending: true }),
          supabaseAdmin.from("city_guides").select("*").eq("city_id", cityId).order("order_index", { ascending: true }),
          supabaseAdmin.from("city_tour_operators").select("*").eq("city_id", cityId).order("name", { ascending: true }),
          supabaseAdmin.from("city_people").select(
            `
            *,
            city_person_category_links (
              specific_category_id,
              famous_person_specific_categories (
                id, slug, label, order_index, is_active,
                famous_person_master_categories ( id, slug, label, order_index )
              )
            )
          `
          ).eq("city_id", cityId).order("order_index", { ascending: true })
        ]);
        if (!cityRes.data) {
          return res.status(404).json({ success: false, error: "Citt\xE0 non trovata" });
        }
        if (!isPublicCatalogCity(cityRes.data.status, cityRes.data.deleted_at)) {
          const admin = await readTdAdmin(req);
          if (!admin) {
            return res.status(404).json({
              success: false,
              code: CITY_NOT_PUBLIC_CODE,
              error: CITY_CATALOG_UNAVAILABLE_MESSAGE
            });
          }
        }
        console.log("[City Details Endpoint]", cityId, cityRes.data?.name);
        console.log(
          `[API-City] Caricati: ${poisRes.data?.length} POI, ${eventsRes.data?.length} eventi, ${tourOperatorsRes.data?.length ?? 0} tour operator`
        );
        res.setHeader("Cache-Control", "no-store");
        res.json({
          success: true,
          city: cityRes.data,
          pois: poisRes.data || [],
          events: eventsRes.data || [],
          services: servicesRes.data || [],
          guides: guidesRes.data || [],
          tour_operators: tourOperatorsRes.data || [],
          people: peopleRes.data || []
        });
      } catch (error) {
        console.error(`[API-City] Errore per ${cityId}:`, error);
        res.status(500).json({ success: false, error: error instanceof Error ? error.message : String(error) });
      }
    });
    city_routes_default = router4;
  }
});

// server/routes/content.routes.ts
import { Router as Router5 } from "express";
function settingValue(row) {
  if (typeof row !== "object" || row === null) return null;
  const found = Object.entries(row).find(([key]) => key === "value");
  return found ? found[1] : null;
}
function partnerPayload(value) {
  if (Array.isArray(value)) {
    const record = {};
    for (const item of value) {
      if (typeof item !== "object" || item === null || Array.isArray(item)) continue;
      const id = Object.entries(item).find(([key]) => key === "id")?.[1];
      if (typeof id !== "string" || id.trim() === "") continue;
      record[id] = item;
    }
    return redactPartnerSecrets(record);
  }
  return redactPartnerSecrets(value ?? {});
}
var router5, content_routes_default;
var init_content_routes = __esm({
  "server/routes/content.routes.ts"() {
    init_partnerCredentials();
    init_supabaseAdmin();
    router5 = Router5();
    router5.get("/partner-integrations", async (_req, res) => {
      try {
        if (!supabaseAdmin) {
          return res.status(500).json({ success: false, error: "Supabase Admin client not initialized" });
        }
        const { data, error } = await supabaseAdmin.from("global_settings").select("value").eq("key", "partner_integrations").maybeSingle();
        if (error) {
          console.error("[PartnerIntegrations] Lettura non riuscita");
          return res.status(500).json({ success: false, error: "Integrazioni non disponibili." });
        }
        res.setHeader("Cache-Control", "no-store");
        res.json(partnerPayload(settingValue(data)));
      } catch {
        console.error("[PartnerIntegrations] Errore imprevisto");
        res.status(500).json({ success: false, error: "Integrazioni non disponibili." });
      }
    });
    router5.get("/bootstrap/content", async (req, res) => {
      console.log("[Bootstrap-Content] Richiesta da:", req.headers.origin);
      try {
        if (!supabaseAdmin) {
          return res.status(500).json({ success: false, error: "Supabase Admin client not initialized" });
        }
        const [tickerRes, tickerConfigRes, tipsRes] = await Promise.all([
          supabaseAdmin.from("news_ticker").select("*").order("order_index", { ascending: true }),
          supabaseAdmin.from("global_settings").select("value").eq("key", "ticker_config").maybeSingle(),
          supabaseAdmin.from("loading_tips").select("*").order("order_index", { ascending: true })
        ]);
        if (tickerRes.error || tickerConfigRes.error || tipsRes.error) {
          console.error("[Bootstrap-Content] Lettura non riuscita");
          return res.status(500).json({ success: false, error: "Contenuto non disponibile." });
        }
        console.log(
          `[Bootstrap-Content] Ticker: ${tickerRes.data?.length}, Tips: ${tipsRes.data?.length}`
        );
        res.setHeader("Cache-Control", "no-store");
        res.json({
          success: true,
          ticker: tickerRes.data || [],
          tickerConfig: settingValue(tickerConfigRes.data),
          loadingTips: tipsRes.data || []
        });
      } catch {
        console.error("[Bootstrap-Content] Errore");
        res.status(500).json({ success: false, error: "Contenuto non disponibile." });
      }
    });
    content_routes_default = router5;
  }
});

// server/routes/favicon.routes.ts
import { Router as Router6 } from "express";
async function resolveFaviconUrl() {
  const client = supabaseAdmin ?? supabaseClient;
  const { data, error } = await client.from("global_settings").select("value").eq("key", FAVICON_SETTING_KEY).maybeSingle();
  if (error) {
    console.warn("[favicon] global_settings read failed:", error.message);
    return null;
  }
  const raw = data?.value;
  if (typeof raw === "string" && raw.trim()) return raw.trim();
  if (raw && typeof raw === "object" && typeof raw.url === "string") {
    return raw.url.trim() || null;
  }
  return null;
}
function sendDefaultFavicon(res) {
  res.setHeader("Content-Type", "image/svg+xml; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=300");
  res.status(200).send(DEFAULT_FAVICON_SVG);
}
var FAVICON_SETTING_KEY, UPSTREAM_FETCH_TIMEOUT_MS, UPSTREAM_CACHE_HEADERS, DEFAULT_FAVICON_SVG, router6, favicon_routes_default;
var init_favicon_routes = __esm({
  "server/routes/favicon.routes.ts"() {
    init_supabaseAdmin();
    FAVICON_SETTING_KEY = "favicon_image";
    UPSTREAM_FETCH_TIMEOUT_MS = 2500;
    UPSTREAM_CACHE_HEADERS = ["etag", "last-modified"];
    DEFAULT_FAVICON_SVG = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
  <rect width="32" height="32" rx="6" fill="#020617"/>
  <circle cx="16" cy="14" r="7" fill="#f59e0b"/>
  <rect x="10" y="22" width="12" height="3" rx="1.5" fill="#e2e8f0"/>
</svg>`;
    router6 = Router6();
    router6.get("/favicon.ico", async (_req, res) => {
      try {
        const url = await resolveFaviconUrl();
        if (!url) {
          sendDefaultFavicon(res);
          return;
        }
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), UPSTREAM_FETCH_TIMEOUT_MS);
        let upstream;
        try {
          upstream = await fetch(url, { redirect: "follow", signal: controller.signal });
        } finally {
          clearTimeout(timeoutId);
        }
        if (!upstream.ok) {
          console.warn("[favicon] upstream failed:", upstream.status, url);
          sendDefaultFavicon(res);
          return;
        }
        const contentType = upstream.headers.get("content-type") || "image/png";
        const buffer = Buffer.from(await upstream.arrayBuffer());
        res.setHeader("Content-Type", contentType);
        res.setHeader("Cache-Control", "public, max-age=300");
        for (const header of UPSTREAM_CACHE_HEADERS) {
          const value = upstream.headers.get(header);
          if (value) res.setHeader(header, value);
        }
        res.status(200).send(buffer);
      } catch (err) {
        console.warn("[favicon] proxy error:", err);
        sendDefaultFavicon(res);
      }
    });
    favicon_routes_default = router6;
  }
});

// server/routes/health.routes.ts
import { Router as Router7 } from "express";
var router7, health_routes_default;
var init_health_routes = __esm({
  "server/routes/health.routes.ts"() {
    router7 = Router7();
    router7.get("/health", (req, res) => {
      res.json({ status: "ok" });
    });
    health_routes_default = router7;
  }
});

// server/routes/reports.routes.ts
import { createHash } from "node:crypto";
import { Router as Router8 } from "express";
function parseStoragePathFromPublicUrl(url, bucket) {
  const marker = `/object/public/${bucket}/`;
  const idx = url.indexOf(marker);
  if (idx === -1) return null;
  const path3 = decodeURIComponent(url.slice(idx + marker.length).split("?")[0] ?? "");
  return path3.length > 0 ? path3 : null;
}
function parsePublicMediaPathFromUrl(url) {
  return parseStoragePathFromPublicUrl(url, "public-media");
}
function parseCommunityPhotosPathFromUrl(url) {
  return parseStoragePathFromPublicUrl(url, "community-photos");
}
function resolveSnapshotSource(report) {
  const bucket = report.snapshot_storage_bucket?.trim();
  const storagePath = report.snapshot_storage_path?.trim();
  if (bucket && storagePath && ALLOWED_SOURCE_BUCKETS.includes(bucket)) {
    return { bucket, path: storagePath };
  }
  const imageUrl = report.snapshot_image_url?.trim();
  if (imageUrl) {
    const publicMediaPath = parsePublicMediaPathFromUrl(imageUrl);
    if (publicMediaPath) {
      return { bucket: "public-media", path: publicMediaPath };
    }
    const communityPath = parseCommunityPhotosPathFromUrl(imageUrl);
    if (communityPath) {
      return { bucket: "community-photos", path: communityPath };
    }
  }
  return null;
}
function isImageContentType(contentType) {
  const normalized = contentType.split(";")[0]?.trim().toLowerCase() ?? "";
  return ALLOWED_IMAGE_MIME.has(normalized);
}
function detectImageFormat(buffer) {
  if (buffer.length >= 3 && buffer[0] === 255 && buffer[1] === 216 && buffer[2] === 255) {
    return "jpeg";
  }
  if (buffer.length >= 8 && buffer[0] === 137 && buffer[1] === 80 && buffer[2] === 78 && buffer[3] === 71 && buffer[4] === 13 && buffer[5] === 10 && buffer[6] === 26 && buffer[7] === 10) {
    return "png";
  }
  if (buffer.length >= 12 && buffer.subarray(0, 4).toString("ascii") === "RIFF" && buffer.subarray(8, 12).toString("ascii") === "WEBP") {
    return "webp";
  }
  if (buffer.length >= 6 && (buffer.subarray(0, 6).toString("ascii") === "GIF87a" || buffer.subarray(0, 6).toString("ascii") === "GIF89a")) {
    return "gif";
  }
  return null;
}
function contentTypeForFormat(format) {
  switch (format) {
    case "jpeg":
      return "image/jpeg";
    case "png":
      return "image/png";
    case "webp":
      return "image/webp";
    case "gif":
      return "image/gif";
  }
}
function extensionForFormat(format) {
  return format === "jpeg" ? "jpg" : format;
}
function isStorageObjectAlreadyExistsError(message) {
  const normalized = message.toLowerCase();
  return normalized.includes("already exists") || normalized.includes("resource already exists") || normalized.includes("duplicate");
}
var router8, EVIDENCE_BUCKET, ALLOWED_SOURCE_BUCKETS, MAX_EVIDENCE_BYTES, ALLOWED_IMAGE_MIME, reports_routes_default;
var init_reports_routes = __esm({
  "server/routes/reports.routes.ts"() {
    init_supabaseAdmin();
    router8 = Router8();
    EVIDENCE_BUCKET = "report-evidence";
    ALLOWED_SOURCE_BUCKETS = ["public-media", "community-photos"];
    MAX_EVIDENCE_BYTES = 15 * 1024 * 1024;
    ALLOWED_IMAGE_MIME = /* @__PURE__ */ new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
    router8.post("/capture-evidence", async (req, res) => {
      try {
        if (!supabaseAdmin) {
          return res.status(500).json({ success: false, error: "Supabase Admin non configurato." });
        }
        const authHeader = req.headers.authorization;
        if (!authHeader?.startsWith("Bearer ")) {
          return res.status(401).json({ success: false, error: "Autenticazione richiesta." });
        }
        const token = authHeader.slice("Bearer ".length);
        const {
          data: { user },
          error: authError
        } = await supabaseAdmin.auth.getUser(token);
        if (authError || !user) {
          return res.status(401).json({ success: false, error: "Sessione non valida." });
        }
        const { reportId } = req.body;
        if (!reportId) {
          return res.status(400).json({ success: false, error: "reportId obbligatorio." });
        }
        const { data: report, error: reportError } = await supabaseAdmin.from("content_reports").select(
          "id, reporter_user_id, report_kind, entity_type, entity_id, evidence_storage_path, evidence_content_hash, snapshot_storage_bucket, snapshot_storage_path, snapshot_image_url"
        ).eq("id", reportId).maybeSingle();
        if (reportError) {
          return res.status(500).json({ success: false, error: reportError.message });
        }
        if (!report) {
          return res.status(404).json({ success: false, error: "Segnalazione non trovata." });
        }
        const typedReport = report;
        if (typedReport.reporter_user_id !== user.id) {
          return res.status(403).json({
            success: false,
            error: "Non autorizzato a catturare evidenza per questa segnalazione."
          });
        }
        if (typedReport.report_kind !== "image_abuse") {
          return res.status(400).json({
            success: false,
            error: "Evidenza fotografica applicabile solo a segnalazioni image_abuse."
          });
        }
        if (typedReport.evidence_storage_path) {
          return res.json({
            success: true,
            data: { ok: true, report_id: reportId, idempotent: true }
          });
        }
        const source = resolveSnapshotSource(typedReport);
        if (!source) {
          return res.status(422).json({
            success: false,
            error: "Sorgente immagine non risolvibile in modo sicuro dallo snapshot della segnalazione."
          });
        }
        const { data: fileData, error: downloadError } = await supabaseAdmin.storage.from(source.bucket).download(source.path);
        if (downloadError || !fileData) {
          return res.status(502).json({
            success: false,
            error: downloadError?.message ?? "Download immagine sorgente fallito."
          });
        }
        const buffer = Buffer.from(await fileData.arrayBuffer());
        if (buffer.length === 0) {
          return res.status(422).json({ success: false, error: "File immagine vuoto." });
        }
        if (buffer.length > MAX_EVIDENCE_BYTES) {
          return res.status(413).json({ success: false, error: "Immagine troppo grande per evidenza." });
        }
        const detectedFormat = detectImageFormat(buffer);
        if (!detectedFormat) {
          return res.status(422).json({
            success: false,
            error: "I byte acquisiti non corrispondono a un formato immagine ammesso."
          });
        }
        const contentType = contentTypeForFormat(detectedFormat);
        const metadataType = fileData.type?.split(";")[0]?.trim().toLowerCase() ?? "";
        if (metadataType && !isImageContentType(metadataType)) {
          return res.status(422).json({ success: false, error: "Contenuto non valido come immagine." });
        }
        const hash = createHash("sha256").update(buffer).digest("hex");
        const evidencePath = `${typedReport.entity_type}/${typedReport.entity_id}/${reportId}.${extensionForFormat(detectedFormat)}`;
        const { error: uploadError } = await supabaseAdmin.storage.from(EVIDENCE_BUCKET).upload(evidencePath, buffer, { contentType, upsert: false });
        if (uploadError) {
          if (!isStorageObjectAlreadyExistsError(uploadError.message)) {
            return res.status(500).json({ success: false, error: uploadError.message });
          }
          const { data: existingData, error: existingDownloadError } = await supabaseAdmin.storage.from(EVIDENCE_BUCKET).download(evidencePath);
          if (existingDownloadError || !existingData) {
            return res.status(500).json({
              success: false,
              error: "Evidenza gi\xE0 presente ma non verificabile."
            });
          }
          const existingBuffer = Buffer.from(await existingData.arrayBuffer());
          const existingHash = createHash("sha256").update(existingBuffer).digest("hex");
          if (existingHash !== hash) {
            return res.status(409).json({
              success: false,
              error: "Evidenza gi\xE0 registrata con contenuto diverso \u2014 immutabile."
            });
          }
        }
        const { data, error: rpcError } = await supabaseAdmin.rpc("capture_report_evidence", {
          p_report_id: reportId,
          p_storage_bucket: EVIDENCE_BUCKET,
          p_storage_path: evidencePath,
          p_content_hash: hash
        });
        if (rpcError) {
          return res.status(500).json({ success: false, error: rpcError.message });
        }
        return res.json({ success: true, data });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.error("[Reports] capture-evidence error:", message);
        return res.status(500).json({ success: false, error: message });
      }
    });
    reports_routes_default = router8;
  }
});

// server/routes/user.routes.ts
import { Router as Router9 } from "express";
async function userIdFromBearer(req) {
  if (!supabaseAdmin) return null;
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith("Bearer ")) return null;
  const token = authHeader.slice("Bearer ".length).trim();
  if (!token) return null;
  const {
    data: { user },
    error
  } = await supabaseAdmin.auth.getUser(token);
  if (error || !user) return null;
  return user.id;
}
var router9, REFERRAL_PROFILE_COLUMNS, user_routes_default;
var init_user_routes = __esm({
  "server/routes/user.routes.ts"() {
    init_supabaseAdmin();
    router9 = Router9();
    REFERRAL_PROFILE_COLUMNS = "id, name, avatar_url, created_at";
    router9.get("/me", async (req, res) => {
      try {
        if (!supabaseAdmin) {
          return res.status(500).json({ success: false, error: "Supabase Admin not initialized" });
        }
        const userId = await userIdFromBearer(req);
        if (!userId) {
          return res.status(401).json({ success: false, error: "Invalid token" });
        }
        console.log(`[api/user/me] Token valid for userId: ${userId}`);
        const { data: profile, error: profileError } = await supabaseAdmin.from("profiles").select("*").eq("id", userId).maybeSingle();
        if (profileError) {
          console.error("[api/user/me] Profile Error:", profileError);
          return res.status(500).json({ success: false, error: "Failed to fetch profile" });
        }
        if (!profile) {
          console.warn(
            `[api/user/me] Profile not found for userId: ${userId}. Check RLS or profile creation.`
          );
          return res.status(404).json({ success: false, error: "Profile not found" });
        }
        console.log(`[api/user/me] Profile found: ${profile.name} (${profile.role})`);
        res.json({ success: true, user: profile });
      } catch (e) {
        console.error("[api/user/me] Crash:", e);
        res.status(500).json({ success: false, error: e instanceof Error ? e.message : String(e) });
      }
    });
    router9.get("/referrals", async (req, res) => {
      try {
        if (!supabaseAdmin) {
          return res.status(500).json({ success: false, error: "Supabase Admin not initialized" });
        }
        const userId = await userIdFromBearer(req);
        if (!userId) {
          return res.status(401).json({ success: false, error: "Invalid token" });
        }
        const { data: me, error: meError } = await supabaseAdmin.from("profiles").select("referred_by").eq("id", userId).maybeSingle();
        if (meError) throw meError;
        const { data: referrals, error: referralsError } = await supabaseAdmin.from("profiles").select(REFERRAL_PROFILE_COLUMNS).eq("referred_by", userId);
        if (referralsError) throw referralsError;
        let referrer = null;
        if (me?.referred_by) {
          const { data, error } = await supabaseAdmin.from("profiles").select(REFERRAL_PROFILE_COLUMNS).eq("id", me.referred_by).maybeSingle();
          if (error) throw error;
          referrer = data;
        }
        res.setHeader("Cache-Control", "no-store");
        res.json({ success: true, referrals: referrals || [], referrer });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        res.status(500).json({ success: false, error: message });
      }
    });
    user_routes_default = router9;
  }
});

// server/createApp.ts
var createApp_exports = {};
__export(createApp_exports, {
  createApp: () => createApp,
  listen: () => listen
});
import path2 from "node:path";
import express from "express";
function isApiPath(urlPath) {
  return urlPath === "/api" || urlPath.startsWith("/api/");
}
function mountProductionFrontend(app) {
  app.use(express.static(DIST_DIR));
  app.use((req, res, next) => {
    if (isApiPath(req.path)) {
      res.status(404).json({ success: false, error: "Endpoint non trovato." });
      return;
    }
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.status(404).end();
      return;
    }
    const extension = path2.extname(req.path);
    if (extension && extension !== ".html") {
      res.status(404).end();
      return;
    }
    const indexFile = path2.join(DIST_DIR, "index.html");
    res.sendFile(indexFile, (err) => {
      if (!err) return;
      console.error("[server] index.html non disponibile");
      if (!res.headersSent) {
        res.status(503).type("text/plain").send("Frontend build non disponibile.");
      } else {
        next(err);
      }
    });
  });
}
function createApp() {
  const app = express();
  app.use(corsMiddleware);
  app.use((req, res, next) => {
    if (req.method === "OPTIONS") {
      return res.sendStatus(204);
    }
    next();
  });
  app.use(express.json({ limit: "50mb" }));
  app.use(express.urlencoded({ extended: true }));
  app.use(favicon_routes_default);
  console.log("[Route] Loaded: /favicon.ico (Asset Globali)");
  app.use("/api", health_routes_default);
  console.log("[Route] Loaded: /api/health");
  app.use("/api/dev", auth_routes_default);
  console.log("[Route] Loaded: /api/dev/login");
  app.use("/api/user", user_routes_default);
  console.log("[Route] Loaded: /api/user/me");
  app.use("/api/bootstrap", bootstrap_routes_default);
  console.log(
    "[Route] Loaded: /api/bootstrap/* (all, cities, messages, profiles, levels, sponsors)"
  );
  app.use("/api/city", city_routes_default);
  console.log("[Route] Loaded: /api/city/:cityId/details");
  app.use("/api/admin", admin_routes_default);
  console.log("[Route] Loaded: /api/admin/create-user");
  app.use("/api/reports", reports_routes_default);
  console.log("[Route] Loaded: /api/reports/capture-evidence");
  app.use("/api", content_routes_default);
  console.log("[Route] Loaded: /api/partner-integrations");
  console.log("[Route] Loaded: /api/bootstrap/content");
  app.use((req, res, next) => {
    if (!isApiPath(req.path)) {
      next();
      return;
    }
    res.status(404).json({ success: false, error: "Endpoint non trovato." });
  });
  if (process.env.NODE_ENV === "production") {
    mountProductionFrontend(app);
  }
  return app;
}
function readListenPort() {
  const raw = process.env.PORT;
  if (raw === void 0 || raw.trim() === "") return 3e3;
  const normalized = raw.trim();
  if (!/^[0-9]+$/.test(normalized)) {
    throw new Error("[server] PORT deve essere un intero tra 1 e 65535.");
  }
  const port = Number(normalized);
  if (port < 1 || port > 65535) {
    throw new Error("[server] PORT deve essere un intero tra 1 e 65535.");
  }
  return port;
}
function listen(app, host) {
  const port = readListenPort();
  const onListening = () => {
    console.log(`[server] in ascolto sulla porta ${port}`);
  };
  const server = host ? app.listen(port, host, onListening) : app.listen(port, onListening);
  server.on("error", (err) => {
    console.error("[server] avvio non riuscito");
    console.error(err.message);
    process.exit(1);
  });
}
var DIST_DIR;
var init_createApp = __esm({
  "server/createApp.ts"() {
    init_cors();
    init_admin_routes();
    init_auth_routes();
    init_bootstrap_routes();
    init_city_routes();
    init_content_routes();
    init_favicon_routes();
    init_health_routes();
    init_reports_routes();
    init_user_routes();
    DIST_DIR = path2.resolve(process.cwd(), "dist");
  }
});

// server/production.ts
init_devQuickLogin();
init_loadEnv();
try {
  loadServerEnv();
  process.env.TD_RUNTIME = PRODUCTION_BUNDLE_RUNTIME;
  process.env.NODE_ENV = "production";
  const { createApp: createApp2, listen: listen2 } = await Promise.resolve().then(() => (init_createApp(), createApp_exports));
  listen2(createApp2());
} catch (err) {
  console.error("[server] avvio non riuscito");
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
}
