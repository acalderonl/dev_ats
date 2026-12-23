#!/usr/bin/env bash
#
# Copia completa del ATS: la base, los archivos de los candidatos y el `.env`. No para ni
# cambia la aplicación. La copia se comprueba sola: restaura la base en un contenedor
# temporal y compara cuántas filas tiene cada tabla con la original.
#
#     bash copia-completa.sh [proyecto]
#
# El resultado lleva datos personales y contraseñas: no va a un repositorio ni a una
# carpeta sincronizada.

set -euo pipefail
umask 077

proyecto="${1:-anai-ats}"
imagen=postgres:16-alpine
destino="${CARPETA_COPIAS:-$HOME/copias-ats}"
nombre="completa-$(date +%Y%m%d-%H%M%S)"
temporal="ats-comprobar-copia-$$"

decir() { printf '==> %s\n' "$1"; }
fallo() { printf '\n!! %s\n' "$1" >&2; exit 1; }

DOCKER=(docker)
docker info > /dev/null 2>&1 || DOCKER=(sudo docker)

limpiar() { "${DOCKER[@]}" rm -fv "$temporal" > /dev/null 2>&1 || true; }
trap limpiar EXIT

base="$("${DOCKER[@]}" ps -q --filter "label=com.docker.compose.project=$proyecto" --filter label=com.docker.compose.service=db)"
[[ -n "$base" ]] || fallo "No hay una base en marcha en el proyecto $proyecto"
usuario="$("${DOCKER[@]}" exec "$base" printenv POSTGRES_USER)"
bd="$("${DOCKER[@]}" exec "$base" printenv POSTGRES_DB)"

mkdir -p "$destino/$nombre"
cd "$destino/$nombre"

contar_filas() {
    "${DOCKER[@]}" exec "$1" psql -U "$usuario" -d "$bd" -v ON_ERROR_STOP=1 -tA -F ' ' -c "
        SELECT table_name, (xpath('/row/c/text()', query_to_xml(
            format('SELECT count(*) AS c FROM %I.%I', table_schema, table_name), false, true, '')))[1]::text
        FROM information_schema.tables
        WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY 1"
}

decir "Copiando la base"
contar_filas "$base" > filas.txt
"${DOCKER[@]}" exec "$base" pg_dump -U "$usuario" "$bd" | gzip > base.sql.gz

for volumen in minio_data media_data; do
    "${DOCKER[@]}" volume inspect "${proyecto}_$volumen" > /dev/null 2>&1 || continue
    decir "Copiando los archivos de $volumen"
    "${DOCKER[@]}" run --rm -v "${proyecto}_$volumen:/datos:ro" "$imagen" tar -C /datos -cf - . | gzip > "$volumen.tar.gz"
    # `.minio.sys` son datos internos que cambian solos: no cuentan para comparar.
    hay="$("${DOCKER[@]}" run --rm -v "${proyecto}_$volumen:/datos:ro" "$imagen" find /datos -type f ! -path '*/.minio.sys/*' | wc -l)"
    copiados="$(tar -tzvf "$volumen.tar.gz" | grep '^-' | grep -vc '/\.minio\.sys/' || true)"
    [[ "$((hay))" == "$((copiados))" ]] || fallo "$volumen: hay $hay archivos y se copiaron $copiados. Repite la copia."
    decir "$volumen: $((copiados)) archivos"
done

carpeta="$("${DOCKER[@]}" inspect "$base" --format '{{index .Config.Labels "com.docker.compose.project.working_dir"}}')"
if [[ -r "$carpeta/.env" ]]; then
    cp "$carpeta/.env" configuracion.env
elif sudo -n test -f "$carpeta/.env" 2> /dev/null; then
    # La copia tiene que quedar a nombre de quien ejecuta, no de root.
    # shellcheck disable=SC2024
    sudo cat "$carpeta/.env" > configuracion.env
else
    decir "AVISO: no se pudo copiar $carpeta/.env. Sin su SECRET_KEY no se descifran las credenciales guardadas."
fi

decir "Comprobando que la base se puede restaurar"
"${DOCKER[@]}" run -d --name "$temporal" -e POSTGRES_USER="$usuario" -e POSTGRES_PASSWORD=temporal -e POSTGRES_DB="$bd" "$imagen" > /dev/null
listo=""
for _ in $(seq 1 60); do
    # Por TCP: durante la inicialización, Postgres solo escucha en el socket local.
    if "${DOCKER[@]}" exec "$temporal" pg_isready -q -h 127.0.0.1 -U "$usuario" -d "$bd"; then
        listo=si
        break
    fi
    sleep 1
done
[[ -n "$listo" ]] || fallo "No arrancó la base temporal"
gunzip -c base.sql.gz | "${DOCKER[@]}" exec -i "$temporal" psql -q -U "$usuario" -d "$bd" -v ON_ERROR_STOP=1 > /dev/null
contar_filas "$temporal" > filas-restauradas.txt
if ! diff filas.txt filas-restauradas.txt; then
    fallo "La copia no coincide con la base. Si alguien estaba usando la aplicación, repite."
fi
rm filas-restauradas.txt

sha256sum -- * > SHA256SUMS
cd ..
tar -cf "$nombre.tar" "$nombre"

decir "Copia correcta: $(wc -l < "$nombre/filas.txt") tablas, $(awk '{s+=$2} END {print s}' "$nombre/filas.txt") filas"
rm -r "${destino:?}/$nombre"
decir "Archivo: $destino/$nombre.tar ($(du -h "$nombre.tar" | cut -f1))"
decir "Ahora descárgalo: mientras esté solo en este servidor, no protege si se pierde la máquina."
