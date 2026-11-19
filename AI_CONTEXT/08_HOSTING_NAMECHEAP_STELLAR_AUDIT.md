# Hosting Namecheap Stellar — stato reale di TouringDiary

**Documento di ripresa.** Una sessione successiva deve poter continuare da qui senza ricostruire la conversazione.

**Non sostituisce** `AI_CONTEXT/08_ADMIN_GUIDE.md` (DOC 08, guida del pannello admin). Il prefisso numerico coincide solo nel nome file. Questo file è il registro dell’hosting.

**FATTI VERIFICATI, fotografia del 18 novembre 2026.** Nessuna applicazione Node creata sul piano. Nessuna pubblicazione. Nessun DNS modificato. Supabase resta il database. La Via A è implementata in locale nella cartella `release/`: wrapper CommonJS, bundle ESM, manifest senza `"type": "module"`. È stata avviata con Node su questo computer. Passenger sullo Stellar non è stato provato. La Prova A sull’account non è stata fatta. Il 19 novembre non sono state aggiunte verifiche sull’account: questi fatti restano aperti.

**DECISIONE, 19 novembre 2026, esecuzione.** La strategia che pubblica Via A sostituendo `release/` tramite swap, snapshot e recovery è sospesa. Non è autorizzata all’esecuzione operativa. La strada preferita è una copia indipendente del progetto, senza sostituzioni preventive dei contenuti esistenti. Il codice resta nel repository. Il dettaglio, i file e le condizioni di una eventuale riattivazione sono nella sezione 15. Le sezioni precedenti restano il registro dei fatti fino al 18 novembre.

**DECISIONE, 19 novembre 2026, pubblicazione.** La pubblicazione di TouringDiary su Namecheap è congelata. Non si crea l’app Node, non si configura cPanel, non si tocca il DNS, non si prepara uno staging sull’account, non si prova Passenger e non si carica né si installa nulla sul server. Lo sviluppo ordinario del prodotto continua e non dipende da questo dossier. Prima di chiudere anche il dossier tecnico si valutano solo attività locali utili e indipendenti dalla pubblicazione e dalla Via A. Il testo è nella sezione 16.

## Come leggere lo stato

| Simbolo | Significato |
|---|---|
| 🟢 **Verificato e risolto** | Verifica concreta e ripetibile, con esito che chiude il punto. |
| 🟡 **Parzialmente verificato** | Una parte è dimostrata, un’altra no. |
| 🔴 **Problema aperto** | Problema concreto ancora presente. |
| ⚪ **Da verificare esternamente** | Serve Namecheap, cPanel, DNS, Supabase cloud o Stripe. Non si chiude dal repository. |
| 🔵 **Decisione approvata, non ancora implementata** | Scelta condivisa, non ancora eseguita nel codice o sull’account. |

Etichette di provenienza, usate dentro le sezioni:

| Etichetta | Significato |
|---|---|
| **FATTO VERIFICATO** | Letto nel repository o ricalcolato in locale in questa data. |
| **DICHIARAZIONE DEL PROVIDER** | Testo dell’assistenza Namecheap del 16 novembre 2026, oppure pagina ufficiale citata. Non è una misura dell’account. |
| **DATO STORICO** | Fatto di una data precedente. Non è lo stato attuale se una riga successiva lo supera. |
| **IPOTESI** | Spiegazione possibile. Non è una prova. |
| **DECISIONE** | Scelta già presa. |

Una modifica proposta, o una decisione scritta qui, non rende un punto 🟢.

---

## 1. Obiettivo e architettura di hosting scelta

**DECISIONE.** Eliminare WordPress come sito di `touringdiary-it.com` e servire TouringDiary come applicazione autonoma sullo stesso hosting Namecheap Shared Hosting Stellar.

**DECISIONE.** Supabase resta indipendente dall’hosting. Non è prevista alcuna migrazione del database verso MariaDB o PostgreSQL del piano.

**DECISIONE.** Firebase Studio e Google AI Studio non fanno parte dell’ambiente di sviluppo previsto. Gemini e Stripe, se restano nel prodotto, passano dalle Edge Function Supabase.

L’obiettivo di questo documento non è pubblicare il sito. È sapere che cosa è pronto, che cosa manca e quale prova fare prima, senza esporre il dominio principale.

| Pezzo | Destinazione prevista | Stato al 18 novembre 2026 |
|---|---|---|
| Dominio canonico | `https://touringdiary-it.com` | Scelto. Nel codice e nella `dist/` locale. DNS e redirect non verificati e non modificati. |
| Piano | Namecheap Shared Hosting Stellar | Account esistente. L’app Node non è stata creata. |
| Pannello | cPanel, Setup Node.js App | Consultato il 16 novembre. Create non è stato premuto. |
| Processo HTTP | Phusion Passenger | Non provato su questo account. |
| API | Express 5, un solo processo | Presente nel codice. Il 18 novembre il wrapper e lo script locale arrivano a `listen` e rispondono alle prove HTTP. Non è una prova Passenger. |
| Frontend | React, TypeScript, Vite, file in `dist/` | Build locale presente. Servita da Express solo se `NODE_ENV=production`. |
| Dati, Auth, Storage, Realtime | Supabase | Dal browser e, per una parte, dal processo Node. L’uscita HTTPS dallo Stellar non è provata. |
| AI e Stripe | Edge Function Supabase (Deno) | Non girano sul processo Namecheap. |
| Sviluppo | Repository Git, lavoro in Cursor | Ultimo commit: 15 novembre 2026. Gli artefatti di hosting pronti in locale non sono in quel commit. |

**FATTO VERIFICATO (codice).** Un solo `package.json` in radice. `"type": "module"` (riga 5). Script: `build` = `vite build`, `build:server` = `node scripts/build-server.mjs`, `start` = `node scripts/start-server.mjs`, `dev:server` = `tsx server/index.ts`.

**DECISIONE APERTA.** Il percorso della Application Root sull’account non è stato scelto. Non va inventato.

---

## 2. Decisioni tecniche già approvate

Queste non sono questioni da riaprire. Sono scelte già prese. Dove l’esecuzione manca, lo stato è 🔵, non «ancora da decidere».

| Decisione | Presa | Eseguita nel repository o sull’account |
|---|---|---|
| TouringDiary sostituisce WordPress come applicazione Node, non come sito PHP | 16 novembre | 🔵 Non pubblicata. Lo stato del disco dell’account dopo il 2 novembre non è stato riletto. |
| Database e Auth restano Supabase | 16 novembre | 🟢 Nel codice non c’è un motore SQL dell’host. Nessuna migrazione è stata avviata. |
| Lo startup di produzione non è `server/index.ts` | 16 novembre | 🟢 Il bundle parte da `server/production.ts`. Lo sviluppo resta `server/index.ts`. |
| Variabili di produzione nel pannello. `.env` non in una cartella servita dal web | 16 novembre | 🟢 `server/loadEnv.ts` rifiuta `.env` se il percorso contiene `public`, `public_html`, `www` o `dist`. Il pannello non è stato compilato: l’app non esiste. |
| Via A: `app.js` wrapper CommonJS, `server.mjs` bundle ESM, `import()` dinamico, sorgenti di sviluppo ESM, sul VPS si avvia il bundle senza il wrapper | 17 novembre, implementata il 18 | 🟢 Nel generatore e in `release/`. ⚪ L’aggancio di Passenger sulla `listen` dentro `import()` non è provato. |
| Via B resta il piano di riserva se Passenger non aggancia una `listen` arrivata da `import()` | 16–17 novembre | Non implementata, ed è corretto che non lo sia. |
| Dominio canonico `https://touringdiary-it.com`, senza `www`, con il trattino `-it` | 17 novembre | 🟢 Nel codice (`src/config/publicSite.ts`) e in `dist/index.html`. ⚪ Redirect HTTP/www e Site URL Supabase / domini Stripe. |
| La prova sull’hosting inizia dalla Prova A (mini app), non da TouringDiary sull’apex | 17 novembre | 🔵 Progettata. Non creata, né in locale né sul piano. |
| La Prova B, se autorizzata, sta su uno staging separato e non pubblico | 17 novembre | Non iniziata. |
| Non pubblicare e non creare l’app Node finché la forma di avvio e una prova non pubblica non sono chiuse | 16 novembre, precisata il 17 | Rispettata. L’app non è stata creata. |
| Il timbro delle sorgenti nel bundle resta. Non si toglie senza un controllo sostitutivo | 16–17 novembre | 🟢 Sta in `release/server.mjs`. Il 18 novembre: 29/29. Non copre `dist/`. |
| Il limite `express.json({ limit: '50mb' })` e la paginazione del bootstrap non si cambiano senza una verifica dedicata | 16–17 novembre | Invariati. |

**Superato, non è più una decisione aperta.** «Scegliere tra Via A, Via B e Via C» era aperta il 16 novembre sera (sezione storica 16.8). Il 17 novembre la Via A è stata accettata. La Via C (provare l’`app.js` ESM attuale su Passenger) non è il piano.

**Ancora aperte, e non vanno spacciate per decise.**

- Path della Application Root.
- Nome di prova diverso dall’apex, e se si accetta il record DNS di quel solo nome.
- Se lo Stellar resta l’host dopo una misura di RSS, di timeout Passenger e di HTTPS in uscita.
- Se aggiungere un manifest di release che leghi hash del bundle e di `dist/`. Raccomandato il 16 novembre, non fatto.
- Site URL Supabase e domini Stripe: vanno letti, non sono stati letti, non vanno modificati ora.

---

## 3. Stato attuale del codice e della build

La tabella 3.1 è lo stato del 18 novembre. I paragrafi 3.3 e 3.4 che descrivono un `app.js` di radice ESM sono la lettura del 17 novembre sera: quel file non è più lo startup. Il timbro vive in `release/server.mjs` (sezione 14).

### 3.1 Entry point

