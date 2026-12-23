# CLAUDE.md - Guía de Desarrollo del Sistema ATS

## 🔴 Lo primero en cada sesión

Leer **`docs/estado/ESTADO.md`**: dice la fase activa, qué módulo se está tocando y qué sigue
sin verificar. El mapa de fases está en `docs/estado/FASES.md` y el día a día en `docs/estado/BITACORA.md`.
Al terminar la sesión se anota el día en la bitácora y se actualiza el estado si cambió.

## Estado del proyecto

Los 7 módulos están **construidos en su versión base**: PostgreSQL + Backend (FastAPI) +
Frontend (React/Vite) con Docker Compose, siguiendo `docs/objetivo_general-v2.md` y
`docs/architecture_plan-v2.md`. "Construido" no es "verificado": lo comprobado de verdad, módulo
por módulo, está en `docs/estado/ESTADO.md`.

## 🔴 Antes de levantar: hace falta un `.env`

`SECRET_KEY` **no tiene valor por defecto** (fase S.1, cerrada el 2026-10-12): firma los JWT y
antes traía un valor publicado en este repositorio. Si falta, la aplicación no arranca y
`docker compose` se niega a levantar.

```bash
cp .env.example .env
```

Dentro, una clave propia: `python -c "import secrets; print(secrets.token_urlsafe(48))"`.

De esa clave **se deriva el cifrado de los secretos** guardados desde la pantalla de Configuración
(LinkedIn, correo). Rotarla invalida las sesiones abiertas y obliga a reintroducir esos secretos.

## Comandos de Docker Compose

- **Levantar todo el entorno**: `docker compose up --build`
- **Levantar en segundo plano**: `docker compose up --build -d`
- **Ver logs**: `docker compose logs -f` (o `-f backend` / `-f frontend` / `-f db`)
- **Detener**: `docker compose down`
- **Detener y reiniciar la base de datos desde cero**: `docker compose down -v`
- **Estado de contenedores**: `docker compose ps`

