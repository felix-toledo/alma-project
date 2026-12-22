# Pendiente maestro — hasta el 23/12/2026

**Actualizado el 16/12/2026 (cierre de 1.0.0).** `pnpm run check` completo **verde** (6115 tests). **1.0.0 = specs hasta la 060 más la 061** (Ollama local: entra por decisión de Felix el 20/12/2026; spec `ready`, código y documentos de seguridad hechos, ADR 0032 `proposed` hasta que Felix lo acepte; faltan las caminatas T47 a T50 en una PC real), sin la 039 (huella al abrir el celular), la 001 (instalador) ni los `draft` (032, 046, 047, 048); la 054 entra con T40 afuera (toca la capa protegida del celular). Las caminatas manuales y las pruebas de los overrides de dependencias (`cross-spawn`, `ws`, `dompurify`, `unzipper`; `pnpm audit --audit-level=high` limpio) las confirmó Felix el 16/12. Revisión de `quality-checker` y `tester` sobre 049, 050 y 053 hecha y arreglada. El robot 3D de Facundo entró con la spec **060** (`ready`: falta la mirada visual T3 y 3 preguntas marcadas "no decidido") y el ADR 0031. **Para después del push:** proteger `main` (ruleset creado), cerrar los PRs #1 a #13 con la cuenta `felix-toledo`, avisarle a Facundo del commit y la fecha del tag.

- 👤 = lo hacés vos (probar a mano, decidir, deploy). **Lo que falta del código es casi todo manual o una decisión tuya.**
- Las caminatas de cada spec están en su `tasks.md` (tareas `[manual]` sin tildar).

---

## 1. Lo que se construyó desde el 03/12

| Spec | Qué es | Estado |
|---|---|---|
| **043** Contactos y confianza | Parte A (dueño por `from.id`, desconocidos sin respuesta + bandeja, ritmo anti-bloqueo, texto externo como dato, fuente de contactos para el heartbeat) y parte B (contactos de confianza con agente propio de 3 herramientas, pedidos al dueño que vencen a las 24 h, números de empresa, suite adversarial). `agent.ts` ganó `toolset` por corrida (aprobado por vos). Botón de código de re-vinculación en Ajustes → Telegram | Construida: 84 tareas hechas, 5 abiertas (manuales) |
| **056** Instrucciones, skills y catálogo | Dos campos globales + visor del prompt, motor de skills (`load_skill`, `/nombre`, límite por agente, carpeta protegida), crear/editar/importar skills (zip, `fflate` 0.8.4), 26 skills de arranque, catálogo de 13 MCP con **logos** (8 con SVG CC0, 5 con monograma) | Construida: 55 hechas, 8 abiertas (manuales) |
| **057** Panel de tareas sugeridas | Panel de recomendaciones (ajustes propios, tarjeta, modo Do con navegador) | **Casi lista, no terminada:** 52 hechas, 4 abiertas. **T38 es código** (una tarjeta por acción del navegador en una corrida Do, `browser-actions.ts`, y su auditoría AC-6.18); T49/T50 son caminatas y T56 el cierre |
| **058** Rutinas sin duplicados | Evita crear la misma rutina dos veces | **Construida:** 24 hechas; falta T25 (prueba real con clave, 4 casos) y T26 (cierre) |
| **055** Navegador acoplado al panel | Construido antes | 50 hechas, 10 abiertas (caminatas) |
| **050** Calendarios por iCal | `ical.js` 2.2.1 (ADR **0030**; el 0025 era del desbloqueo con huella), `calendar_list_events` (solo lectura), pestaña Calendarios, fuente para saludo e iniciativas | Construida T0–T27 + docs; manuales T28–T30 |
| **053** Google con login | Varias cuentas de Google por la API, asistente guiado, escribir eventos con tarjeta `publish` (crear, editar, borrar), `needs-reconnect` | Construida, 20 tareas hechas; manuales T21, T24 |
| **029** Alma crea y edita empresas | `edit_company` (un parche por llamada, tarjeta antes/después, nunca borra) y encabezado fijo del brief | Construida; falta tu revisión de G-1/G-2 |
| **033 / 044 / 035** | Sueño **prendido por defecto**; **Exa eliminado** de la búsqueda; ausencia del escritorio (T58) y No Molestar por reloj (T59) | Hechas |