| Ingresso | File | Ruolo | Classificazione |
|---|---|---|---|
| Produzione, bundle | `server/production.ts` | Carica l’ambiente, forza `NODE_ENV=production` e `TD_RUNTIME=production-bundle`, poi `await import('./createApp')` e `listen` senza hostname | 🟢 È l’entry compilato |
| Produzione, cartella da caricare | `release/` | Application root autonoma. Vedi sezione 14 | 🟢 Generata il 18 novembre. Non caricata |
| Wrapper Passenger | `release/app.js` | CommonJS. Solo `import('./server.mjs')`, con `.catch` e uscita 1. Non chiama `listen` | 🟢 Classificato CommonJS da Node in locale. ⚪ Non passato da Passenger |
| Bundle | `release/server.mjs` | Backend ESM, timbro, una sola `listen` | 🟢 Avviato in locale. `require` risponde `ERR_REQUIRE_ASYNC_MODULE` |
| Avvio locale | `scripts/start-server.mjs` | Importa `release/server.mjs`, non il wrapper. Carica il `.env` del repository prima dell’import | 🟢 Provato il 18 novembre |
| Sviluppo | `server/index.ts` via `npm run dev:server` | Vite in middleware e `listen(app, '127.0.0.1')` | 🟢 Separato. Non modificato. Non va usato come startup Passenger |

`server/production.ts` (righe 1–15) non passa un hostname a `listen`. `server/index.ts` (riga 19) passa `127.0.0.1`. I due ingressi non sono equivalenti: un bind su localhost è il caso che il commento di `createApp.ts` considera irraggiungibile dal proxy.

### 3.2 Express, porta, statici, errori

**FATTO VERIFICATO** in `server/createApp.ts`.

- `DIST_DIR` è `dist` accanto alla directory di lavoro (riga 14).
- `express.static`, poi `index.html` solo per GET/HEAD di route senza estensione o `.html`. Un path `/api` senza route resta 404 JSON. Un file statico mancante con altra estensione resta 404 senza HTML. Se `index.html` manca, 503 «Frontend build non disponibile.» (righe 25–54).
- Il frontend di produzione è montato solo se `NODE_ENV=production` (righe 115–117).
- `express.json({ limit: '50mb' })` (riga 71). Invariato.
- `readListenPort` (righe 122–133): se `PORT` manca o è vuota, 3000. Se non è un intero fra 1 e 65535, lancia **prima** di `listen`.
- `listen` (righe 148–158) non riceve un hostname in produzione. Errore di ascolto: log e `process.exit(1)`.
- Il bootstrap di produzione ha un `try/catch` che termina il processo (`server/production.ts` righe 11–14). Non c’è un handler `SIGTERM` / `SIGINT` in quel file.
- Non c’è un controllo del global `PhusionPassenger`. Il commento dice che quell’aggancio sullo Stellar non è verificabile dal repository.

### 3.3 Timbro del bundle

**FATTO VERIFICATO, 17 novembre 2026, sera.** Ricalcolo esterno, stessa regola del banner: SHA-256 del testo con CRLF ridotti a LF.

| Esito | Numero |
|---|---|
| File nel timbro | 29 |
| Coincidenti | 29 |
| Diversi | 0 |
| Mancanti | 0 |

**DATO STORICO, superato il 18 novembre.** Quella sera `app.js` in radice iniziava con `import`, non conteneva `module.exports`, pesava 134077 byte e aveva l’`await` di avvio a riga 3323. La build del 18 lo ha rimosso. Il bundle equivalente è `release/server.mjs`.

Il disallineamento 13/20 del 14 ottobre 2026 è **superato** per questo artefatto. Il controllo fa ancora exit 1 se una sorgente del timbro manca o cambia. `dist/` non è nel timbro: un frontend più nuovo non fa fallire l’avvio del backend.

Elenco attuale, identico a quello della build del 17 mattina: `server/auth/adminProfileAccess.ts`, `server/auth/devQuickLogin.ts`, `server/auth/effectivePermission.ts`, `server/auth/tdAdmin.ts`, `server/createApp.ts`, `server/domain/permissionMatrix.ts`, `server/http/publicFetch.ts`, `server/http/storagePath.ts`, `server/loadEnv.ts`, `server/middleware/cors.ts`, `server/production.ts`, `server/routes/admin.routes.ts`, `server/routes/auth.routes.ts`, `server/routes/bootstrap.routes.ts`, `server/routes/city.routes.ts`, `server/routes/content.routes.ts`, `server/routes/favicon.routes.ts`, `server/routes/health.routes.ts`, `server/routes/permissionRoutes.ts`, `server/routes/reports.routes.ts`, `server/routes/user.routes.ts`, `server/services/cityAdminService.ts`, `server/supabaseAdmin.ts`, `src/constants/governance.ts`, `src/domain/admin/creatableAccountRoles.ts`, `src/domain/admin/permissionCodes.ts`, `src/domain/partners/partnerCredentials.ts`, `src/services/sponsors/_internalTypes.ts`, `src/utils/civilDate.ts`.

`app.js.backup-20261117` è ancora in radice, non tracciato. È la copia del bundle del 14 ottobre 2026 (68142 byte, data originale 14 ottobre 2026, 19:27 UTC). Non è lo startup. Non va caricato.

### 3.4 Frontend in `dist/`

**FATTO VERIFICATO, lettura del file, 17 novembre 2026, sera.** Non è stata lanciata una nuova build in questa ricognizione.

`dist/index.html`, modificato alle 19:20 UTC, titolo «Touring Diary - Scopri la Campania». Non è la pagina di manutenzione. `og:url` è `https://touringdiary-it.com/`. Il segnaposto `__PUBLIC_SITE_ORIGIN__` non è rimasto. `www.touringdiary.com` non compare.

Asset citati, tutti presenti accanto:

| File | Byte |
|---|---|
| `/assets/index-D3vUK7Kj.js` | 536023 |
| `/assets/vendor-react-B5HguGbH.js` | 257162 |
| `/assets/vendor-supabase-zfXLf-1L.js` | 204099 |
| `/assets/index-Cuoi6eup.css` | 411538 |

`/favicon.ico` nell’HTML non è un file di `dist`: lo serve la route Express. I nomi `index-DjTR-I0M.js` (16 novembre) e `index-kuY0iPdR.js` (17 mattina) sono **superati** da questa `dist/`.

🟡 La build del mattino e questa `dist/` della sera non sono la stessa generazione frontend. Il backend del mattino è ancora allineato alle sue 29 sorgenti. Il frontend è successivo e non è stato riservito su HTTP in questa ricognizione.

### 3.5 Git

**FATTO VERIFICATO.** `git log` si ferma al 15 novembre 2026 (`19cc8c9`, planner e diario). L’audit, `src/config/publicSite.ts` e la `app.js` allineata non sono in quel commit.

Rilevante per un deploy futuro, working tree del 17 novembre sera:

- `app.js` modificato rispetto a HEAD (il commit ha il bundle precedente);
- `index.html`, `vite.config.ts`, `src/utils/seo.ts` modificati;
- `src/config/publicSite.ts` non tracciato;
- questo audit non tracciato.

Un clone del solo ultimo commit **non** contiene la centralizzazione del dominio né il bundle con timbro 29/29. Non è stato fatto alcun commit in questa attività.

### 3.6 Che cosa deve stare in un pacchetto, quando sarà autorizzato

Non ora.

- La cartella `release/` prodotta il 18 novembre: `app.js`, `server.mjs`, le 29 sorgenti del timbro, `dist/`, `package.json` senza `"type": "module"`. Sul server, `npm install --omit=dev` in quella cartella. Non caricare `node_modules` generato su Windows se si può installare lì.
- Variabili nel pannello, non un `.env` in cartella pubblica.
- Non caricare `public/` al posto di `dist/`, né `server/index.ts`, né `supabase/functions`, né `app.js.backup-20261117`.

Le dipendenze esterne dichiarate dalla build del 17 mattina restano quelle quattro. `packages: 'external'` in `scripts/build-server.mjs`: senza quei moduli il processo non parte. Il `package.json` di sviluppo, con `"type": "module"`, non è di per sé il manifest giusto da mettere accanto a un wrapper CommonJS.

---

## 4. Compatibilità ESM / CommonJS / Passenger

### 4.1 Che cosa dice Namecheap, e che cosa dice Phusion

**DICHIARAZIONE DEL PROVIDER, 16 novembre 2026.** Passenger non supporta nativamente gli ES Modules (`type: module`). Suggerisce dynamic import oppure compilazione locale prima del caricamento. Supporta Express 5 con `app.listen()`, ma sovrascrive porta e hostname. La porta non va hardcoded. Lo startup documentato nella pagina Setup Node.js App è un file `NAME.js`.

**DICHIARAZIONE DEL PROVIDER (Phusion), letta il 16 novembre.** Passenger aggancia il primo `http.Server` che chiama `listen`. La porta passata non ha effetto. Se `listen` non arriva, scatta il timeout di spawn. Una seconda `listen` in auto-install è un errore. La guida non esige che `listen` sia la prima istruzione sincrona.

⚪ Che il Passenger dello Stellar sia quello descritto da Phusion, e quale sia il timeout di spawn, non è stato misurato.

### 4.2 Via A — implementata in locale il 18 novembre 2026

La forma descritta sotto è quella approvata il 17 novembre. L’esito «non è nel codice» di quella sera è **superato**. Il dettaglio delle prove è nella sezione 14. Passenger resta ⚪.

**DECISIONE.** Forma approvata:

1. Il repository di sviluppo resta `"type": "module"`.
2. `server.mjs` è il bundle ESM, il programma vero. L’estensione lo tiene ESM anche se il manifest di produzione non ha `"type": "module"`.
3. `app.js` è solo il wrapper CommonJS che Passenger avvia. Esegue `import('./server.mjs')`. In caso di rifiuto della Promise scrive su stderr e termina con codice 1. Non chiama `listen`.
4. Il timbro resta dentro `server.mjs`.
5. Sul VPS, o dovunque Node avvii un ESM, si lancia `server.mjs` (o l’entry ESM) senza il wrapper. Il wrapper non è una dipendenza del prodotto.
6. Il `package.json` accanto allo startup non ha `"type": "module"`. È `release/package.json`. Il `package.json` del repository resta `"type": "module"` e non è stato modificato.

