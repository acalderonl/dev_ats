#!/usr/bin/env bash
#
# Pasa producción del despliegue por zip al de GitHub. Se ejecuta una sola vez:
#
#     sudo bash pasar-a-produccion.sh v1.0.0 sha-COMMIT
#
# Usa la imagen que ya está funcionando en desarrollo, así que producción recibe lo mismo
# que se probó. Conserva la base, los archivos y las claves. No hay que tocar Nginx Proxy
# Manager: el frontend nuevo responde también al nombre que el proxy ya usa.
#
# Si algo falla, deshace la migración y vuelve a levantar la versión del zip.

set -euo pipefail
umask 077

raiz="${RAIZ:-/opt/apps/ats}"
anterior="${CARPETA_ANTERIOR:-/opt/apps/anai-ats}"
proyecto="${PROYECTO_ACTUAL:-anai-ats}"
nombre_en_proxy="${NOMBRE_EN_PROXY:-ats_web_frontend}"
origen="${ORIGEN:-https://raw.githubusercontent.com/acalderonl/dev_ats/develop/deploy}"
usuario=despliegue
carpeta="$raiz/produccion"

decir() { printf '\n==> %s\n' "$1"; }
fallo() { printf '\n!! %s\n' "$1" >&2; exit 1; }

[[ $EUID -eq 0 ]] || fallo "Ejecútalo con sudo"
version="${1:-}"
probada="${2:-}"
[[ "$version" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ && "$probada" =~ ^sha-[0-9a-f]{40}$ ]] \
    || fallo "Uso: pasar-a-produccion.sh v1.0.0 sha-COMMIT"
[[ -f "$anterior/.env" && -f "$anterior/docker-compose.prod.yml" ]] || fallo "No encuentro la instalación actual en $anterior"
[[ ! -f "$carpeta/.env" ]] || fallo "Producción ya se pasó. Para otra versión: $raiz/desplegar.sh produccion VERSION"
id "$usuario" > /dev/null 2>&1 || fallo "Falta preparar desarrollo antes"

imagenes="$(grep -E '^IMAGENES=' "$raiz/desarrollo/.env" | cut -d= -f2-)"
for parte in backend frontend; do
    docker image inspect "$imagenes-$parte:$probada" > /dev/null 2>&1 \
        || fallo "La versión $probada no está en desarrollo. No se ha tocado nada."
done
docker volume inspect "${proyecto}_postgres_data" > /dev/null 2>&1 || fallo "No encuentro la base de $proyecto. No se ha tocado nada."

leer() { grep -E "^$1=" "$anterior/.env" | tail -1 | cut -d= -f2- | tr -d '\r' || true; }
bd_usuario="$(leer POSTGRES_USER)"; bd_usuario="${bd_usuario:-ats_user}"
bd="$(leer POSTGRES_DB)"; bd="${bd:-ats_db}"
contenedor() { docker ps -q --filter "label=com.docker.compose.project=$proyecto" --filter "label=com.docker.compose.service=$1"; }
consultar() { docker exec "$(contenedor db)" psql -U "$bd_usuario" -d "$bd" -tAc "$1"; }
contar() { consultar "SELECT (SELECT count(*) FROM postulantes) || ' candidatos, ' || (SELECT count(*) FROM postulaciones) || ' postulaciones, ' || (SELECT count(*) FROM usuarios) || ' usuarios'"; }

esquema_antes="$(consultar 'SELECT version_num FROM alembic_version')"
antes="$(contar)"
[[ -n "$esquema_antes" && -n "$antes" ]] || fallo "No se pudo leer la base. No se ha tocado nada."
decir "Producción tiene ahora: $antes"

decir "Preparando la carpeta de producción"
temporal="$(mktemp -d)"
trap 'rm -rf "$temporal"' EXIT
for archivo in desplegar.sh compose.yml; do
    curl -fsSL "$origen/$archivo" -o "$temporal/$archivo" || fallo "No se pudo descargar $archivo. No se ha tocado nada."
done
bash -n "$temporal/desplegar.sh"
install -d -o "$usuario" -g "$usuario" -m 750 "$carpeta"
install -o root -g root -m 755 "$temporal/desplegar.sh" "$raiz/desplegar.sh"
install -o root -g root -m 644 "$temporal/compose.yml" "$carpeta/compose.yml"
install -o root -g root -m 644 /dev/null "$carpeta/compose.extra.yml"
cat > "$carpeta/compose.extra.yml" << FIN
# El nombre al que apunta Nginx Proxy Manager desde antes de este sistema.
services:
  frontend:
    networks:
      web_network:
        aliases:
          - $nombre_en_proxy
FIN
{
    # Las mismas claves: la base se creó con ellas y de SECRET_KEY depende el cifrado.
    grep -vE '^(AMBIENTE|PROYECTO|IMAGENES|VERSION)=' "$anterior/.env" | tr -d '\r'
    printf '\nAMBIENTE=produccion\nPROYECTO=%s\nIMAGENES=%s\nVERSION=\n' "$proyecto" "$imagenes"
} > "$temporal/env"
install -o "$usuario" -g "$usuario" -m 600 "$temporal/env" "$carpeta/.env"

for parte in backend frontend; do
    docker tag "$imagenes-$parte:$probada" "$imagenes-$parte:$version"
done

# Desde aquí se para la versión del zip.
nuevo() { (cd "$carpeta" && VERSION="$version" docker compose --env-file .env -f compose.yml -f compose.extra.yml "$@" < /dev/null); }
volver() {
    decir "Volviendo a la versión anterior"
    # Primero se para el código nuevo: si se reinicia, vuelve a aplicar la migración.
    nuevo stop frontend celery_worker backend || true
    nuevo up -d --wait db || fallo "La base no arranca. Su copia está en $raiz/copias/produccion"
    if [[ "$(consultar 'SELECT version_num FROM alembic_version')" != "$esquema_antes" ]]; then
        nuevo run --rm --no-deps -T backend alembic downgrade "$esquema_antes" \
            || fallo "No se pudo deshacer la migración. La copia de la base está en $raiz/copias/produccion"
    fi
    nuevo down
    (cd "$anterior" && docker compose -f docker-compose.prod.yml up -d --no-build < /dev/null)
    mv "$carpeta/.env" "$carpeta/.env.fallido"
    for _ in $(seq 1 60); do
        if docker exec "$(contenedor frontend)" wget -q -O /dev/null http://127.0.0.1:8080/api/v1/public/vacantes 2> /dev/null; then
            fallo "$version no funcionó. Producción sigue con la versión anterior: $(contar)"
        fi
        sleep 2
    done
    fallo "$version no funcionó y la anterior no responde. La copia de la base está en $raiz/copias/produccion"
}

decir "Cambiando a $version. La web se corta alrededor de un minuto"
if ! runuser -u "$usuario" -- "$raiz/desplegar.sh" produccion "$version" < /dev/null; then
    volver
fi

despues="$(contar)"
decir "Producción tiene ahora: $despues"
[[ "$antes" == "$despues" ]] || printf 'AVISO: antes había %s. Si nadie postuló mientras tanto, avisa antes de seguir.\n' "$antes"
decir "Producción está en $version"
