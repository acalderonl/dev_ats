# Cómo se despliega hoy

> Averiguado el 2026-12-22 desde el equipo local y desde fuera del servidor.
> Todavía **no se ha entrado al servidor**: lo que depende de eso está marcado como pendiente.

## Fichar en una tabla

| | | Cómo se sabe |
|---|---|---|
| Aplicación | El ATS de la ANAI, este repositorio | `docker-compose.prod.yml`, `ESTADO.md` |
| Dirección | https://anai.fichar.ec, responde 200 (web y API) | Comprobado |
| Servidor | Una máquina virtual de Google Cloud | El nombre inverso de la IP es de Google |
| DNS | Cloudflare | Comprobado |
| Entrada pública | Nginx Proxy Manager, con certificado de Let's Encrypt | Comprobado |
| Contenedores | `frontend`, `backend`, `celery_worker`, `db`, `redis`, `minio` | `docker-compose.prod.yml` |
| Versión en línea | Zip 11, commit `4373065` | La web publicada es idéntica, byte a byte, a la de ese commit. El backend no se ha comparado |

```
internet → Nginx Proxy Manager → ats_web_frontend → backend → PostgreSQL / Redis / MinIO
              (web_network)          (nginx)
```

## El procedimiento

1. Se crea un `dev_ats_deployN.zip` en el equipo.
2. Se sube con el botón «Subir archivo» de la consola SSH de Google.
3. Se descomprime encima de la carpeta de la aplicación.
4. `docker compose -f docker-compose.prod.yml up -d --build` compila en el propio servidor.

Los pasos 2 y 3 se deducen de las guías de Pagos y Producción, que usan este mismo método.
Hay que confirmarlos en el servidor para el ATS.

## Las otras aplicaciones

| Proyecto local | Repositorio | Despliegue documentado |
|---|---|---|
| `dev_ats` (Fichar) | `acalderonl/dev_ats` | Zip |
| `dev_produccion` | `nutriestacionsas/dev_produccion` | Zip, en Google Cloud |
| `Pagos_Proveedores` | Sin git | Zip, en Google Cloud, con la web ya compilada |
| `dev_bodega` | Sin git | Tiene compose de producción; sin guía encontrada |
| `planificacion_nutriestacion` | Sin git | Tiene compose de producción; sin guía encontrada |
| `dev_rrhh` | `nutriestacionsas/dev_rrhh` | No consta que esté desplegado |

Falta confirmar cuáles comparten máquina con Fichar.

## Qué falla en este método

- **No se puede saber con certeza qué versión corre**, ni volver a la anterior con un comando.
- **`main` no representa producción**: va 44 commits por detrás de `feat/modulo-cargos`.
- **No hay dónde probar** antes de que lo vea el usuario.
- **Compilar en el servidor le quita memoria** a todo lo que vive ahí. La guía de Pagos ya
  recoge errores 504 por esa causa.
- **La documentación no coincide con la realidad**: `docs/DESPLIEGUE.md` describe Caddy, y
  `scripts/actualizar.sh` necesita git, que el zip no lleva, y un `.env.produccion`, mientras
  que la plantilla de variables indica `.env`.

## Obstáculos para tener dos ambientes en la misma máquina

- **Nombres fijos.** `container_name` y el puerto 8099 están escritos en el compose: un segundo
  ambiente chocaría con el primero.
- **El nombre `backend` se repite.** El frontend del ATS está en `web_network` y llama a
  `http://backend:8000`. Otras aplicaciones de esa red también tienen un servicio `backend`, así
  que el nombre es ambiguo. Hoy la API responde bien, pero cada ambiente necesita uno único.
- **Los datos dependen del nombre del proyecto.** Docker nombra los volúmenes a partir de la
  carpeta. Si se mueve sin fijar ese nombre, la aplicación arranca con la **base vacía**. Los
  datos seguirían en el volumen viejo, pero parecería que se perdieron.

## Pendiente de confirmar en el servidor

Lo responde `inventario-servidor.sh`, que solo lee:

- Carpeta, nombre de proyecto y volúmenes reales del ATS.
- Memoria y disco libres: deciden si caben dos ambientes.
- Qué aplicaciones y dominios hay de verdad.
- Si existen copias de seguridad.