043 y 056 siguen en `ready`, no `implemented`: `tests/specs.test.ts` no deja pasar a `implemented` una spec con tareas sin tildar. Pasan cuando hagas las caminatas.

---

## 2. Pruebas manuales (todas 👤)

### 056 — instrucciones, skills y catálogo
- [ ] T10 pestaña Instrucciones (contador, rechazo, visor «Qué se le dice a Alma»), en es y en.
- [ ] T23 / T43 pestaña Skills (lista, interruptor, inválidas con motivo, grupos de arranque, restaurar).
- [ ] T25 escribir `/` en el chat y elegir una skill.
- [ ] T37 tarjeta de skill (crear/editar/importar; script avisado; lado a lado) y la línea «from skill X» en `run_command`.
- [ ] T59 vista Catálogo **con logos**, en tema oscuro y claro; activar una entrada sin login. El Catálogo pide rutas en caja de texto, no con selector nativo.
- [ ] T60 Windows `npx.cmd` de las entradas `ready`. T62 verificar las 13 entradas contra los sitios de cada proveedor (los datos vienen del apéndice del plan, sin chequear).

### 043 — contactos
- [ ] T15 / T30 / T34 / T91: atar Telegram (código de re-vinculación); mensaje desde un desconocido en Telegram y WhatsApp → cae en la bandeja **sin respuesta**; tarjetas de Ajustes (fuente `contacts`, canal `whatsapp`, listas, tope diario, ventana de silencio); promover y bloquear desde la bandeja; invitación por `/start <código>`; tarjeta de pedido, botones de Telegram y «sí» en el chat propio de WhatsApp; respuestas con ritmo y aviso de primer contacto desde una segunda cuenta; un número de empresa; horas de silencio.
- [ ] Decisiones del agente a confirmar (en «Decisions taken…» de su `tasks.md`): Telegram comparte el ritmo de WhatsApp (30 s por contacto, 20 por hora); una invitación gastada se quema aunque el alta se rechace; un id bloqueado que canjea una invitación válida se desbloquea y se agrega; `contacts-state.json` guarda las palabras de un pedido sin cifrar; `contacts.ownerName` vacío por defecto; modelo del contacto = el más barato configurado (sin selector todavía); un pedido rechazado o vencido se le avisa al contacto en su próximo mensaje.
- [ ] Limpieza chica: helpers muertos `contactLine`, `isContactTool` y un tipo `ContactTurnResult` duplicado.

### 050 / 053 / 029 — calendarios y empresas
- [ ] 050 T28–T30: pestaña Calendarios con dos calendarios reales (uno roto), es/en, oscuro/claro, teclado; pasos de ayuda de Google contra la consola real; una persona no técnica.
- [ ] 053 T21 y T24: recorrido completo en la app, y con una cuenta real de Google: asistente, login, elegir calendarios, leer, crear, editar, borrar, desconectar. Revisar la redacción de la guía.
- [ ] 029: chat real creando y editando una empresa (tarjeta en los dos idiomas, un puesto quitado, un flag `exec`).
- [ ] Corrida de `tester` y `quality-checker` sobre 053.

### Otras specs ya construidas (solo caminatas)
- 036: viabilidad T1–T5, T59, T62–T67 («BROWSER» en 3 sitios reales). 037: T1–T4, T74–T77, T85; T80 (cifrado de cookies). 055: 10 tareas.
- 054: T0 (deleteMessage en Telegram), T27 (tarjeta de escritorio); T40 (celular) diferida, toca la capa protegida.
- 051: T41, T42 (monday real), T47, T48. 052: T18. 049: T36. 041: T18, T24, T37. 042: recorrido completo (16 tareas abiertas). 038: T20, T34. 040, 044 (claves reales T26, T30), 045.
- 027: H2 (Cloudflare), H3 (Android e iPhone), H4. **Desplegar el relay** y abrir la app del celular dos veces (`alma-shell-v15`).
- 031 T65, 030, 033 T45 (una noche real), 035 (interruptor «Que Alma tome la iniciativa»: rutina que termina, saludo sin sueño, seguimiento de mail, aprobación por Telegram, push).
- F5 (adjuntos en el celular): contame qué ves.

