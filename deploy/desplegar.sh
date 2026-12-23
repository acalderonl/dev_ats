#!/usr/bin/env bash
#
# Pone una versión en un ambiente. Vive en el servidor, en /opt/apps/ats, y lo llama
# GitHub Actions. A mano, para volver a una versión anterior:
#
#     /opt/apps/ats/desplegar.sh produccion v1.2.0
#
# Por SSH, el ambiente lo fija `authorized_keys` y la versión llega en
# SSH_ORIGINAL_COMMAND: la clave de desarrollo no puede tocar producción ni abrir una
# consola. Si llega algo por la entrada estándar, es el token para descargar las imágenes.
#
# Hace copia de la base, descarga, arranca y comprueba. Si falla, vuelve a la versión
# anterior, salvo que la nueva haya cambiado el esquema: el código viejo no arranca sobre
# una base más nueva, y restaurar la copia borra lo escrito después. Eso lo decide alguien.

set -euo pipefail
umask 077

COPIAS_A_GUARDAR=10
ESPERA=240

decir() { printf '==> %s\n' "$1"; }
fallo() { printf '!! %s\n' "$1" >&2; exit 1; }

raiz="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ambiente="${1:-}"
version="${2:-}"
huella="${3:-}"
if [[ -n "${SSH_ORIGINAL_COMMAND:-}" ]]; then
    read -r version huella resto <<< "$SSH_ORIGINAL_COMMAND"
    [[ -z "$resto" ]] || fallo "Orden no válida"
fi

# Lo que llega de fuera se valida entero antes de usarlo.
case "$ambiente" in
    produccion) patron='^v[0-9]+\.[0-9]+\.[0-9]+$'; etiquetas='^v[0-9]' ;;
    desarrollo) patron='^sha-[0-9a-f]{40}$'; etiquetas='^sha-' ;;
    *) fallo "Ambiente no válido: usa desarrollo o produccion" ;;
esac
[[ "$version" =~ $patron ]] || fallo "Versión no válida para $ambiente"
[[ -z "$huella" || "$huella" =~ ^[0-9a-f]{64}$ ]] || fallo "Huella no válida"

carpeta="$raiz/$ambiente"
cd "$carpeta"
[[ -f .env && -f compose.yml ]] || fallo "Faltan .env o compose.yml en $carpeta"

# El compose no viaja con cada despliegue: con él se podría tomar el control de la máquina.
if [[ -n "$huella" && "$(sha256sum compose.yml | cut -d' ' -f1)" != "$huella" ]]; then
    fallo "El compose.yml de $ambiente no es el del repositorio. Actualízalo a mano y repite."
fi

exec 9> "$raiz/.bloqueo"
flock -w 600 9 || fallo "Hay otro despliegue en marcha"

leer() { grep -E "^$1=" .env | tail -1 | cut -d= -f2- || true; }
imagenes="$(leer IMAGENES)"
anterior="$(leer VERSION)"
usuario="$(leer POSTGRES_USER)"; usuario="${usuario:-ats_user}"
base="$(leer POSTGRES_DB)"; base="${base:-ats_db}"
[[ "$(leer AMBIENTE)" == "$ambiente" ]] || fallo "El .env de $carpeta no es de $ambiente"
[[ -n "$imagenes" ]] || fallo "Falta IMAGENES en .env"

archivos=(-f compose.yml)
# Lo que solo necesita este servidor (en producción, el nombre que ya usa el proxy).
[[ ! -f compose.extra.yml ]] || archivos+=(-f compose.extra.yml)
componer() { VERSION="$version" docker compose --env-file .env "${archivos[@]}" "$@" < /dev/null; }
esquema() {
    componer exec -T db psql -U "$usuario" -d "$base" -tAc 'SELECT version_num FROM alembic_version' 2>/dev/null || true
}
# La API se pide a través del frontend: así se comprueba también que uno llega al otro.
levantar() {
    componer up -d --wait --wait-timeout "$ESPERA" \
        && componer exec -T frontend wget -q -O /dev/null http://127.0.0.1:8080/api/v1/public/vacantes
}

decir "$ambiente: de ${anterior:-ninguna} a $version"

decir "Descargando las imágenes"
credencial="$(mktemp -d)"
trap 'rm -rf "$credencial"' EXIT
if [[ ! -t 0 ]]; then
    token="$(cat)"
    if [[ -n "$token" ]]; then
        # En una carpeta temporal: el token no se queda guardado en el servidor.
        printf '%s' "$token" | DOCKER_CONFIG="$credencial" docker login "${imagenes%%/*}" -u despliegue --password-stdin > /dev/null 2>&1 \
            || fallo "El registro de imágenes rechazó el token"
    fi
fi
for parte in backend frontend; do
    if ! DOCKER_CONFIG="$credencial" docker pull -q "$imagenes-$parte:$version"; then
        # Para volver atrás a mano sin token basta con que la imagen siga aquí.
        docker image inspect "$imagenes-$parte:$version" > /dev/null 2>&1 || fallo "No se pudo descargar $parte $version"
        decir "$parte: uso la imagen que ya estaba en el servidor"
    fi
done

copia=""
esquema_antes=""
activos="$(componer ps --status running --services)"
if ! grep -qx db <<< "$activos" && docker volume inspect "$(leer PROYECTO)_postgres_data" > /dev/null 2>&1; then
    decir "La base estaba parada: la arranco para copiarla"
    componer up -d --wait db
    activos=db
fi
if grep -qx db <<< "$activos"; then
    decir "Copia de la base"
    copias="$raiz/copias/$ambiente"
    mkdir -p "$copias"
    copia="$copias/$(date +%Y%m%d-%H%M%S)-${anterior:-inicial}.sql.gz"
    componer exec -T db pg_dump -U "$usuario" "$base" | gzip > "$copia.parcial"
    mv "$copia.parcial" "$copia"
    decir "Guardada en $copia ($(du -h "$copia" | cut -f1))"
    # Los nombres los genera este script y no llevan espacios.
    # shellcheck disable=SC2012
    ls -1t "$copias"/*.sql.gz | tail -n "+$((COPIAS_A_GUARDAR + 1))" | xargs -r rm --
    esquema_antes="$(esquema)"
fi

decir "Arrancando $version"
if levantar; then
    if grep -q '^VERSION=' .env; then
        sed -i "s/^VERSION=.*/VERSION=$version/" .env
    else
        printf '\nVERSION=%s\n' "$version" >> .env
    fi
    printf '%s %s\n' "$(date -Iseconds)" "$version" >> historial.txt
    for parte in backend frontend; do
        docker images "$imagenes-$parte" --format '{{.Tag}}' | grep -E "$etiquetas" | while IFS= read -r etiqueta; do
            [[ "$etiqueta" == "$version" || "$etiqueta" == "$anterior" ]] && continue
            docker rmi "$imagenes-$parte:$etiqueta" > /dev/null 2>&1 || true
        done
    done
    decir "Listo: $ambiente está en $version"
    exit 0
fi

decir "$version no funciona. Últimos registros del backend:"
componer logs --tail=40 backend || true

[[ -n "$anterior" && "$anterior" != "$version" ]] || fallo "No hay versión anterior a la que volver"
if [[ "$(esquema)" != "$esquema_antes" ]]; then
    fallo "La versión nueva cambió el esquema de la base: no vuelvo atrás solo. Copia previa: $copia"
fi

nueva="$version"
version="$anterior"
decir "Volviendo a $anterior"
levantar || fallo "Tampoco arrancó $anterior. Copia previa: $copia"
fallo "$nueva falló; $ambiente sigue en $anterior"