**FATTO VERIFICATO, 18 novembre 2026.** `findPackageJSON` su `release/app.js` restituisce `release/package.json`, che non ha il campo `type`. Il `package.json` di sviluppo ha ancora `"type": "module"`. Un `app.js` lasciato nella radice del repository sarebbe stato ESM: per questo il generatore non lo scrive più lì e, a build riuscita, rimuove l’`app.js` di radice. `app.js.backup-20261117` non è stato toccato (68142 byte).

Il dynamic import già dentro `server/production.ts` non è la Via A: Node deve avere già accettato il modulo ESM prima di eseguirlo. Se Passenger rifiuta il file perché inizia con `import`, quel `await import` non parte.

### 4.3 Rischi che restano anche dopo il wrapper

- ⚪ `listen` avviene dentro la Promise di `import()`, non nella prima valutazione di `app.js`. Phusion dice di aspettare la prima `listen`. Non è provato che il Passenger Namecheap lo faccia prima del timeout.
- 🔴 Se `PORT` non è un intero, `readListenPort` termina il processo prima di `listen`. L’override Passenger non ha una chiamata da agganciare. Il valore reale di `PORT` sullo Stellar è sconosciuto. Non si cambia la validazione alla cieca: è una decisione già registrata.
- Scambiare i due file (startup impostato su `server.mjs`) riporta Passenger sul problema ESM.
- Due caricamenti dello stesso bundle farebbero due `listen`.

### 4.4 Via B

Resta il riserva, non il piano. Richiederebbe `format: 'cjs'`, banner del timbro in `require`, e niente `await` in cima al modulo. Ha lo stesso bisogno di un manifest senza `"type": "module"`. Non è stata implementata e non va iniziata prima di una prova della Via A.

---

## 5. Dominio pubblico e SEO

**DECISIONE.** Canonico: `https://touringdiary-it.com`. Senza `www`. Con `-it`. `https://www.touringdiary.com` non è il dominio del prodotto.

### 5.1 Nel repository — 🟢 per il codice applicativo

Verifica del 17 novembre 2026, sera, ricerca su `www.touringdiary.com`, `touringdiary.com` e `touringdiary-it.com` nei sorgenti.

| Punto | Stato |
|---|---|
| `src/config/publicSite.ts` | Default `https://touringdiary-it.com`. Override `VITE_PUBLIC_SITE_ORIGIN`, vuoto = default. Rifiuta protocollo diverso da http/https, credenziali, query, fragment e path. |
| `.env.example` | `VITE_PUBLIC_SITE_ORIGIN` commentato. Il commento ripete il default. `VITE_API_URL` vuoto = same-origin. |
| `index.html` | `og:url` con segnaposto `__PUBLIC_SITE_ORIGIN__/`. Non è un dominio scritto a mano. |
| `vite.config.ts` | Plugin `public-site-origin` chiama `applyPublicSiteOriginToHtml` in build. |
| `dist/index.html` | Segnaposto sostituito con `https://touringdiary-it.com/`. |
| `src/utils/seo.ts` | Canonical e JSON-LD via `publicSiteUrl`. Il letterale `www.touringdiary.com` non è più in questo file. |
| PDF | `RoadbookDocument.tsx` e `TravelDocument.tsx` usano `publicSiteUrl` / `publicSiteHost`. |
| Export e anteprima | `exportGenerators.ts` e `ExportModal.tsx` usano `publicSiteHost`. |
| Referral | `UserReferralTab.tsx`: di norma `window.location.origin`. Solo se l’origine è `blob:` o `null` usa `publicSiteOrigin()`. |
| `www.touringdiary.com` nel codice applicativo | Presente solo in `src/config/publicSite.test.ts`, in un assert che il risultato **non** lo contenga. |

`useShare.ts` continua a usare l’origine del browser. È coerente: non va sostituito con un dominio fisso.

Il codice di checkout (`purchase-extra-credits`) usa l’`origin` inviata dal browser. Il webhook Stripe non contiene l’URL del sito. Cambiare il dominio del sito non sposta da solo il webhook.

### 5.2 Fuori dal repository — ⚪

Non confondere la centralizzazione nel codice con i redirect dell’hosting.

- Redirect da HTTP e da `www` verso l’apex canonico: configurazione DNS/hosting. Non verificata. Non modificata.
- Site URL e Redirect URLs del progetto Supabase cloud: non letti.
- Domini ammessi nel pannello Stripe: non letti.
- `supabase/config.toml` ha `site_url` su localhost. È il file locale. Non è il Site URL cloud e non va applicato come pubblicazione.

`public/robots.txt` commenta `https://touringdiary-it.com`, poi `Allow: /` e `Disallow` di `/api/` e `/admin`. Non c’è una sitemap. Un ambiente di prova raggiungibile sarebbe indicizzabile. `noindex` di prova non è stato aggiunto, ed è giusto non aggiungerlo al sito che un giorno sarà pubblico, finché non esiste un ambiente separato.

---

## 6. Pagina di manutenzione

| Domanda | Risposta | Base |
|---|---|---|
| Esiste una pagina «Sito in Manutenzione»? | Sì, `public/index.html` | 🟢 Letta il 17 novembre sera. Titolo e `h1` sono quella pagina. È l’unico HTML in `public/`. |
| La build la pubblica come home? | No | 🟢 Vite copia `public/` in `dist/` e poi scrive il proprio `index.html`. La `dist/index.html` attuale è l’applicazione, non la manutenzione. `public/index.html` non è stato sovrascritto. |
| Express può servirla in produzione? | No, se il processo usa `dist/` | 🟢 `mountProductionFrontend` legge `dist/index.html`. Non legge `public/index.html`. Se `dist/index.html` manca, la risposta è 503, non la manutenzione. |
| Quando la manutenzione diventa il sito? | Solo se si pubblica la cartella `public/` al posto di `dist/` | 🟢 Dal codice. `firebase.json` punta `hosting.public` a `public`: quella via è Firebase, non Namecheap. |
| È visibile online adesso? | Sconosciuto | ⚪ Nessun accesso all’account in questa data. Lo stato di `public_html` dopo il 2 novembre non è stato riletto. |

Non si è tentato di renderla visibile. Non va usata come pagina della Prova A né come sostituto di `dist/`.

---

## 7. Integrazioni Supabase, Gemini e Stripe

**FATTO VERIFICATO sul codice.** Nessun dato e nessuna configurazione esterna sono stati letti o modificati in questa ricognizione.

| Servizio | Processo Node sull’hosting | Browser | Edge Supabase |
|---|---|---|---|
| Auth | `supabaseAdmin` nelle route admin, user, report, login di sviluppo | Client in `src/services/supabaseClient.ts` e servizi di sessione | Function Gemini: anon key e JWT del chiamante |
| PostgREST | city, bootstrap, content, admin, permessi | La maggior parte dei service in `src/services` | Crediti e log nelle function |
| Storage | `fetch` in `server/routes/reports.routes.ts`; lettura pubblica eventuale della favicon via `server/http/publicFetch.ts` | Upload e media dal browser | No, nel perimetro già descritto |
| Realtime | No | `useCollaborationLiveSession.ts` | No |
| Gemini | No | `supabase.functions.invoke` | Deno, `GEMINI_API_KEY` nell’ambiente Edge |
| Stripe | No | Acquisto crediti e pagina di rientro | `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_MODE` nell’ambiente Edge |

CORS di produzione (`server/middleware/cors.ts`): un’origine presente viene rifiutata. Same-origin non ha bisogno di `Access-Control-Allow-Origin`. In sviluppo le origini locali sono ammesse. Un’app aperta su un altro host che chiamasse `/api` riceverebbe un rifiuto. Il client Supabase nel browser parla con Supabase, non con Express.

Variabili del processo Node: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `PORT`, e in build anche `VITE_PUBLIC_SITE_ORIGIN` e `VITE_API_URL`. Le `VITE_*` del frontend sono fissate da Vite al momento della build, non al riavvio del processo. Le chiavi Gemini e Stripe non stanno nel processo Namecheap.

⚪ L’HTTPS in uscita dallo Stellar verso Supabase non è garantito dall’assistenza senza un test, e il test non è stato fatto. Dipende da quell’uscita solo il gruppo «processo Node». Realtime, Edge e il client browser non passano da Passenger.

Dipendenze runtime del processo, non l’intero `node_modules` di sviluppo: `express` 5 (`^5.2.1`), `cors` `^2.8.6`, `dotenv` `^17.3.1`, `@supabase/supabase-js` `^2.97.0`. Classificazione letta il 16 novembre e non smentita dai sorgenti: express e cors sono CommonJS, dotenv ha un ingresso `require`, supabase-js ha sia `import` sia `require`. Non è un motivo per scegliere la Via B.

---

## 8. Limiti hosting e prestazioni

### 8.1 Numeri noti

**FATTO VERIFICATO (osservazione dell’utente sul cPanel, 16 novembre 2026).** Non sono consumi di TouringDiary. L’app non è mai partita sull’account. Fault 0 sui grafici aperti. «Current usage is unavailable for this domain». Nessun numero nuovo è stato letto dopo quella sera. Non se ne inventano.

| Risorsa | Limite nel pannello |
|---|---|
| CPU | 100% |
| Physical Memory | 1 GiB |
| IO | 50 MiB/s |
| IOPS | 1.000 |
| Entry Processes | 20 |
| Processes | 200 |

