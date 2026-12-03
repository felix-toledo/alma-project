# Pendiente maestro — hasta el 28/12/2026

Hoy: sábado 28/11. Tenemos 4 semanas. Vamos **de a un punto**: lo elegís, lo cerramos (test que falla → arreglo → gates verdes → lo probás vos) y recién ahí pasamos al siguiente.

- **fix** = `/fix` (test rojo + arreglo mínimo, sin spec) · **spec** = feature con spec en `.specify/specs/` (preguntas → `ready` → plan → tareas → código → verificación) · **cierre** = docs, auditorías y pruebas a mano de specs ya construidas.
- 👤 = lo hacés vos (probar en el teléfono, responder preguntas, marcar `ready`). Sin eso, el punto se traba.
- Las 11 specs nuevas están en `draft` con **131 preguntas abiertas** en total. El 30/11 se sumaron 049, 050 y 051 (42 preguntas más) y 4 nuevas en la 041. Cada spec tiene su §8 con la recomendación por defecto: muchas se contestan con un "dale con lo recomendado".

---

## Semana 1 (29/11 – 05/12): que todo lo que ya existe ande

- [x] **F1. Telegram: el botón "Permitir" no anda** — fix S → [detalle](#f1-telegram-el-botón-permitir-no-anda)
- [x] **F2. Relay: anda solo la primera vez** (3 causas) — fix M → [detalle](#f2-relay-anda-solo-la-primera-vez)
- [x] **F3. Sueño: no corre nunca** (tabla de modelos vacía, tarjeta engañosa) — fix S → [detalle](#f3-sueño-no-corre-nunca)
- [x] **F4. Buscador: detectar bien el bloqueo + DuckDuckGo lite + pausa de 30 min** — fix S → [detalle](#f4-buscador-bloqueo-anti-bot)
- [ ] **F5. PWA: adjuntos** — fix S–M, 👤 primero contame qué ves → [detalle](#f5-pwa-adjuntos)
- [ ] **Cierre 028**: gates + leer el diff de docs + `implemented` (el CHECKLIST-028 ya está casi todo tildado).
- [x] 👤 Sueño probado de verdad (28/11: 4 recuerdos nuevos, diario en `Alma/Dreams/`). Queda decidir si viene prendido por defecto (BR-1).
- [x] **Saludo según la hora y variado** (hecho 28/11: 4 variantes por franja —mañana, tarde, noche— en es/en, rota por día; la franja se decide al escribir el saludo, no al abrirlo; el modelo ya no abre con saludo propio; tests en `dream-rules` y `dream-service`).: buenos días / buenas tardes / buenas noches, con varias frases distintas (no siempre la misma). Hoy lo arma el prompt del saludo del sueño (033); chico, se puede hacer ya como `/fix`-chico o dentro de la 035 (Q4, saludo armado por código). Pedido de Felix.
- [ ] **Notificaciones (a futuro, 035)**: aviso al celular por el relay, Telegram para hallazgos notables, WhatsApp si es fácil (035 Q24/Q26). Por ahora solo Recuerdos y `/sueños` (diario) funcionan y alcanzan.
- [ ] 👤 Revisar `Recuerdos.md`: el sueño guardó el mail de tu novia y los specs de la PC, y escribió en inglés (idioma de la app).
- [x] 👤 Probar F1 y F2 (probados por Felix, funcionan).
- [ ] 👤 Probar F5 en el teléfono.
- [x] **Candado del caché del SW**: `tests/remote-client-cache-lock.test.ts` guarda un hash de `src/remote-client` junto al nombre del caché; si cambia la app del celular el test falla y manda a subir `SHELL` en `sw.js` y actualizar el candado (visto rojo y verde). Mira también `shared/attach` y `shared/remote`.
- [ ] Commitear F1 y F2 (sin commitear): `fix(telegram)` y `fix(remote)`, sin Co-Authored-By.
- [ ] 👤 Responder las preguntas de **040** (7) y **045** (4) para tenerlas `ready` el lunes 7.
- [ ] 👤 Marcar **032** como `ready` si te sigue cerrando (no tiene preguntas abiertas).
- [x] **F6. MCP: los tokens de los conectores se guardan sin cifrar** — fix S → [detalle](#f6-mcp-tokens-sin-cifrar) · va antes de cargar Monday o Calendar
- [ ] 👤 **Monday ya, sin código** (después de F6): Ajustes → Conectores MCP → «Remoto (HTTPS)», URL `https://mcp.monday.com/mcp`, header `Authorization: Bearer <token>` (monday → Developers → My access tokens). Ojo: cada llamada cuenta contra el límite diario de la API de monday.
- [ ] 👤 **Google Calendar ya, sin código** (después de F6, parche hasta la 050): MCP local [nspady/google-calendar-mcp](https://github.com/nspady/google-calendar-mcp) (varias cuentas de Google, lee y escribe). Una sola vez: proyecto en Google Cloud → cliente OAuth tipo **«Desktop app»** → bajar el JSON → servidor stdio con `GOOGLE_OAUTH_CREDENTIALS=<ruta del JSON>`; la primera vez abre el navegador. Sus eventos no llegan al saludo ni a las iniciativas (eso es la 050).

## Semana 2 (06/12 – 12/12): lo chico que se nota todos los días

- [~] **040 Esconder las herramientas en el chat** — construido el 28/11 (`pnpm run check` verde): interruptor en Ajustes → General → Chat, línea resumen por mensaje. 👤 Falta la prueba a mano (T12 de `tasks.md`) y poner la spec en `implemented`
- [~] **045 Botón "Instalar app" en la PWA** — spec `ready`, construido el 28/11 (botón, captura del evento, íconos PNG, `alma-shell-v14`). 👤 Falta: probar en un celular real (T10; riesgo: Chrome pide `start_url` y el manifest no lo tiene a propósito, plan B en `tasks.md`) y el redeploy del relay (T13)
- [~] **044 Proveedores de búsqueda** — construido el 28/11 (`pnpm run check` verde): Tavily → Exa → Brave (opcional) → motores sin clave, tarjeta «Búsqueda web» en Ajustes, tope mensual para la búsqueda nativa paga. Quedó afuera la búsqueda nativa de Vercel (`[gap]`, sin dependencia nueva). 👤 Falta probar con claves reales (T26 y T30). **Decidir:** Exa usa las consultas para entrenar (lo dice su política; está en PRIVACY.md y R-18): ¿lo dejamos?
- [ ] **039 Huella al abrir la app del celular + duración** — spec M (10 preguntas) · después de F2 · toca seguridad
- [ ] **Cierres de docs/i18n**: 030 (T47–T50), 031 (T56–T61, T64), 038 (T21–T25, T33, T35)
- [ ] 👤 Responder las preguntas de **044** y **039** al arrancar la semana; las de **035** y **041** para el viernes.

## Semana 3 (13/12 – 19/12): lo grande que pediste

- [ ] **035 Alma proactiva (iniciativas)** — spec L, `ready` con las 27 preguntas decididas (seguimientos, hallazgos por Telegram, mail cada 3 h, tope diario por uso). Plan y tareas escritos (28/11: 67 tareas en 10 tramos; el tramo S3 arregla las mañanas mudas; 15 puntos abiertos para vos en `plan.md` §12) · F3 hecha; los seguimientos web necesitan F4 · la 042 debe preguntar por el mail
  - [x] 035 tramos S1 (parte pura), S2 (motor, aviso en el escritorio, tarjeta de Ajustes) y S3 (saludo armado por código sin sueño) construidos el 28/11, `pnpm run check` verde, interruptor apagado por defecto. S5 (seguimientos: tool `follow_up`, revisión barata cada 5 min, juicio con modelo solo si hay cambio, termina sola, lista y cancelar en Ajustes) construido, `check` verde. S4 (heartbeat: pasada sin herramientas, tope diario compartido con los seguimientos) y S6 (botones de feedback en Telegram, hallazgos notables del sueño y del heartbeat con tope) construidos, `check` verde. S7 (aprobaciones sin vos por Telegram, vencen a las 24 h), S9 (mail cada 3 h, apagado por defecto), S8 solo el aviso al celular (`alma-shell-v15`) y el cierre S10 (docs, notas «Amended by 035») construidos el 28/11. Bloqueados por vos: T58/T59 (O-2 modo No molestar de Windows, O-3 bloqueo/inactividad).
  - [ ] 👤 **BLOQUEA EL VERDE:** `pnpm run check` falla en 2 tests (`remote-relay-contract` AC-2.3 y `verify-031-gates` AC-9.4) porque el aviso al celular editó 3 archivos de la capa protegida de 027 (`channels/remote/channel.ts`, `channels/remote/push.ts`, `shared/remote/push.ts`; +19 −2 líneas). El sistema de permisos no dejó recalcular los hashes, y es capa de seguridad: 👤 mirá ese diff, y si está bien recalculá el sha256 de esos 3 archivos (CRLF→LF) en `tests/support/remote-protected.json`.
  - [ ] 👤 Probar la 035 a mano con el interruptor «Que Alma tome la iniciativa» (Ajustes → General → Iniciativas): rutina que termina, saludo sin sueño al desbloquear, seguimiento de un mail, aprobación por Telegram, push al celular. La lista de qué ver está en el reporte de S7–S10; los pasos del dueño, al final de `tasks.md` de la 035.
  - [ ] 👤 La 042 (onboarding) tiene que ofrecer el interruptor y preguntar por el mail (`initiatives.sources.mail`). 👤 Confirmar O-6: `follow_up` con `ToolRisk` `memory`. 👤 Probar a mano S2/S3 y confirmar los puntos O-2, O-8, O-9 y O-11 de `plan.md` §12.
- [ ] **041 Alma cambia ajustes desde el chat** — spec M–L (13 preguntas; Q10–Q13 nuevas del 30/11, Q13 propone separar el tramo MCP en su propia spec para que no lo traben las demás) · ojo: hoy main aplica los cambios de ajustes que vienen del coordinador sin confirmación nativa y casi sin validar (`src/main/index.ts` ~360); la 041 arma un camino con guardas
  - [ ] **Primer tramo de la 041: Alma conecta MCPs sola** (pedido 30/11): busca el servidor en la web, te muestra la configuración en una tarjeta (`publish`, siempre pregunta), diálogo nativo si es un programa local, y si el servidor pide login abre el navegador (eso es la 051). Necesita F6.
- [ ] 👤 Responder las preguntas de **042** (9) y **043** (18).

## Semana 4 (20/12 – 28/12): primer uso, canales y cierre

- [ ] **042 Onboarding de primera vez** — spec M (9 preguntas) · diseño en vivo con vos
- [ ] **043 Contactos y confianza en WhatsApp/Telegram** — spec L (18 preguntas). Si no entra entera: primera mitad = identificar al dueño + desconocidos sin respuesta automática + ritmo anti-bloqueo + texto externo como dato; la segunda mitad (contactos de confianza con agente propio) queda para después.
- [ ] 👤 Pruebas a mano pendientes: 027 (T33 y tus tareas), 031 (T65), 030, 033 (T45: una noche real), 038 (T20, T34).
- [ ] `pnpm run check` verde y repaso final de `docs/security/`.

## Pedido 30/11: conectores, mails y calendario (lo querés todo)

Orden propuesto: F6 → 041 tramo MCP → 051 → 049 → 050. 👤 Decidir en qué semana entra cada una: el mes ya está lleno, algo de arriba tiene que bajar (ver **Realismo**).

- [ ] **051 Login de conectores MCP (OAuth) y secretos cifrados** — spec M (draft, 11 preguntas; mirá primero la Q3: la dirección de vuelta del login decide si sirve traer tu propia app OAuth). Que un MCP remoto como el de monday pida login en el navegador en vez de pegar un token; tokens cifrados y renovados solos; estado «hay que iniciar sesión» en Ajustes. El SDK instalado (1.32.1) ya trae el `authProvider` de OAuth. Ojo monday: el registro dinámico de clientes pide que un admin de la cuenta lo apruebe (con token personal no).
- [ ] **049 Varias cuentas de mail** — spec S–M (draft, 13 preguntas). Lista de cuentas en Ajustes (cada una con su contraseña cifrada), `email_search`/`email_read`/`email_send` con cuenta opcional, la fuente de mail de la 035 sobre todas, migrar la cuenta actual sin volver a cargarla. Las casillas de las empresas no cambian.
- [ ] **050 Google Calendar, todos los calendarios** — spec M (draft, 18 preguntas; la parte con login de Google depende de la 051). Q1 decide el camino: solo lectura con la dirección iCal secreta de cada calendario (sin OAuth) o la API de Google con login (leer y crear eventos, varias cuentas; comparte el login de la 051). Los eventos del día llegarían al saludo (033) y a las iniciativas (035).
- [ ] 👤 Responder las preguntas de **049** (13), **050** (18) y **051** (11), y las 4 nuevas de la 041. Todas traen recomendación: «dale con lo recomendado» sirve.

## Para después del 28/12 (no entra en el mes)

- [ ] **046 Controles multimedia y Spotify** (13 preguntas; Q1: ¿tenés Premium?). Si sobra un día, el paso 1 (controles de Windows) es chico.
- [ ] **047 Voz por Home Assistant** (14 preguntas).
- [ ] **048 Alma en un servidor / VPS** (14 preguntas, baja prioridad).
- [ ] **036/037 Navegador propio de Alma** — specs escritas el 03/12 (draft, sin plan ni tareas hasta que las preguntas estén contestadas). **036** (lee: abrir, leer, captura, scroll; ventana que mirás con Stop; navegador limpio por tarea; bancos, salud y mail bloqueados; las rutinas pueden leer sin sesión): 13 preguntas. **037** (clic, tipear, formularios, login guardado; enviar siempre pregunta; Alma nunca tipea contraseñas): 11 preguntas, depende de la 036. Todas traen recomendación: «dale con lo recomendado» sirve. Recomendación de arquitectura: navegador propio dentro de Alma (ADR 0026, propuesta), el preset de Chrome sigue como extra. 👤 Contestar la Q1 de la 036 (qué motor) y la Q1 de la 037 (clase de aprobación `browse`). Después de eso vienen el plan y las tareas; sigue en esta sección («Para después del 28/12»).
- [ ] **029**: `edit_company` (bloqueado por G-1) y el encabezado del brief (G-2).
- [ ] **001 Empaquetado y release** (draft) — 👤 **decidir:** ¿el 28/12 tiene que haber un instalador? Si sí, sube a la semana 4 y algo de arriba baja. R-01 (dependencias) sigue bloqueando el release.

**Realismo:** las semanas 3 y 4 están cargadas. Si algo se atrasa, lo primero que baja es la segunda mitad de 043, después 042 queda en una versión mínima.

---

## Detalle de los fixes

> **Cadena de deploy de la PWA (checklist fijo para todo cambio en la app del celular):** `pnpm run build:remote` → subir el nombre del caché en `src/remote-client/public/sw.js` (hoy `alma-shell-v13`; `tests/remote-client-cache-lock.test.ts` falla si cambia la app y no se actualiza el candado) → 👤 deploy del relay (`pnpm dlx wrangler@4.158.0 deploy --config relay/wrangler.toml`, elegir `esbuild` y `workerd`) → abrir la app dos veces en el celular. El relay sirve su propia copia de `out/remote`.

### F1. Telegram: el botón "Permitir" no anda

- [x] Test rojo que pase por el despacho real de grammY (texto → pide permiso → toque en "Permitir" → la aprobación se resuelve).
- [x] Arreglo: los manejadores de texto, voz y foto lanzan la corrida y devuelven enseguida (con `.catch` para no tirar el proceso).

**Causa.** grammY procesa los mensajes de a uno (`node_modules/grammy/out/bot.js:192`). `onText` (`src/coordinator/channels/telegram.ts:137`) espera a que termine la corrida; la corrida espera tu aprobación; tu toque queda en la cola detrás del mensaje que lo espera. Solo falla con lo que arrancás desde Telegram. Los tests actuales llaman `onCallback` directo y no lo ven.

### F2. Relay: anda solo la primera vez

- [x] **A.** El código de emparejamiento usado queda en la URL de la app instalada (el manifest no tiene `start_url`, a propósito). `src/remote-client/App.tsx:36` ve `#p=` y empareja de nuevo sin mirar que ya hay un celular guardado → "ese código ya no sirve", y suma un intento fallido por apertura (a los 3, bloqueo de 5 min). Arreglo: si hay dispositivo guardado y el fragmento es el mismo con el que se emparejó (guardamos su hash, no el secreto), limpiar el hash y entrar normal.
- [x] **B.** Reiniciar Alma borra el celular: los tokens de la PC viven solo en memoria; tras el reinicio la PC dice "no te conozco" y el teléfono lo toma como revocado y borra su clave. Arreglo: ante un 401 con token, pedir uno nuevo firmando; borrar solo si la firma misma es rechazada.
- [x] **C.** Si el relay pierde el handshake (reinicio/reconexión), responde 410 y el teléfono también lo toma como revocado. Arreglo: reintentar el handshake una vez.
- [x] Tests rojos: uno por causa (`tests/remote-client.test.ts`, `tests/remote-client-relay.test.ts`).
- [x] 👤 Probado por Felix. Después de su prueba se agregó a la pantalla de emparejar un botón "Reintentar" y un corte local a los 180 s + 30 s.

### F3. Sueño: no corre nunca

- [x] La tabla de modelos baratos estaba vacía (`src/shared/dream/model.ts:20`, T5 de la 033). Cargar la fila de Meta `muse-spark-1.3` (precio ya en el repo) + test sobre la tabla que se envía de verdad.
- [x] La tarjeta de Ajustes decía "no hay key cargada" aunque tengas keys: mensaje propio.
- [x] Auditar por qué no soñó: ya se guarda y se muestra el motivo del último fallo (sin clave, sin bóveda, sin conexión…); la causa de la noche muda era la tabla vacía (`no-key`). Nada más que agregar.
- [x] Corrió el 28/11 a las 19:46Z (necesitó 3 arreglos: `reasoning_effort` de Meta, regla de citas del prompt, límite del saludo 600→2000) y deja el motivo del fallo en la auditoría.
- [ ] 👤 ¿Prendido por defecto para usuarios nuevos? (BR-1, decisión tuya).

### F4. Buscador: bloqueo anti-bot

Hoy `src/coordinator/tools/web.ts` solo usa DuckDuckGo html, sin plan B, y no detecta el bloqueo por HTTP 202.

- [x] Detectar el bloqueo (202, `anomaly.js`, 403, 429, captcha), DuckDuckGo lite como segundo motor, Bing como tercero (gratis, sin key; Mojeek pide captcha), pausa de 30 min por motor. Probado contra las páginas reales. Tests en `tests/web.test.ts`, docs y PRIVACY actualizados.
- [ ] Lo de las keys (Brave/Tavily) es la spec 044.

### F5. PWA: adjuntos

"Enviar archivos" está prendido en tu PC; toda la cadena está conectada; nunca se probó en un teléfono real (T65 de la 031). Candidatos:

- [ ] Aviso de proveedor sin aceptar (`notice-needed`): el celular no puede aceptarlo.
- [x] Tamaño en el relay: descartado, el relay admite 4 MiB por mensaje (`relay-limits.ts`) y 1,25 MB entran.
- [x] Fotos sin extensión o `.heic` en Android: ahora, si el navegador dice que es imagen, se reencoda a JPG en vez de rechazarla (test en `attach-phone-rules`). **Cambió la app del celular: SW `alma-shell-v13`, `build:remote` hecho; 👤 falta el deploy del relay y abrir la app dos veces.**
- [ ] 👤 Contame: ¿botón gris? ¿error al elegir la foto? ¿cuál? ¿relay o Tailscale? ¿cámara o galería?

### F6. MCP: tokens sin cifrar

Los `headers` (servidores remotos) y el `env` (programas locales) de los conectores MCP se guardan en texto plano en `settings.json`: `src/main/settings.ts` (~187-198) cifra solo las claves de `providers`. Ahí es justo donde van los tokens (monday, Google). Choca con la regla «secretos solo cifrados» del CLAUDE.md.

- [x] Test rojo: guardar un servidor con header `Authorization` y verificar que en disco no aparece el valor.
- [x] Arreglo: cifrar con `safeStorage` los valores de `headers` y `env` al guardar, descifrar al leer, migrar los que ya están en texto plano, enmascararlos en la ventana (con un «dejar como está» al editar).
- [x] `docs/security/` en el mismo cambio (R-12, CONTROLS). La 051 da por cumplidos estos criterios si F6 entra antes.

---

## Investigaciones (resumen; el detalle está en cada spec)

- **Spotify (046):** la API controla la reproducción y elige el dispositivo (PC, celular, parlantes Connect), pero exige Premium; cada usuario se loguea con su cuenta; el Client ID de Alma admite 5 personas, por eso es configurable.
- **Voz por Home Assistant (047):** hablar por los parlantes es fácil; escuchar y hablar = Alma como agente de conversación de HA, los satélites hacen la voz. Los micrófonos de Nest/Alexa no sirven.
- **Conectores con login (051, 30/11):** hoy un MCP remoto solo acepta headers fijos (token pegado); OAuth estaba fuera de la 017. monday acepta las dos cosas (token personal u OAuth). El SDK ya trae el soporte de OAuth: falta el navegador, la vuelta a localhost y guardar los tokens cifrados.
- **Calendario (050, 30/11):** Alma no tiene nada de calendario. Hay un MCP que ya hace varias cuentas (parche inmediato) y dos caminos propios: iCal secreto (solo lectura, sin login; los eventos repetidos piden una librería) o la API de Google con login (lee y escribe).
- **Varios mails (049, 30/11):** hoy hay una sola cuenta personal; las empresas ya tienen una casilla cada una con su contraseña cifrada por id, así que el patrón existe.
- **VPS (048):** factible en 1–2 semanas; el núcleo ya casi no depende de Electron; la duda grande es qué reemplaza la confirmación nativa en un servidor.

---

## Estado al 2026-12-03 (auditoria de specs)

**Construido y commiteado hoy:** 051 (S3-S5), 049 (citas y docs), 052, 041, 042, 054 (pedir valores y secretos por Telegram y escritorio), 036 (navegador de solo lectura), 037 (acciones del navegador).

**Solo te faltan a vos (manual):**
- 036: pruebas de viabilidad T1-T5, caminatas T59 y T62-T67 («BROWSER» en 3 sitios reales).
- 037: pruebas T1-T4, caminatas T74-T77 y T85; T80 (cifrado de cookies, «Mantener sesiones» apagado hasta entonces).
- 054: T0 (deleteMessage en Telegram), T27 (tarjeta de escritorio); T40 (celular) diferida, toca la capa protegida.
- 051: T41, T42 (monday real), T47, T48. 052: T18. 049: T36 (textos de ayuda y cuentas reales). 041: T18, T24, T37. 042: recorrido completo. 038: T20, T34. 040, 044, 045: caminatas.
- 027: H2 (Cloudflare), H3 (Android e iPhone), H4. Desplegar el relay y abrir la app del celular dos veces (alma-shell-v15).
- Cambiar a implemented: 028, 032, 040, 044, 045.

**Te bloquean decisiones:** 029 G-1 y G-2; 033 B-1; 035 O-2 y O-3 (T58, T59); 053 preguntas 19-21; 050 (OK a la libreria iCal y al ADR 0025); 039 y 043 (revisar el diff de la capa protegida antes de recalcular hashes); 025 E9.

**Pendientes mios de las specs nuevas:** aviso de proveedor de vision antes de una captura (036 AC-7.5, falta cablear el flujo de 030); aviso cuando no hay almacenamiento seguro (051); 049 «Alma siempre aclara la cuenta»; T74 de la 036 y T86 de la 037 (check completo y estado); 001 y 046-048 siguen en borrador.