Servicios expuestos:
- Frontend: [http://localhost:3000](http://localhost:3000)
- Backend (API + docs interactivos): [http://localhost:8000/docs](http://localhost:8000/docs)
- PostgreSQL: `localhost:5432`
- Consola de MinIO (solo desarrollo): [http://localhost:9001](http://localhost:9001)

Dos contenedores más sin puerto propio —`redis` (cola de Celery) y `celery_worker` (misma
imagen que `backend`, procesa la importación masiva de candidatos en segundo plano)— y uno con
puerto, `minio` (`9000` la API, `9001` la consola; todos los archivos subidos viven ahí, ver
«Archivos subidos»). Si se cambia `requirements.txt`, hace falta reconstruir `backend` y
`celery_worker`: `docker compose up -d --build backend celery_worker`.

Ambos `backend/` y `frontend/` se montan como volumen: los cambios en el código
recargan en caliente (uvicorn `--reload` / Vite HMR) sin necesidad de reconstruir
la imagen, salvo que cambien las dependencias (`requirements.txt` / `package.json`).

## Backend (Python 3.12 / FastAPI / SQLAlchemy / Alembic)

- **Ejecutar pruebas**: `docker compose exec backend pytest`
  🔴 Corren contra `ats_test_db`, **nunca** contra la base de desarrollo, y la recrean desde las
  migraciones en cada ejecución (`tests/conftest.py`). Si alguna prueba deja datos en `ats_db`, hay
  una fuga y se arregla en la configuración, no borrando a mano.
- **Pruebas con cobertura**: `docker compose exec backend pytest --cov=app`
- **Generar una migración nueva**: `docker compose exec backend alembic revision --autogenerate -m "descripcion"`
- **Aplicar migraciones manualmente**: `docker compose exec backend alembic upgrade head`
  (ya se ejecuta automáticamente al iniciar el contenedor `backend`)
- **Linter y formateo**: `docker compose exec backend black app/` / `docker compose exec backend flake8 app/`
- **Abrir una shell dentro del contenedor**: `docker compose exec backend bash`

### Estructura

```
backend/app/
├── api/v1/        # Routers REST: auth, users, cargos, catalogos, competencias, vacantes,
│                  # public, postulaciones, evaluaciones (anidado bajo /postulaciones),
│                  # contactos, dashboard, configuracion, media, departamentos,
│                  # convocatorias, compartir (este último fuera de /api/v1)
├── core/          # config.py (Settings + clave de cifrado), database.py, security.py (JWT/RBAC), utils.py (slug)
├── models/        # Modelos SQLAlchemy 2.0, uno por tabla (roles, usuarios, cargos, ...)
├── schemas/       # Pydantic: *Create / *Out por recurso
├── services/      # Lógica de negocio: cv_parser_service, linkedin_service, correo_service,
│                  # post_service (el texto del post y la vista previa: una sola fuente),
│                  # whatsapp_service, almacenamiento_service (imágenes),
│                  # configuracion_service (secretos cifrados),
│                  # pipeline_service (reglas de transición), evaluation_service
├── seed.py        # Seed idempotente: roles, usuarios demo, cargos demo (corre en el startup)
└── main.py        # App FastAPI, CORS, lifespan (seed), monta /api/v1
```

**Nota de alcance**: por simplicidad, las consultas de acceso a datos viven directamente
en los routers en lugar de una capa `repositories/` separada (que sí se menciona en
`docs/architecture_plan-v2.md`). Es una decisión consciente para este tamaño de proyecto,
no una omisión.

### Módulo de Cargos (el más desarrollado)

Un cargo es un **descriptivo de puesto**: identificación, misión, actividades (con favoritas, que
suben al principio), educación formal, formación, habilidades blandas y experiencia requerida.

- Un cargo pertenece a exactamente un **departamento** (`/api/v1/departamentos`, pantalla propia).
  No es lo mismo que la *clasificación*: aquella dice qué tipo de puesto es; el departamento dice
  **dónde está** en la institución, y la pantalla de Cargos se agrupa por él. «Sin asignar» lo
  crea la migración 0009, no se renombra ni se desactiva, y es donde caen los cargos cuando se
  desactiva su departamento. Los departamentos **se desactivan, no se borran**.
- Los valores repetibles viven en **catálogos** (`/api/v1/catalogos/{catalogo}`): nombres de cargo,
  clasificaciones, niveles de educación, títulos y áreas académicas. Un router genérico los sirve a
  todos; añadir uno nuevo es una entrada en el diccionario `CATALOGOS` más su tabla.
- Las **competencias** (`/api/v1/competencias`) se comparten entre cargos. Para que no se dupliquen
  escritas de formas distintas: `nombre_normalizado` (sin tildes ni mayúsculas) es único por tipo, y
  la búsqueda sugiere las parecidas con trigramas (`pg_trgm`).
- En la interfaz, la tarjeta de un cargo lo abre para editar; su estado es el botón de activar o
  desactivar, con confirmación.

### Autenticación y roles

JWT (`python-jose`) + bcrypt (`passlib`). Roles: `super_admin`, `reclutador`,
`entrevistador`. El registro público (`POST /api/v1/auth/register`) siempre crea un
usuario `reclutador`; solo un `super_admin` puede cambiar roles (`PUT /users/{id}/role`).

### Usuarios de demo (creados por el seed automático)

Contraseña para los tres: `Demo1234!`

- `admin@atsdemo.com` → Super Admin
- `reclutador@atsdemo.com` → Reclutador / Empleador
- `entrevistador@atsdemo.com` → Entrevistador / Evaluador

### El CV y el formulario del candidato

El formulario de postulación son **tres pasos** y pide el esquema entero que entregó la
institución. El mapeo campo por campo —qué se pide, en qué columna cae y qué busca el lector—
está en **`docs/FORMULARIO_DEL_CANDIDATO.md`**, y es el contrato del futuro robot de ETL.

Tres niveles, y el orden importa:

- `extraccion_cv_service.py` es el bueno: devuelve los ~40 campos del formulario. Prueba
  **OpenRouter** primero (el proveedor de IA de la institución; como no acepta un PDF como
  documento, cada página se convierte antes a imagen con `pdf2image`/`poppler-utils`) y, si no
  está configurado o falla, cae a **Claude directo** (que sí acepta el PDF tal cual). Las dos
  claves se ponen en **Configuración → Lectura automática del CV** (`super_admin`); ninguna es
  obligatoria, pero sin alguna de las dos el lector no pasa del siguiente nivel. Es lo que usa
  `POST /api/v1/public/leer-cv`, que además **guarda el archivo** en la misma subida: pedirlo dos
  veces costaría otra llamada de pago. La misma función `extraer()` la reutiliza la importación
  masiva (`app/tasks/importacion_tasks.py`).
- `cv_parser_service.py` extrae texto de `.pdf` (pdfplumber) y `.docx` (docx2txt) y aplica
  **heurísticas con expresiones regulares** (no IA). Es el respaldo cuando no hay ninguna clave
  configurada, o cuando los dos proveedores fallaron: saca cuatro campos y **lo dice**, en vez de
  aparentar que leyó el CV.

El `.doc` binario legado no se soporta en ninguno de los dos (se pide `.docx` o `.pdf`).

### Importación masiva de candidatos

Desde una convocatoria abierta (`/convocatorias`, botón «Importar candidatos»), el reclutador
sube de golpe varios CV (PDF, Word o foto) para una misma vacante. Cada archivo se guarda y se
encola como una tarea de **Celery** (`app/tasks/importacion_tasks.py`, contenedor
`celery_worker` aparte, cola en Redis): lee el archivo con `extraccion_cv_service.extraer()`
y, si trae nombre, apellido, cédula y correo, **crea la postulación directo, sin que nadie la
revise** —si falta algo, esa fila queda en `error` y el resto del lote sigue—. Dos tablas:
`ImportacionMasiva` (el lote) e `ImportacionArchivo` (un archivo, su propio estado). El
candidato importado así **no tiene `acepto_privacidad_en`**: nadie aceptó nada, lo subió el
reclutador en su nombre; decisión tomada a falta de una política explícita, a revisar si hace
falta otra.

### Paso 4: videorespuesta (solo vacantes internas)

Quien postula a una vacante **interna** (`vacante.visible_interna`, lo dice `VacantePublicaOut`)
ve un cuarto paso, después de «Información adicional»: grabarse respondiendo una o dos preguntas
fijas (`PREGUNTAS_VIDEO` en `PostularView.tsx`; no hay pantalla para editarlas todavía, es la
misma decisión que con las preguntas filtro en M1.5). `GrabadorDeVideo.tsx` usa
`MediaRecorder` del navegador, corta sola la grabación a los 60 segundos, y deja **omitir cada
pregunta por separado**: el paso entero es opcional y omitirlo no descarta la postulación ni
resta puntaje (`Postulacion.video_respuestas`, JSONB, igual que `respuestas_filtro`). El video
se sube a `POST /public/video-respuesta` y queda en el bucket privado de MinIO, igual que el CV.

🔴 **Antes de este cambio, `/public/vacantes/{slug}` y postular devolvían 404 para toda vacante
interna** (una restricción pensada para el portal público, de antes de que existiera el interno).
Se corrigió para que baste con ser visible por **algún** canal —público o interno—, porque si no
nadie podría llegar al formulario desde el portal interno.

### Módulo de Vacantes

Una vacante es **un cargo puesto en circulación**: no se escribe un título, se elige el cargo y el
título se copia de él. Es una copia y no un `join` a propósito: de ella sale el `slug`, que es la
URL pública, y si siguiera al catálogo, renombrar un cargo rompería enlaces ya repartidos.

🔴 **Desde la migración 0010 la vacante no lleva el ciclo: lo lleva la convocatoria.** La
estructura es `Departamento → Cargo → Vacante → Convocatoria → Postulación`:

- **Vacante** (`/api/v1/vacantes`): las **condiciones del puesto** —sueldo, horario, contrato,
  campos personalizados, visibilidad, destinatarios internos— y `activa` (se desactiva, no se
  borra). Nace con su **convocatoria 1** (`primera_convocatoria` en el `POST`); al editar, esa
  parte se ignora.
- **Convocatoria** (`/api/v1/convocatorias`, modelo `convocatoria.py`): **una vez que la vacante
  sale a recibir gente**. Lleva `numero` (1, 2, 3… por vacante), `fecha_limite`, `estado`
  (borrador / abierta / cerrada), el **`slug`** —cada ronda tiene su propio enlace—, el post
  (`asunto`, `post_cuerpo`, `post_imagen_url`, `post_programado_para`, `post_estado`,
  `linkedin_post_id`…) y los postulantes. Todo lo que se hace con el post (vista previa,
  compartir, publicar, reescribir, borrar, envío interno, WhatsApp) cuelga de aquí.
  `POST /vacantes/{id}/convocatorias` abre la siguiente: hereda asunto, texto e imagen de la
  anterior («con los mismos datos que ya se crearon»), empieza con el post en borrador, y
  **cierra la anterior si seguía abierta** —dos rondas abiertas serían dos enlaces para lo mismo—.
  La convocatoria **no copia** las condiciones: las lee de la vacante (decisión del dueño,
  2026-11-04). Editar el sueldo cambia lo que se ve en todas sus rondas, también las cerradas.
- **Postulación**: cuelga de la convocatoria (`convocatoria_id`). **Una persona, una vez por
  convocatoria**: quien no quedó puede volver en la siguiente ronda; repetir en la misma da 409.
  La regla la aplica el endpoint, no una restricción de base (ver docstring del modelo).

Tres conceptos que se confunden y son columnas distintas:

- `estado` (de la convocatoria): borrador / abierta / cerrada (el proceso de selección).
- `post_estado` (de la convocatoria): borrador / programado / compartido / publicado / error.
- `visibilidad` (de la vacante): publica / interna / mixta (a quién llega).

Una vacante **interna** no aparece en el portal público aunque tenga una convocatoria abierta y
alguien tenga el enlace, y no se puede publicar en LinkedIn. El texto del post lo arma
`services/post_service.py`, que es también lo que usa la vista previa: así lo que se ve es lo
que sale.

### La landing pública (`/`, antes del login)

`/` ya no es el Dashboard: es `PortalEmpleosView`, una página sin sesión con todas las
convocatorias abiertas y vigentes (públicas o mixtas), para que cualquier visitante postule sin
tener cuenta. El botón **Ingresar**, arriba a la derecha, lleva a `/login`; el home autenticado
—lo que antes vivía en `/`— se movió a **`/dashboard`**.

La trae `GET /public/vacantes` (`VacanteListaPublicaOut`): mismas reglas que
`GET /public/vacantes/{slug}` pero para todas a la vez —activa, pública o mixta, sin vencer—, con
el departamento resuelto (`cargo.departamento.nombre`) para agrupar y filtrar en la pantalla. El
filtro de texto y de departamento es en el cliente: la lista nunca es tan grande como para que
haga falta paginar o filtrar en el servidor.

### Configuración (`/configuracion`, solo `super_admin`)

Credenciales de LinkedIn y de correo, dominios corporativos y jornadas laborales. Los valores
marcados como secretos **se guardan cifrados** (Fernet, clave derivada de `SECRET_KEY`) y la API
**nunca los devuelve**: informa de si están puestos y de sus últimos cuatro caracteres.

Un campo ausente en el `PUT` no se toca. Importa: la pantalla manda los secretos vacíos porque no
los recibe; si vacío significara "borrar", guardar cualquier otra cosa mataría la integración.

### LinkedIn / correo / WhatsApp

Hay **tres caminos para llevar una vacante a LinkedIn**, y conviene no confundirlos:

**1. Sin credenciales — el botón «LinkedIn» de la tarjeta.** El sistema arma el texto, lo copia
al portapapeles y abre el compositor de LinkedIn (`sharing/share-offsite`) con el enlace de la
vacante. Quien pulsa Publicar es la persona. Por eso el post queda en estado **`compartido`, que
no es `publicado`**: desde aquí no se puede saber si llegó a publicarse, y afirmarlo sería mentir.

  El enlace que recibe LinkedIn **no** es el del formulario sino `/compartir/{slug}`
  (`api/v1/compartir.py`, montado fuera de `/api/v1`), una página que **genera el servidor** con
  las etiquetas Open Graph rellenas. Hace falta porque la aplicación es una SPA y el rastreador de
  LinkedIn no ejecuta JavaScript: con el enlace del formulario, la tarjeta saldría vacía. Quien
  abra esa página acaba en el formulario por la redirección. Solo se anuncia `og:image` si la
  vacante tiene imagen propia subida —el escudo es SVG y LinkedIn no los dibuja—.
  En producción la reenvía nginx; en desarrollo, el proxy de `vite.config.ts`.
  ⚠️ Para que la tarjeta se vea, esa URL tiene que ser **alcanzable desde internet**.

**2. Con un token pegado a mano — el atajo.** En el portal de LinkedIn, *Token generator* emite
un token ya autorizado. Se pega en Configuración y `POST /configuracion/linkedin/token` le
pregunta a LinkedIn de quién es (`/v2/userinfo`) antes de guardarlo cifrado. **No hace falta ni
Client Secret ni Redirect URI**, que es donde más se rompe el camino 3. A cambio caduca a los
~60 días y hay que pegar otro.

**3. Con OAuth completo — `linkedin_service.py`.** Publica en **el muro del reclutador** que conecta
su cuenta, que es la única vía automática sin aprobación de partner (productos *Sign In with
LinkedIn (OIDC)* + *Share on LinkedIn*, scope `w_member_social`). La página de empresa (Community
Management API) y el tablón de empleos (Talent Solutions) **exigen ser partner aprobado**. Sin
credenciales queda en **modo simulado** y lo declara, en vez de aparentar que algo salió a
internet.
  ⚠️ El token de autoservicio dura ~60 días y **no hay refresh token** fuera del programa de
  partners: hay que volver a conectar.

#### Qué se le manda a LinkedIn, y qué no se puede

🔴 **La tarjeta del enlace hay que rellenarla a mano.** La documentación lo dice sin rodeos: la
Posts API *«does not support URL scraping for article post creation»*. Mandando solo la URL, la
tarjeta sale sin puesto, sin descripción y sin imagen. Por eso se envían `title`, `description` y
`thumbnail`. Las etiquetas Open Graph de `/compartir` **siguen haciendo falta**, pero para el
otro camino: el del compositor, donde LinkedIn sí las lee.

La imagen del post se sube antes a `/rest/images` (dos pasos: registrar y mandar el archivo) y su
URN va como miniatura. Si falla, **el post sale igual sin ella** y el aviso lo dice: publicar sin
foto se ve peor, no publicar por la foto es peor todavía.

⚠️ LinkedIn acepta **JPG, PNG y GIF**, no WebP, que nuestra subida sí admite. Una imagen WebP se
guarda bien y se publica sin miniatura, con su aviso.

De un post ya publicado solo se puede **reescribir el texto** (`PATCH`) o **borrarlo**
(`DELETE`); el enlace y la imagen no. Los dos están en la tarjeta de la vacante.

Lo que **no se puede** por mucho que esté en el formulario:

- **Programar la publicación.** `lifecycleState` solo acepta `PUBLISHED` al crear: LinkedIn no
  programa ni guarda borradores por API. La fase M1.6 la tiene que ejecutar un proceso nuestro.
- **Leer estadísticas del post.** `r_member_social` es permiso restringido, solo para aprobados.

- `correo_service.py`: dos conexiones a elegir, **Gmail/Workspace** (servidor y puerto fijos,
  contraseña de aplicación) o **cualquier servidor SMTP** (servidor, puerto, cifrado, usuario).
  Hay un endpoint que prueba la conexión sin enviar nada.
- `whatsapp_service.py`: genera un enlace `https://api.whatsapp.com/send?text=...`
  (no requiere credenciales, es solo construcción de URL).

### Archivos subidos

🔴 **Desde noviembre de 2026, `almacenamiento_service.py` guarda en MinIO, no en disco.** El
volumen `media_data` sigue montado mas no se escribe nunca: sólo sirve para que
`scripts/migrar_a_minio.py` (de un solo uso) pueda leer lo que hubiera de antes de migrar.
Se valida **el tipo real por los bytes, no la extensión**, el tamaño leyendo a trozos, y el
nombre lo genera el servidor: el del archivo subido no se usa nunca para construir la ruta.

Dos buckets, y la diferencia es de permisos, no de carpeta:

- `posts` — la imagen del post. Sale por `/api/v1/media`, **sin autenticación**, porque LinkedIn
  y el correo tienen que poder verla y no traen el token de nadie. La ruta sigue siendo
  `/api/v1/media/posts/{nombre}` por compatibilidad con URLs ya guardadas; el backend quita el
  prefijo `posts/` antes de pedirle el objeto a MinIO.
- `postulantes` — la foto, el CV **y el video de respuesta** de un candidato. **Datos
  personales.** Salen por `/api/v1/archivos/postulantes/{nombre}`, que pide sesión, y
  `/api/v1/media` **se niega a servir ese bucket** aunque se adivine el nombre (ahora porque solo
  entiende el prefijo `posts/`, antes porque la carpeta estaba fuera de una lista blanca). Hay
  una prueba que lo comprueba.

La consola de MinIO (solo desarrollo) está en `localhost:9001`, usuario/clave en
`MINIO_ROOT_USER`/`MINIO_ROOT_PASSWORD` del `.env`. Si cambia `requirements.txt` (como con
cualquier dependencia nueva), hay que reconstruir `backend` y `celery_worker`.

## Marca

La aplicación es de la **Academia Naval Almirante Illingworth (ANAI)**. El escudo está en
`frontend/public/escudo-anai.svg` y los colores reales de la institución viven en
`tailwind.config.js`: `#0064b4` institucional (en `brand-600`, que es lo que ya usaba toda la
interfaz), `#003462` para franjas, `#1ea7fd` de acento y `#20395f` el azul del escudo.

## Frontend (React 18 / Vite / TypeScript / Tailwind)

```
frontend/src/
├── components/    # layout (Sidebar, Topbar), kanban, comunes (Modal, Badge, Card...)
├── views/         # Una vista por módulo + públicas (Postular, VacanteExpirada)
├── store/         # Zustand: authStore (JWT + user) y dataStore (cache de la API)
├── services/      # Un archivo por recurso: llamadas fetch tipadas a /api/v1/...
├── lib/           # apiClient.ts (fetch wrapper + auth header + manejo 401), pipelineStages.ts
└── types/         # Interfaces TS que reflejan los schemas Pydantic del backend
```

- El estado global vive en `store/` (Zustand); cada acción async llama a un `services/*Service`
  y actualiza el store con la respuesta. Los componentes nunca llaman `fetch` directamente.
- `VITE_API_BASE_URL` (por defecto `http://localhost:8000/api/v1`) apunta al backend.
- Sin backend real: el login fallará (ya no hay modo mock). Levanta siempre los 3 servicios.

## Convenciones de código

- **Python**: Type hints obligatorios, funciones cortas (SRP), `snake_case`/`PascalCase`/`UPPER_CASE`,
  nunca `except Exception: pass`. Endpoints REST en plural y minúsculas.
- **TypeScript**: estricto, componentes funcionales con hooks, Tailwind para estilos.
- **Flujo de trabajo agéntico**: Vertical Slices (DB → API → UI → Tests) por módulo.

## Próximos pasos no implementados

- **Publicar a la hora programada.** La fecha se guarda, pero nada la ejecuta: hoy hay que pulsar
  el botón. Falta un proceso que lo haga (fase M1.6). La pantalla lo advierte.
- **El robot de ETL que rellene la ficha del candidato.** Hoy quien lo hace es la lectura con
  Claude, con las heurísticas de respaldo. El contrato que tiene que cumplir el robot es el
  mapeo de `docs/FORMULARIO_DEL_CANDIDATO.md`.
- **Nadie borra los archivos huérfanos**: si alguien sube una foto y abandona el formulario, el
  archivo se queda en el volumen.
- **Borrar los datos de un candidato a petición** (fase S.5). Hace falta antes de que entren
  personas reales.
- Crear preguntas filtro desde la aplicación (M1.5): hoy solo existen las del seed.
- Capa `repositories/` separada de los routers.
- Guardas de ruta en el frontend por rol (hoy solo se oculta la navegación; el backend
  sí aplica RBAC en cada endpoint).