La pagina ufficiale LVE, letta la notte del 16 novembre, per «Any Shared» scrive CPU 50%, RAM 1 GB, Entry processes 20, IO 50 MB/s. Il pannello di questo account mostra CPU 100%. ⚪ Lo scarto non si corregge da qui. Vale il pannello finché il supporto non lo spiega. IOPS e 200 processi sono nel pannello e non erano in quella tabella.

Selettore Node visto la stessa sera, senza salvare: default mostrato 14.21.3. Presente e adatta al target `node22`: **22.23.5**. Presenti anche 20.20.2 e 24.22.3. La pagina pubblica letta in mattinata elenca 22.22, non 22.23.5. Si usa il selettore dell’account, non la riga pubblica, se un giorno si crea l’app. Non è stata selezionata.

### 8.2 Peso del codice — teoria, non misura

**FATTO VERIFICATO sul codice. Non è una misura di RSS.**

| Punto | Dove | Effetto |
|---|---|---|
| Body JSON fino a 50 MB | `server/createApp.ts` riga 71 | Più richieste grandi insieme sommano in RAM. |
| Evidenza fino a 15 MiB | `server/routes/reports.routes.ts` riga 10 | Download intero, poi upload. |
| Bootstrap | `server/routes/bootstrap.routes.ts` | Pagine da 1000 righe accumulate, poi un unico JSON. `Cache-Control: no-store`. |
| Processo | un solo Express, niente `cluster` | Le richieste concorrenti condividono il tetto da 1 GiB. |

**IPOTESI, non un verdetto.** 1 GiB può bastare se le richieste restano ordinarie. Due corpi da 50 MB contemporanei, più il processo e un bootstrap largo, possono avvicinarsi al tetto. Non c’è un benchmark. Non si dichiara un numero di utenti. Non si abbassa il limite JSON e non si cambia la paginazione in questa fase.

Entry Processes 20 e Processes 200 sono contatori LVE, non un pool scritto nel repository. Il processo previsto è uno.

RSS, durata di `/api/bootstrap/*`, 502/504 e fault durante una prova: non misurati, né il 16 novembre né il 17.

Prezzi Shared e VPS copiati dalle pagine il 16 novembre restano un’istantanea di quella data (sezione 13). Non sono un listino ricontrollato stasera. **RACCOMANDAZIONE invariata:** non comprare Plus, Business o VPS prima di una misura.

---

## 9. Configurazione Namecheap ancora da verificare

Fatti già detti dall’assistenza o letti nel pannello il 16 novembre, distinti da ciò che manca.

| Già noto | Ancora ⚪ |
|---|---|
| Setup Node.js App esiste sul piano | Application root proposta (dentro o fuori `public_html`) |
| Node 22.23.5 è nel selettore | Nessuna versione è stata salvata, perché l’app non esiste |
| La root può stare fuori da `public_html` (assistenza) | Il path concreto |
| Startup documentato come `NAME.js` | Se il campo accetta anche `.cjs` o `.mjs` |
| Passenger sovrascrive porta e hostname (assistenza) | Il valore reale di `PORT` (intero, vuoto, socket) |
| HTTPS in uscita non è garantito senza test | Il test verso l’origine Supabase |
| LVE del 16 novembre, tabella sopra | Consumo reale con l’app accesa. Spiegazione CPU 100% contro tabella 50% |
| `mod_userdir` disabilitato e non attivabile, secondo la pagina restrizioni del 16 novembre | Non ricontrollato il 17. Non va contato come URL di anteprima |
| LiteSpeed 6.2.2 sulla pagina versioni. Il repository non ha `.htaccess` | Stato reale di `public_html`, `.htaccess` e `.htaccess.bk` dopo il 2 novembre |
| jailshell disabilitato di default | Se SSH verrà abilitato. Non cercato, perché non si entra nel server |
| | Directory Privacy e convivenza con il `.htaccess` che il selettore scriverebbe |
| | Timeout di spawn di questo Passenger |
| | Se «Git: enabled» sulla pagina versioni consente un clone, dato il contrasto con la riga «Git VCS» fra ciò che lo Shared non supporta |
| | Nameserver attuali di `touringdiary-it.com`. Se puntano già a questo account, usare l’apex come Application URL pubblica il sito |

Non si entra in cPanel, non si crea l’app, non si tocca il DNS e non si scrive `.htaccess` per chiudere questi punti.

Requisiti da avere pronti nel giorno in cui una prova sarà autorizzata:

- Node **22.23.5**, mode Production.
- Startup: `app.js` dentro la cartella `release/`, non `server.mjs` e non il backup.
- Application root: la cartella `release/` (o una sua copia), privata, fuori dalle cartelle che `loadEnv` tratta come pubbliche, e non l’apex come URL finché la prova deve restare invisibile.
- Variabili nel pannello. Nessun `.env` pubblicato.
- `npm` nel virtualenv solo per le dipendenze runtime, dopo che il manifest di produzione esiste.
- Document root: non pubblicare `public/` né `firebase.json` come sito.
- HTTPS in uscita verso Supabase provato da quell’ambiente, senza stampare chiavi e senza scrivere dati.

---

## 10. Rischi e problemi aperti

| Stato | Problema |
|---|---|
| 🟡 | Il wrapper in `release/app.js` è CommonJS ed è stato avviato da Node. Manca la prova che il Passenger dello Stellar agganci la `listen` arrivata da `import()`. Caricare la vecchia `app.js` di radice, o il backup del 14 ottobre, non è la Via A. |
| 🔴 | `PORT` non intero fa terminare il processo prima di `listen`. Il valore Passenger è sconosciuto. |
| 🟡 | Il timbro 29/29 è verde stasera. Le sorgenti devono viaggiare con il bundle e restare identiche. `dist/` non è nel timbro. Non esiste un manifest di release. |
| 🟡 | La `dist/` delle 19:20 UTC è coerente con i propri asset e con il dominio canonico. Non è stata riservita. La prova HTTP del mattino ha servito un’altra `dist/`. |
| 🟡 | Gli artefatti pronti (bundle allineato, `publicSite.ts`, `dist/` canonica) non sono nel commit del 15 novembre. Un deploy da quel commit non è questo stato. |
| ⚪ | Passenger reale: classificazione del file, timeout, `listen` dentro `import()`, `PORT`. |
| ⚪ | HTTPS in uscita verso Supabase. |
| ⚪ | Path, `.htaccess`, nameserver, redirect www/HTTP, Site URL Supabase, domini Stripe. |
| 🟡 | LVE noto come tetto, ignoto come consumo. Nessun verdetto «lo Stellar basta» o «non basta». |
| 🟡 | `robots.txt` permette l’indicizzazione. Una prova sull’apex sarebbe pubblica e indicizzabile. |
| 🟡 | 1 GiB contro body da 50 MB e bootstrap accumulato: rischio teorico, non misurato. I limiti non si cambiano qui. |

Non sono problemi aperti del codice di hosting: il disallineamento hash del 14 ottobre; il canonical su `www.touringdiary.com`; l’idea che la pagina di manutenzione sia ciò che Express serve dopo `vite build`. Sono superati, con la motivazione nelle sezioni 3, 5 e 6.

---

## 11. Prove già eseguite e relativi risultati

### Prova A — mini applicazione Passenger

| Passo | Stato |
|---|---|
| Progettata | Sì, il 17 novembre. Cartella **fuori** da TouringDiary. `package.json` senza `"type": "module"`. `app.js` CommonJS che controlla `require`/`module` ed esegue solo `import('./server.mjs')` con `.catch` e exit 1. `server.mjs` con `node:http`, una `listen`, `GET /health`. Nessun Express. |
| Creata in locale | No. Nessun file di prova è stato aggiunto al repository. `server.mjs` non esiste. |
| Testata in locale | No. Non va confusa con `npm start` di TouringDiary. |
| Caricata su Namecheap | No. |
| Avviata da Passenger | No. |

### Prova B — TouringDiary completo sull’hosting

| Passo | Stato |
|---|---|
| Progettata | Sì, come passo successivo alla Prova A, su uno staging che non è l’apex. |
| Preparata come pacchetto di staging | No. Manca la Via A. Manca il manifest di produzione. |
| Installata in staging | No. |
| Avviata da Passenger | No. |
| Verificata sull’account | No. |

### Quello che è stato fatto in locale, e non è né la Prova A né la Prova B

**17 novembre 2026, mattina. FATTO VERIFICATO allora, non ripetuto come processo HTTP stasera.**

- `npm run build:server` due volte. Stesso SHA-256 dell’intero `app.js`: `3f932110ad1fe810d43072010cef65b7b53f01c536e52b2cb94fb5023412253f`.
- Timbro 29/29. Il processo è arrivato a `listen`.
- `npm run build` (Vite 6.4.1), circa 38 secondi. Asset di quella generazione: `index-kuY0iPdR.js`. Superati dalla `dist/` successiva.
- `npm start` con `PORT=3199`, perché la 3000 era occupata da un processo preesistente non fermato. Non è stato usato `server/index.ts`.

| Richiesta | Esito del mattino |
|---|---|
| `GET /api/health` | 200, `{"status":"ok"}` |
| `GET /` | 200, HTML dell’applicazione |
| `GET /viaggio/prova` | 200, stesso HTML |
| `GET /api/questa-rotta-non-esiste` | 404 JSON |
| JS e CSS citati da quell’`index.html` | 200 |
| `GET /assets/file-che-non-esiste.js` | 404, corpo vuoto |
| `POST /api/dev/login` | 403, «Endpoint non disponibile in produzione.» |

Nessuna scrittura verso Supabase. Il processo è stato terminato. Quella prova riguarda il bundle ESM. Non riguarda il wrapper. Non riguarda Passenger.

**17 novembre 2026, sera. FATTO VERIFICATO in questa ricognizione, senza nuova build e senza nuovo ascolto.**

