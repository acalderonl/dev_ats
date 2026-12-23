#!/usr/bin/env bash
#
# Corre las pruebas del backend dentro de una imagen ya construida, con su propia base,
# Redis y MinIO. Es lo que usa GitHub Actions, y funciona igual en el equipo:
#
#     bash deploy/pruebas.sh IMAGEN [argumentos de pytest]

set -euo pipefail

imagen="${1:?uso: pruebas.sh IMAGEN [argumentos de pytest]}"
shift
id="ats-pruebas-$$-$RANDOM"

limpiar() {
    docker rm -fv "$id-db" "$id-redis" "$id-minio" > /dev/null 2>&1 || true
    docker network rm "$id" > /dev/null 2>&1 || true
}
trap limpiar EXIT

docker network create "$id" > /dev/null
docker run -d --name "$id-db" --network "$id" --network-alias db \
    -e POSTGRES_USER=ats_user -e POSTGRES_PASSWORD=ats_password -e POSTGRES_DB=ats_db postgres:16-alpine > /dev/null
docker run -d --name "$id-redis" --network "$id" --network-alias redis redis:7-alpine > /dev/null
docker run -d --name "$id-minio" --network "$id" --network-alias minio \
    -e MINIO_ROOT_USER=ats_minio_admin -e MINIO_ROOT_PASSWORD=ats_minio_password bitnamilegacy/minio:latest > /dev/null

listo=""
for _ in $(seq 1 60); do
    # Por TCP: durante la inicialización, Postgres solo escucha en el socket local.
    if docker exec "$id-db" pg_isready -q -h 127.0.0.1 -U ats_user -d ats_db && docker exec "$id-minio" mc ready local > /dev/null 2>&1; then
        listo=si
        break
    fi
    sleep 1
done
[[ -n "$listo" ]] || { echo "La base o MinIO no arrancaron" >&2; exit 1; }

docker run --rm --network "$id" \
    -e DATABASE_URL=postgresql://ats_user:ats_password@db:5432/ats_db \
    "$imagen" python -m pytest -q -p no:cacheprovider "$@"