---

## 3. Decisiones

### Resueltas el 15/12 (tus respuestas)
- **043** ritmo de Telegram igual al de WhatsApp, invitación gastada aunque falle el alta, desbloqueo al canjear invitación válida, estado sin cifrar, modelo más barato sin selector: **todo como lo dejó el agente**.
- **033** el sueño viene **prendido** (hecho; el texto del onboarding sigue diciendo «Activar el sueño», quizá convenga reescribirlo). B-1 (precios): no se toca.
- **044** Exa **fuera** (hecho). **035** O-2/O-3 con lo recomendado (hecho, T58/T59). **029** G-1/G-2 (hecho, con la lectura más acotada porque no había recomendación). **025** E6/E7 descartadas. **053** Q19–Q21 con lo recomendado, y se construyó. **050** aprobada, con ADR 0030.

### Siguen abiertas (👤)
- **039 desbloqueo con huella en cada apertura de la app del celular**: **no está construida** (0 de 35 tareas). Lo que probaste (huella al emparejar y al abrir cerraduras) es de la 026/028. Es capa de seguridad protegida: si la querés, una pasada dedicada (ediciones protegidas, vos revisás el diff y recalculás los hashes de `tests/support/remote-protected.json`, después tus pruebas). Pasa a ser lo único grande que queda por construir.
- **001** instalador: lo dejaste «si llegamos». R-01 (dependencias) lo bloquea.
- **050**: ¿aceptar links `webcal://`? Hoy se rechazan por no ser https.
- **053**: confirmar con una cuenta real si publicar la app de Google «En producción» saca el vencimiento de 7 días del token, y si la llamada del token anda sin el secreto del cliente. Si no, Q20 manda sacar ese paso de la guía.
- **029**: revisar G-1 (Alma no tiene herramienta para listar empresas; el rechazo devuelve las que existen) y G-2.
- **035**: T57 todavía necesita recalcular el hash de la capa protegida (ya estaba pendiente).
- **Pasar a `implemented`** tras probar: 028, 032 (primero `ready`), 040, 044, 045, y después 029, 043, 050, 053, 056.
- Logos reales para los 5 del catálogo con monograma (monday, Slack, Playwright, Context7, Spreadsheets): hay que conseguir los SVG a mano.

---

## 4. Lo que todavía no se construyó

- **039** (ver arriba), **001** instalador (`draft`).
- **057 T38** (código: tarjeta y auditoría de `browser.act` en corridas Do). Sigue en curso en la otra sesión.
- **Specs en `ready` solo por caminatas/cierres tuyos:** 025, 027 (H2–H4 relay real), 029, 030, 031, 033, 034, 036 y 037 (V-1…V-12 y caminatas del navegador), 038, 040, 041, 042 (las pantallas **sí están construidas**; faltan el recorrido T37 y T10, tu confirmación de las páginas de claves), 043, 044, 045, 049, 050–056, 058.
- **Sin spec lista:** 032, 046, 047, 048 y 001 están en `draft`.
- **Después del plazo:** 046 Spotify/medios, 047 voz por Home Assistant, 048 Alma en un servidor.
- **Cierres de docs/i18n:** hechos. Quedan solo caminatas: 030 T53, 031 T65, 038 T20 y T34, 025 B12 y E9, 049 T36 y T38 (T38 pide `tester` y `quality-checker` sin hallazgos).
- **Cierre final:** repaso de `docs/security/` (R-24 skills, R-25 contactos, R-27 Google son nuevos) y los hashes de la capa protegida.

**Realismo:** en 8 días lo útil es probar lo nuevo (sección 2), desplegar el relay, commitear por spec y recién ahí decidir si entra la 039.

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