- Timbro ancora 29/29. Il backend di quella prova non è stato sorpassato dalle sorgenti del timbro.
- `dist/index.html` è un’altra generazione (19:20 UTC), con `og:url` canonico e asset presenti.
- `server.mjs` assente. `app.js` ancora ESM.
- Nessun `www.touringdiary.com` nel codice applicativo, salvo l’assert di test che ne vieta la presenza.
- `public/index.html` ancora la manutenzione. `dist/index.html` ancora l’app.

Una build locale riuscita e un `listen` su Windows non dimostrano che Passenger avvii il file.

---

## 12. Percorso operativo successivo

L’ordine già deciso non cambia: prima la Prova A, poi si valuta la Prova B. La Prova B non usa l’apex e non rende pubblico il sito principale.

1. **Fatto il 18 novembre:** la Via A di TouringDiary è nel generatore e in `release/`. Il wrapper è stato avviato con Node. Questo non è la Prova A su Namecheap. Il 19 novembre l’esecuzione operativa di quel generatore è sospesa (sezione 15). I punti seguenti non lo avviano.
2. **Prova A sull’account, solo dopo una decisione sul nome.** Resta una mini applicazione separata, non `release/` e non l’apex: `package.json` senza `"type": "module"`, `app.js` CommonJS che esegue solo `import('./server.mjs')` con `.catch`, `server.mjs` con `node:http` e `GET /health`. Node 22.23.5, mode Production. Prima di crearla, sapere se i nameserver dell’apex puntano già qui. Directory Privacy e timeout si leggono, non si indovinano.
3. **Smoke della mini app su Passenger:** `GET /health`, un solo processo. Se `listen` dentro `import()` non arriva prima del timeout, la Via A non è confermata sull’account e si valuta la Via B. Non si carica TouringDiary in quel caso.
4. **Se la Prova A passa:** Prova B su un altro nome, ancora non l’apex. Si carica la cartella `release/` come Application root, startup `app.js`, `npm install --omit=dev` dal manifest generato, variabili Supabase nel pannello. Smoke: `/api/health`, una route SPA, un 404 `/api`, `POST /api/dev/login` atteso 403, HTTPS in uscita verso Supabase senza scritture, RSS e fault LVE. Il valore di `PORT` non va pubblicato.
5. **Pubblicazione dell’apex, DNS, spegnimento di eventuali residui WordPress, Site URL Supabase e domini Stripe:** solo dopo lo smoke dello staging e con una decisione esplicita. I redirect da HTTP e da www sono di quella fase, non di questa.

Non comprare un piano superiore né un VPS su questi dati.

---

## 13. Storico delle verifiche e delle decisioni

Le righe vecchie restano. Dove un esito è stato superato, la sezione 14 lo dice. Non vanno lette come lo stato del 18 novembre.

### 13.1 Cronologia

| Data | Evento | Etichetta oggi |
|---|---|---|
| 2 novembre 2026 | Avvio della dismissione di WordPress. Audit di compatibilità sul repository, senza modifiche applicative. | **DATO STORICO** |
| 2 novembre 2026 | Database WordPress `tourugkj_wp571` (79,8 MB) e utente eliminati. File WordPress in `public_html` rimossi. Restavano da controllare `.htaccess` e `.htaccess.bk`. | **DATO STORICO.** Non riverificato. Non è lo stato attuale del disco. |
| 3 novembre 2026 | Verdetto «compatibile con riserve». Hash 7 coincidenti e 13 diversi. Node 22.23.4 vista nel selettore. Nessuna app creata. | **DATO STORICO.** Gli hash sono stati superati il 17 novembre. Il selettore del 16 sera mostra 22.23.5, non 22.23.4. |
| 16 novembre 2026 | Risposta dell’assistenza. Pagine ufficiali rilette. Questo documento creato. Bundle non rigenerato. | Assistenza ancora valida come dichiarazione. Hash di quel giorno superati. |
| 16 novembre 2026, sera | cPanel letto dall’utente senza creare l’app. LVE e selettore registrati. Raccomandazione Via A, non ancora decisione. | I numeri LVE e il selettore restano l’ultima lettura. La raccomandazione è diventata decisione il 17. |
| 16 novembre 2026, notte | Hash ancora 7/20. `app.js` datato 14 ottobre 2026. Pagine LVE, restrizioni, VPS e guida Phusion. | La causa del 7/20 resta vera per quel file. Il file attuale è un altro. |
| 16 novembre 2026 | Ricerca dei domini hardcoded. Ambiente di prova non pubblico. Nessun DNS. | La tabella dei letterali è superata dal codice del 17 pomeriggio. Il vincolo «non usare l’apex per la prova» resta. |
| 17 novembre 2026, mattina | Via A accettata, non implementata. Bundle rigenerato, due build identiche, timbro 29/29. Avvio locale su porta 3199. | Ancora vero, riverificato stasera sul timbro. |
| 17 novembre 2026, pomeriggio | Origine pubblica in `src/config/publicSite.ts`. Canonical allineato. | Ancora vero. Riverificato stasera, compreso `dist/index.html`. |
| 17 novembre 2026, sera | Ricognizione. Nessuna build nuova, nessun ascolto, nessun DNS, nessun cPanel. Via A ancora assente. | **DATO STORICO** per l’assenza della Via A. Il resto di quella sera resta valido dove la sezione 14 non lo supera. |
| 18 novembre 2026 | Via A implementata in `release/`. Due build identiche. Timbro 29/29. Wrapper e `npm start` provati in locale. Nessun cPanel, nessun DNS, nessun commit. | Registro di quella data. Passenger ancora non provato. L’esecuzione del generatore è sospesa il 19 (sezione 15). |
| 19 novembre 2026 | Strategia swap, snapshot e recovery sospesa. Codice conservato. Gli entry point operativi rifiutano l’avvio. Preferita una copia indipendente, senza sostituzione preventiva. | Decisione corrente sull’esecuzione. Non è una prova Passenger né una pubblicazione. |
| 19 novembre 2026 | Pubblicazione su Namecheap congelata. Nessuna app, nessun cPanel, nessun DNS, nessuno staging sull’account, nessuna prova Passenger, nessun caricamento e nessuna installazione sul server. Via A resta sospesa. Lo sviluppo del prodotto continua. Il dossier tecnico si chiude solo dopo la valutazione delle attività locali indipendenti. | Decisione corrente sulla pubblicazione. Non è una verifica dell’account. Sezione 16. |

### 13.2 Assistenza Namecheap, 16 novembre 2026

Testo essenziale, senza cambiarne il significato. È una dichiarazione, non una misura di questo account.

1. Lo Shared Hosting supporta Node.js tramite Setup Node.js App. Versioni indicate allora: **20.20, 22.22 e 24.13**.
2. Phusion Passenger non supporta nativamente gli ES Modules così com’è. Suggerisce dynamic import oppure compilazione locale.
3. Passenger supporta Express 5 con `app.listen()`, ma sovrascrive porta e hostname.
4. Non usare una porta hardcoded. La porta è dell’ambiente di runtime.
5. L’Application Root può stare fuori da `public_html` ed essere associata alla radice del dominio.
6. I limiti di RAM, CPU e delle altre risorse dipendono dall’account e da CloudLinux LVE.
7. Setup Node.js App è disponibile sui piani Shared.
8. Le connessioni HTTPS in uscita, compresi gli endpoint Supabase, non sono garantite senza un test.
9. Sono presenti limiti di CPU, memoria, processi e connessioni.

Pagine lette il 16 novembre e non riaperte il 17 sera: [versioni software](https://www.namecheap.com/support/knowledgebase/article.aspx/129/22/what-version-of-the-software-is-used-on-our-servers/), [Setup Node.js App](https://www.namecheap.com/support/knowledgebase/article.aspx/10047/2182/how-to-work-with-nodejs-app/), [guida LVE](https://www.namecheap.com/support/knowledgebase/article.aspx/1127/103/a-handy-guide-to-resource-limits-or-what-is-lve/), [restrizioni](https://www.namecheap.com/support/knowledgebase/article.aspx/157/22/do-you-have-any-server-resource-restrictions/), [prezzi Shared maggio 2026](https://www.namecheap.com/support/knowledgebase/article.aspx/10780/22/shared-hosting-pricing-changes-may-2026/), [VPS](https://www.namecheap.com/hosting/vps/), [Passenger reverse port binding](https://www.phusionpassenger.com/docs/advanced_guides/in_depth/node/reverse_port_binding.html). La pagina Deploy React/Vite e l’AUP erano solo collegate dall’assistenza, non usate come prova di questo repository.

Sulla pagina versioni, per Stellar, Node pubblicato quel giorno: fino a 20.20, 22.22, 24.13, più le linee vecchie. LiteSpeed 6.2.2, cPanel 126, MariaDB 11.4.9. PostgreSQL del piano non è il database di TouringDiary. Git risulta «enabled» e, più sotto, «Git VCS» è fra ciò che lo Shared non supporta: contrasto non risolto.

Tabella LVE «Shared accounts» letta quella notte: Any Shared 50% CPU, 1 GB, 20 entry, 50 MB/s; Stellar Plus / Ultimate 50% CPU, 2 GB, 30 entry; Stellar Business 100% CPU, 2 GB, 40 entry. Il pannello di questo Stellar mostra già CPU 100% e RAM 1 GiB. Il guadagno di un piano superiore va chiesto al supporto prima di pagarlo.

Istantanea prezzi, 16 novembre, non ricontrollata: rinnovo Stellar 5,88 USD al mese o 55,88 l’anno; Plus 7,88 / 85,44; Business 11,88 / 128,88. VPS in quella pagina, ciclo annuale: piano da 1 core 1 GB a 46,56 USD la prima annualità; Pulsar 2 core 2 GB; Quasar 4 core 6 GB; Magnetar 8 core 12 GB. cPanel da Pulsar in poi nel testo letto, non incluso nel prezzo base. Un VPS non è un LVE: è una macchina con root, e Passenger non è obbligatorio. La Via A non impedisce quel passaggio, perché `server.mjs` è il programma e `app.js` è solo l’adattatore.

### 13.3 Perché la Via A e non la Via B

Motivo registrato il 16 novembre e accettato il 17. Il problema dichiarato da Namecheap è la classificazione del file che Passenger avvia, non il fatto che il server sia scritto in ESM. La Via A sposta solo quel file. La Via B riscrive banner, bootstrap e formato, e ha comunque bisogno dello stesso manifest senza `"type": "module"`.

Ostacoli già letti nel generatore, ancora veri stasera, se qualcuno avviasse la Via B: il banner è una sequenza di `import`; `staged.startsWith('import ')` rifiuta un output che non sia ESM; `server/production.ts` usa `await` a livello di modulo, illegale in un file che Node classifica CommonJS.

Phusion, la notte del 16, ha reso la Via A compatibile con il testo della guida: aspetta `listen` e non esige che sia sincrona. Resta ⚪ il timeout reale e il Passenger effettivo dell’account. La Via B si apre solo se quella prova fallisce.

### 13.4 Hash, dal 14 ottobre al 17 novembre

| Momento | Artefatto | Esito |
|---|---|---|
| 14 ottobre 2026, 19:27 UTC | `app.js` poi copiato in `app.js.backup-20261117` | Generato. 20 input. |
| 3 e 16 novembre | Quel file contro le sorgenti successive | 7 coincidenti, 13 diversi, 0 mancanti. I 13 avevano date di modifica posteriori al bundle. Non era un file mancante né un effetto dei CRLF. |
| 17 novembre, mattina | Nuova `app.js`, due build di seguito | Hash intero identico `3f932110…`. Timbro 29/29. Il generatore non ha una lista fissa di 20: hasha gli input del metafile fuori da `node_modules`. |
| 17 novembre, sera | Stessa `app.js`, ricalcolo | Ancora 29/29. |

Il timbro ferma un bundle vecchio rispetto alle sorgenti. Non è una firma contro chi altera il bundle, perché gli hash stanno dentro il bundle. È corretto mandare le sorgenti del timbro sul server finché il controllo è questo.

### 13.5 Dominio, prima e dopo la centralizzazione

Il 16 novembre i letterali erano sparsi: `og:url` già su `touringdiary-it.com` in `index.html`; canonical e JSON-LD su `https://www.touringdiary.com` in `seo.ts`; PDF, export ed etichetta con stringhe proprie su `touringdiary-it.com`; referral e condivisione sull’origine del browser, con fallback fisso solo per `blob:` / `null`.

Il 17 pomeriggio un solo modulo, `src/config/publicSite.ts`, è diventato il default. `index.html` non importa TypeScript: Vite sostituisce il segnaposto. Questa è la forma che stasera è nel working tree e in `dist/`. Non era nel documento come «proposta» da lasciare aperta: la proposta è stata applicata. Restano aperti solo i pannelli esterni e i redirect.

### 13.6 Ambiente privato

Conclusione del 16 novembre, ancora valida. L’app non ha un interruttore «bozza». `BrowserRouter` non ha un prefisso. Gli asset sono assoluti (`/assets/...`). Se l’Application URL è l’apex e il DNS punta già a questo account, avviare l’app rende il sito raggiungibile. `mod_userdir` non è una via documentata come disponibile. Un sottodominio tecnico scrive un record DNS: è una modifica DNS e non si fa senza una decisione sul nome. Directory Privacy contro il `.htaccess` di Passenger non è stata provata.

HTTPS: AutoSSL emette il certificato per il nome scelto dopo che quel nome risolve verso il server. Supabase, il browser e Stripe seguono l’origine del visitatore.

### 13.7 Registro degli aggiornamenti di questo file

| Data | Aggiornamento |
|---|---|
| 16 novembre 2026 | Prima stesura. Hash 7/13. Nessuna modifica applicativa. |
| 16 novembre 2026, sera | LVE, selettore, confronto Via A / Via B. Raccomandazione Via A. |
| 16 novembre 2026, notte | Causa del disallineamento. Pagine LVE, VPS, Phusion. |
| 16 novembre 2026 | Ambiente privato e portabilità del dominio. |
| 17 novembre 2026 | Via A accettata, non implementata. Bundle 29/29. Prova locale sulla porta 3199. |
| 17 novembre 2026, pomeriggio | Dominio centralizzato in `src/config/publicSite.ts`. |
| 17 novembre 2026, sera | Riscrittura operativa. Timbro ricalcolato 29/29. `dist/` delle 19:20 UTC letta. Via A ancora assente. Nessuna build, nessuno startup, nessun DNS, nessun cPanel, nessun commit. |
| 18 novembre 2026 | Via A nel generatore. Cartella `release/`. Prove locali del wrapper e di `npm start`. Due build con lo stesso hash. Passenger non provato. |
| 18 novembre 2026, seconda revisione | Pubblicazione in staging. Frontend obbligatorio. `node_modules` conservato se già allineato. Passenger ancora non provato. |
| 18 novembre 2026, snapshot | Marcatori di snapshot completo, sostituzione e commit. Uno snapshot incompleto non viene ripristinato. Passenger ancora non provato. |
| 18 novembre 2026, hash | Lo snapshot confronta SHA-256 e dimensione. Un commit incoerente non cancella la copia. La copia progressiva non è atomica per Passenger. |
| 19 novembre 2026 | Pubblicazione Namecheap congelata. Sezione 16 e distinzione delle tre fasi. Sezioni 1–15 invariate. Via A non riattivata. Nessuna verifica nuova sull’account. |

## 14. 18 novembre 2026 — Via A in locale

Implementazione e prove su questo computer. Nessun accesso a Namecheap, cPanel, DNS, Supabase o Stripe. Nessun commit. `server/createApp.ts`, `server/index.ts`, `server/production.ts`, `package.json` e `package-lock.json` di sviluppo non sono stati modificati.

### 14.1 Perché la cartella `release/`

Il `package.json` di sviluppo ha `"type": "module"`. Un `app.js` nella stessa cartella sarebbe ESM, anche se il testo usa `require`. Node sceglie il `package.json` più vicino. La build scrive quindi una radice applicativa autonoma:

| File | Ruolo |
|---|---|
| `release/app.js` | Wrapper CommonJS. Passenger deve avviare questo file. Il generatore ora termina prima dell’import se `server.mjs` manca o è vuoto. La copia già in `release/` non ha ancora quel controllo: la build non è stata rieseguita in questa revisione. |
| `release/server.mjs` | Bundle ESM. Contiene il timbro e l’unica `listen`. |
| `release/package.json` | Manifest di produzione. Nessun campo `type`. Dipendenze esatte dal lockfile: `@supabase/supabase-js` 2.99.2, `cors` 2.8.6, `dotenv` 17.3.1, `express` 5.2.1. |
| `release/server/` e `release/src/` | Copia delle 29 sorgenti del timbro, con gli stessi percorsi relativi. |
| `release/dist/` | Copia di `dist/`. Senza `dist/index.html` la build si interrompe e la release precedente resta. |
| `release/node_modules/` | Non è prodotto dal generatore. Il 18 novembre, per la prova, è stato creato con `npm install --prefix release --omit=dev --ignore-scripts --no-package-lock` (84 pacchetti). Il lockfile di sviluppo non è cambiato. |

Il bundle, alla valutazione, fa `process.chdir` sulla propria cartella. Sorgenti e `dist` sono risolti lì, non perché il processo sia partito dalla radice del repository. `require.resolve('express')` a partire da `release/app.js` ha restituito `release/node_modules/express`.

`npm start` importa `release/server.mjs` e non il wrapper. Prima dell’import carica il `.env` del repository, senza sovrascrivere variabili già presenti e senza copiarlo in `release/`. Se la lettura di quel file fallisce, l’avvio locale termina. Il wrapper non legge quel file: su Passenger le variabili arrivano dal pannello.

La pubblicazione prepara `release.staging`. Prima di toccare la release copia gli artefatti in `release.previous` e scrive `.snapshot-complete` solo se ogni file coincide per percorso, SHA-256 e dimensione, compresi i file vuoti. Un file mancante, aggiuntivo, illeggibile o con contenuto diverso rende lo snapshot non valido. Senza un marcatore integro il recupero non ripristina nulla e non cancella lo snapshot. Un `.publish-committed` vuoto, illeggibile, non regolare o presente insieme a `.publish-committed.writing` non autorizza né la cancellazione né il ripristino. Se esiste solo `.publish-committed.writing` e lo snapshot è completo, il recupero ripristina l’originale e solo dopo elimina il marcatore temporaneo. Se il ripristino non è verificabile, il marcatore e `release.previous` restano. Un rollback riuscito dentro la stessa pubblicazione rimuove quel marcatore solo dopo il confronto dello snapshot, così la build successiva non resta bloccata. `.replacing.writing` indica soltanto che la scrittura di quel marcatore si è interrotta: la sostituzione non è iniziata. Se lo snapshot è completo e la release coincide ancora, il recupero rimuove solo quel marcatore temporaneo e poi lo snapshot. Se la release non coincide, o il marcatore non è un file normale, snapshot e marcatori restano. Un recupero non cancella marcatori di un altro stato. I nomi degli artefatti sono controllati prima di ogni copia: percorsi assoluti, `..`, separatori, nomi riservati e duplicati sono rifiutati. `live`, `staging` e `previous` devono essere disgiunti anche quando un collegamento simbolico li fa coincidere. La sostituzione dei file inizia solo dopo il file `.replacing`. Il marcatore di commit viene scritto dopo la verifica della nuova release; solo allora si può rimuovere la copia precedente. Se il processo si interrompe mentre quella copia viene cancellata, al riavvio una release già verificata autorizza a finire la pulizia anche se lo snapshot non è più integro.

La copia in `replaceDirectory()` non è atomica. Durante la sostituzione la directory può contenere file di due generazioni. Su questo computer la rinomina di `release/` restituisce EPERM finché la cartella è aperta, quindi lo scambio di directory non è disponibile. Su hosting condiviso un processo Passenger già in memoria continua a servire i file che ha caricato: non c’è un punto, compatibile con l’avvio attuale (`app.js` che importa `server.mjs`), che gli impedisca di osservare quella finestra. Il limite resta documentato. Non è stato aggiunto un controllo nel wrapper per simularne la chiusura. Un riavvio del generatore, con snapshot completo e senza commit, riporta la release all’originale.

`node_modules` resta dov’è se le versioni dirette coincidono con il lockfile. Se non coincidono, l’installazione avviene nello staging prima della sostituzione. Il controllo non certifica ogni pacchetto transitivo. Un `.env` già in `release/` non viene copiato dal repository e non entra negli artefatti sostituiti.

`app.js.backup-20261117` è rimasto al suo posto, 68142 byte. L’`app.js` di radice, che era il vecchio bundle ESM, è stato rimosso dalla build riuscita. Non va ricreato a mano.

### 14.2 Prove eseguite

| Prova | Metodo | Esito |
|---|---|---|
| Build | `npm run build:server` | Exit 0. Timbro 29. Esterne: le quattro sopra. Frontend copiato. |
| Seconda build | stesso comando, subito dopo | SHA-256 identici. Wrapper `74d4461df85225b7f47ff9bb02ee6e3991d50d3ef39d770d9a3dd080b451ad5b`. Bundle `2bf8e34f7d20805e4cd3138389fce1186644281b3d107509aa407a8ff6fc9427`. |
| Timbro | SHA-256 sulle copie in `release/`, CRLF normalizzati | 29/29, 0 diversi, 0 mancanti. |
| Timbro negativo | Un a capo aggiunto a `release/server/routes/health.routes.ts`, poi `node release/app.js` | Exit 1, messaggio «obsoleto». File ripristinato. |
| Classificazione | `findPackageJSON` e `require` del `.mjs` | Manifest più vicino: `release/package.json`, senza `type`. `require('release/server.mjs')` fallisce con `ERR_REQUIRE_ASYNC_MODULE`. |
| Wrapper senza bundle | Copia del solo `app.js` in una cartella temporanea con un `package.json` senza `type` | Exit 1. Stderr: «avvio non riuscito» e modulo `server.mjs` assente. |
| Wrapper HTTP | `node release/app.js`, `PORT=3319`, variabili già nell’ambiente | Vedi tabella sotto. |
| Avvio locale | `node scripts/start-server.mjs`, `PORT=3321` | Stessi esiti. |
| Asset | `release/dist/index.html` confrontato con `dist/index.html` | Identici. `og:url` canonico. I quattro asset citati esistono. Non è la pagina di manutenzione. |
| Server TypeScript | `tsc -p tsconfig.server.json --noEmit` | Exit 0, 0 errori. |
| App TypeScript | `tsc -p tsconfig.app.json --noEmit` | Exit 2. 34 `TS2322`, 0 altri codici, nessuno su questi script. Errori preesistenti. |
| Biome | `biome check` sui due script | Exit 0. |

Le prove della tabella precedente restano quelle della prima implementazione. La revisione dello snapshot ha aggiunto script ripetibili e ha rieseguito la pubblicazione.

| Prova | Metodo | Esito |
|---|---|---|
| Due build dopo i marcatori | `node scripts/build-server.mjs` due volte | Exit 0 entrambe. Hash identici tra loro e identici alla coppia sopra. `release.staging` e `release.previous` assenti. Nessun `.env` in `release/`. Lockfile e backup invariati. `node_modules` riutilizzato. |
| Frontend assente | `dist/index.html` spostato, build, poi ripristinato | Exit 1. Messaggio: la release precedente non è stata sostituita. Hash della release invariati. |
| Scambio e recupero | `node scripts/td-via-a-swap-test.mjs` su directory temporanee, senza `npm` | Exit 0 in questa revisione. Confronto SHA-256 dell’albero intero. Nomi con `..`, riservati o duplicati, percorsi coincidenti o annidati e staging che è una junction: rifiutati prima di creare file esterni. Un `.replacing.writing` che non è un file, oppure insieme a un altro marcatore, non cancella nulla. |
| Reinstallazione | `node scripts/td-via-a-swap-test.mjs --install`, processo separato | Exit 0. `cors@2.8.6` in una directory temporanea. Lockfile del repository invariato. |
| Interruzione reale | Lo stesso script di protocollo invia `SIGKILL` al figlio, con timeout | Colta durante la copia dello snapshot, durante `.replacing.writing`, durante la sostituzione, durante `.publish-committed.writing` e durante la cancellazione di `previous`. `child.killed` vero. Dopo il kill su `.replacing.writing` la release originale è rimasta e una pubblicazione successiva è riuscita. I timeout di attesa hanno terminato il figlio e hanno restituito errore. |
| Pulizia interrotta | Stato preparato: release verificata e snapshot precedente già incompleto | Il recupero cancella solo il residuo e lascia i file della release verificata. Non è un `SIGKILL` durante `rm`. |
| Runtime | `node scripts/td-via-a-runtime-test.mjs` | Exit 0. Timbro obsoleto, sorgente mancante, bundle vuoto e bundle che lancia un errore passano da `app.js` nella copia. Fingerprint distinti per file assente, file normale, junction valida, junction senza destinazione e percorso con carattere NUL. La junction verso `release/node_modules` è stata rimossa senza toccare la destinazione. La copia temporanea non c’era più. |
| Directory diversa | `node scripts/td-via-a-cwd-test.mjs` | Exit 0. Esito valido solo con status 1, senza segnale e senza errore di spawn: configurazione mancante. Nessun falso «obsoleto». |
| HTTP | `powershell -File scripts/td-via-a-http.ps1`, porta 3417 | Timbro allineato senza hash letterale. Status 200, 200, 200, 404, 404, 403. Processo terminato. |
| Biome sui file di questa revisione | `biome check` su `build-server.mjs`, `td-via-a-swap-test.mjs` e `td-via-a-runtime-test.mjs` | Exit 0. La build della release non è stata rieseguita. |

Non è stata rieseguita la suite del diario o dell’export: non dipende da questo avvio. `npm run check` non è stato rieseguito.

| Richiesta | Wrapper | `npm start` |
|---|---|---|
| `GET /api/health` | 200, `{"status":"ok"}` | 200, stesso corpo |
| `GET /` | 200, HTML dell’applicazione | 200, stesso |
| `GET /viaggio/prova` | 200, stesso HTML di `/` | 200, stesso |
| `GET /api/questa-rotta-non-esiste` | 404 JSON | 404 JSON |
| `GET /assets/file-che-non-esiste.js` | 404, corpo vuoto | 404, corpo vuoto |
| `GET /assets/index-D3vUK7Kj.js` | 200 | 200 |
| `POST /api/dev/login` | 403, «Endpoint non disponibile in produzione.» | 403, stesso testo |

Nessuna scrittura verso Supabase. I processi sono stati terminati. `readListenPort` non è stato modificato. Non c’è una seconda `listen` nel wrapper.

### 14.3 Che cosa non è dimostrato

Il Passenger di Namecheap non ha eseguito questo wrapper. Il timeout di spawn e il valore di `PORT` restano sconosciuti. Una `listen` riuscita su Windows non chiude quei punti. La Prova A descritta in sezione 12 non è stata creata né caricata.

---

## 15. 19 novembre 2026 — strategia swap sospesa

**DECISIONE.** La pubblicazione Via A basata su swap, snapshot e recovery è sospesa e non è autorizzata all’esecuzione operativa.

La scelta è una copia indipendente di TouringDiary. Quella copia non deve sostituire in anticipo contenuti già presenti. Lo swap prepara `release.staging`, sposta o sostituisce file in `release/` e può cancellare `release.previous` dopo una verifica. È una sostituzione della cartella esistente, non una copia affiancata. Per questo l’avvio operativo è stato chiuso. Il lavoro tecnico resta nel codice, disponibile per una rivalutazione.

Conservare il codice non autorizza a eseguirlo. Il blocco degli entry point non rende la strategia sicura, pronta per Namecheap o adatta a Passenger.

### 15.1 File conservati

| File | Ruolo | Dipendenze |
|---|---|---|
| `scripts/build-server.mjs` | Entry point del generatore. Contiene build, wrapper, snapshot, swap, recovery e installazione runtime. | Eseguito da `npm run build:server`, che nel `package.json` resta `node scripts/build-server.mjs`. Non importa la suite. |
| `scripts/td-via-a-swap-test.mjs` | Entry point della suite, comprese le modalità figlio `--plant-final`, `--snapshot-child`, `--replace-child`, `--cleanup-child` e `--install`. | Importa `build-server.mjs` e gli otto moduli sotto `scripts/td-via-a-swap/`. Nessuno script di `package.json` lo nomina. |
| `scripts/td-via-a-swap/helpers.mjs` | Temp, processi, confronti di albero, attese, `runInstall`. | Importa `decideRuntimeModules`, `installRuntimeDependencies`, `wrapperSource`. |
| `scripts/td-via-a-swap/markers.mjs` | Prove di identità e proprietà dei marcatori. | Importa `abandonOwnedSnapshot`, `createSnapshot`, `recoverInterruptedPublish`, `swapRelease`. |
| `scripts/td-via-a-swap/modules.mjs` | Prove del ciclo `node_modules` e di `.modules-aside`. | Importa `createSnapshot`, `recoverInterruptedPublish`, `swapRelease`. |
| `scripts/td-via-a-swap/paths.mjs` | Prove di percorsi, nomi, junction e componenti intermedi. | Importa `createSnapshot`, `decideRuntimeModules`, `pathInside`, `recoverInterruptedPublish`, `swapRelease`. |
| `scripts/td-via-a-swap/processes.mjs` | Prove di interruzione, classificazione della pulizia e processi figli. | Importa `recoverInterruptedPublish`, `swapRelease`. |
| `scripts/td-via-a-swap/directories.mjs` | Prove delle directory vuote e dello snapshot. | Importa `createSnapshot`, `recoverInterruptedPublish`, `swapRelease`. |
| `scripts/td-via-a-swap/publish.mjs` | Prove di pubblicazione completata. | Importa `swapRelease`. |
| `scripts/td-via-a-swap/recover.mjs` | Prove di recupero, anomalie e conflitti. | Importa `createSnapshot`, `recoverInterruptedPublish`, `swapRelease`, `wrapperSource`. |

I moduli di supporto si possono importare per leggerli e per una futura rivalutazione. Non vanno usati per riavviare la strategia di propria iniziativa. L’import, da solo, non lancia la suite.

### 15.2 Accorgimenti conservati

Restano nel sorgente, senza essere stati riscritti:

- wrapper CommonJS senza `listen`, bundle ESM con una sola `listen`, manifest di produzione senza `"type"`;
- timbro SHA-256 delle sorgenti, rifiuto di Vite, versioni dirette lette dal lockfile;
- protezione di `app.js.backup-20261117` e rifiuto di cancellarlo;
- radici `release`, `release.staging` e `release.previous` disgiunte, anche se un collegamento le fa coincidere;
- rifiuto dei collegamenti, compresi i componenti intermedi del percorso;
- snapshot con percorso, SHA-256, dimensione e directory, directory vuote comprese;
- identità di pubblicazione sui marcatori `.snapshot-complete`, `.replacing` e `.publish-committed`;
- `.modules-aside` per dimostrare la proprietà del vecchio `node_modules` prima di una cancellazione;
- copia progressiva dichiarata non atomica in `replaceDirectory()`.

`process.chdir` del generatore è stato spostato dentro `buildServer()`, prima di esbuild. Caricare il modulo non cambia più la directory di lavoro. Se la build fosse di nuovo autorizzata, il cambio di directory avverrebbe ancora prima della compilazione.

### 15.3 Entry point bloccati

Il blocco è nel codice, non solo nel commento in testa al file.

`node scripts/build-server.mjs` e `npm run build:server` sono lo stesso ingresso: lo script npm è rimasto `node scripts/build-server.mjs`. Se `process.argv[1]` è questo file, `operationalExecutionAuthorized()` restituisce `false`. Il processo scrive su stderr che la strategia è sospesa, imposta il codice di uscita 1 e non chiama `buildServer()`. Non parte quindi recupero, staging, installazione, swap o cancellazione.

`node scripts/td-via-a-swap-test.mjs` segue la stessa regola. `runSwapSuite()` contiene la suite e le modalità figlio, e non viene chiamata. Non crea la directory temporanea, non lancia processi e non esegue `--install`.

In entrambi i file il rifiuto usa `process.exitCode`. Non c’è un `process.exit()` al livello del modulo. Le funzioni esportate restano importabili.

### 15.4 File esaminati e lasciati com’erano

`scripts/start-server.mjs` avvia `release/server.mjs` già presente. Carica il `.env` del repository e non chiama il generatore, lo swap o il recovery. `npm start` resta disponibile. Se il bundle manca, il messaggio nomina ancora `npm run build:server`: quel comando ora termina senza pubblicare.

`scripts/td-via-a-runtime-test.mjs` importa solo `wrapperSource`. Non chiama `buildServer`, `swapRelease`, `createSnapshot`, `recoverInterruptedPublish` né `installRuntimeDependencies`. Non è un entry point della strategia sospesa ed è stato lasciato invariato. Se qualcuno lo esegue, lavora su una copia temporanea della release e può avviare quella copia: è una prova di runtime, distinta dallo swap.

### 15.5 Invocazioni che il blocco non chiude

Il rifiuto copre l’esecuzione diretta dei due entry point. Restano possibili chiamate esplicite alle funzioni già esportate, in particolare `swapRelease`, `recoverInterruptedPublish`, `createSnapshot`, `installRuntimeDependencies` e `abandonOwnedSnapshot`, e alle funzioni `run*` dei moduli di supporto, compresa `runInstall`. L’import di per sé non le esegue. `operationalExecutionAuthorized()` è il punto unico da cambiare, in ciascun entry point, per tornare a chiamare `buildServer()` o `runSwapSuite()`.

Gli altri script di `package.json` non nominano questi file. `npm run build`, `npm start`, `npm run dev` e `npm run dev:server` restano quelli già definiti.

### 15.6 Prima di una eventuale riattivazione

Il blocco non sostituisce le verifiche. Prima di autorizzare di nuovo l’esecuzione servono tutte le condizioni seguenti, con esito registrato in questo documento:

1. Review architetturale e logica completa di tutti i moduli elencati in 15.1.
2. Verifica delle operazioni di creazione, scrittura, sostituzione, spostamento e cancellazione.
3. Verifica dei confini dei percorsi autorizzati e della protezione delle directory esterne.
4. Verifica dell’integrità degli snapshot e dell’identità dei marker.
5. Verifica di rollback e recovery dopo interruzioni e crash.
6. Verifica della gestione di `node_modules` e delle dipendenze transitive. Il controllo attuale certifica solo le versioni dirette.
7. Verifica della copia progressiva e della sua non atomicità, compreso l’`EPERM` osservato sulla rinomina di `release/`.
8. Verifica di CommonJS, ESM, Passenger e della versione Node supportata sull’account.
9. Verifica dei limiti effettivi di Namecheap. Passenger su questo piano non è stato provato.
10. Esecuzione della suite in un ambiente isolato, dopo un’autorizzazione specifica. Fino a quel momento la suite non va avviata.
11. Verifica di tutti i comandi che potrebbero avviare la strategia, compresi `npm run build:server`, `node scripts/build-server.mjs` e `node scripts/td-via-a-swap-test.mjs`.
12. Confronto scritto con la copia indipendente e motivazione della eventuale maggiore complessità dello swap.

Solo dopo questi punti si può valutare di far restituire `true` a `operationalExecutionAuthorized()`. Fino ad allora la strategia resta sospesa.

---

## 16. 19 novembre 2026 — pubblicazione su Namecheap congelata

**DECISIONE.** La pubblicazione di TouringDiary su Namecheap è congelata.

Questa sezione non modifica la sezione 15 e non riscrive i fatti delle sezioni 1–14. Non è una verifica nuova. Passenger, il selettore Node dell’account, i limiti effettivi, il DNS, Supabase cloud e Stripe restano non provati dove le sezioni precedenti li lasciano aperti.

- Non si procede con la creazione dell’app Node sul piano, con configurazioni cPanel, DNS, staging sull’account, prove Passenger, caricamenti, installazioni sul server o pubblicazione.
- La strategia Via A resta sospesa e non autorizzata. Generatore, swap, snapshot, recovery e suite operativa non si eseguono. Il codice e gli artefatti già presenti nel repository si conservano. Conservarli non autorizza a riattivare le procedure sospese e non rende la Via A pronta per Namecheap o per Passenger.
- Lo sviluppo ordinario di TouringDiary continua. Non è subordinato al completamento delle attività di hosting.
- Prima di congelare definitivamente anche il dossier tecnico, si valuta se esistano attività locali ancora pendenti, completabili in sicurezza, e utili anche se la pubblicazione futura usasse un altro percorso. Quella valutazione non comprende l’account Namecheap e non riattiva la Via A.
- Quando TouringDiary sarà più vicino alla pubblicazione, questo dossier si riapre. Si rivalutano l’architettura di hosting, la Via A e le eventuali alternative. Le decisioni tecniche registrate fino a qui non si considerano irrevocabili in quella fase. Si verificano di nuovo le condizioni tecniche e le informazioni del provider, sullo stato reale del progetto e dell’account in quel momento.

Il percorso della sezione 12 resta il piano scritto prima di questo congelamento. I passi 2–5 di quella sezione non sono l’azione corrente e non vanno eseguiti finché la pubblicazione è congelata. Non sono stati eseguiti e non diventano punti risolti.

Le condizioni della sezione 15.6 restano il requisito di una eventuale riattivazione della strategia sospesa. Questa decisione non ne soddisfa nessuna e non ne avvia alcuna.

### 16.1 Tre fasi

**FASE ATTUALE — Sviluppo del prodotto**

- Continuare lo sviluppo ordinario di TouringDiary.
- Esaminare gli eventuali punti ancora aperti di questo documento per individuare attività locali indipendenti dall’hosting. Un punto esterno resta esterno: non lo si chiude dal repository e non lo si segna come risolto.
- Non eseguire attività che comportino pubblicazione, accesso operativo all’account Namecheap o riattivazione della Via A.

**FASE DI CONGELAMENTO — Hosting**

- Una volta valutati gli eventuali interventi locali utili, congelare questo dossier.
- Conservare documentazione, codice e stato delle verifiche già registrate.
- Non continuare la manutenzione preventiva sull’hosting senza una necessità concreta.

**FASE FUTURA — Preparazione alla pubblicazione**

- Riprendere questo documento quando la pubblicazione sarà effettivamente vicina.
- Rivalutare Via A e le eventuali alternative, senza considerare irrevocabili le decisioni tecniche attuali.
- Ricontrollare compatibilità Passenger, Node, limiti Namecheap, sicurezza, dominio, Supabase, Stripe e gli altri punti ancora aperti.
- Definire il percorso di pubblicazione sulla base dello stato reale del progetto e dell’account in quel momento.

### 16.2 Quando riaprire

Si riapre questo file solo quando la pubblicazione è un lavoro effettivo e vicino, oppure quando un fatto nuovo dell’account o del provider rende necessario correggere un dato già scritto. Fino ad allora una sessione di sviluppo del prodotto non riprende cPanel, DNS, Passenger, caricamenti o la Via A. La riapertura parte dalla fotografia in testa e da questa sezione, poi rilegge le sezioni 12 e 15 prima di qualsiasi comando.

---
