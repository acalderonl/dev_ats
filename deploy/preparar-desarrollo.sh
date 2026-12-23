#!/usr/bin/env bash
#
# Prepara el servidor para recibir el ambiente de desarrollo. Se ejecuta una vez, y
# repetirlo es seguro: no pisa las claves ya creadas. No toca producción.
#
#     sudo bash preparar-desarrollo.sh CORREO 'CLAVE-PUBLICA'
#
# CORREO es el del primer administrador de desarrollo. CLAVE-PUBLICA es la línea entera
# del archivo .pub que usará GitHub.

set -euo pipefail

raiz=/opt/apps/ats
carpeta="$raiz/desarrollo"
usuario=despliegue
origen="${ORIGEN:-https://raw.githubusercontent.com/acalderonl/dev_ats/develop/deploy}"

decir() { printf '==> %s\n' "$1"; }
fallo() { printf '!! %s\n' "$1" >&2; exit 1; }

[[ $EUID -eq 0 ]] || fallo "Ejecútalo con sudo"
correo="${1:-}"
clave="${2:-}"
[[ "$correo" =~ ^[^[:space:]@\|\&\\]+@[^[:space:]@\|\&\\]+\.[a-zA-Z]+$ ]] || fallo "Falta el correo del administrador"
# Una sola línea y con esta forma: va a authorized_keys, donde otra línea sería otra puerta.
[[ "$clave" =~ ^ssh-ed25519\ [A-Za-z0-9+/=]+(\ [A-Za-z0-9@._-]+)?$ ]] || fallo "La clave pública no tiene la forma esperada (ssh-ed25519 ...)"
docker network inspect web_network > /dev/null 2>&1 || fallo "No existe la red web_network de Nginx Proxy Manager"

if [[ -z "$(swapon --show --noheadings)" && ! -e /swapfile ]]; then
    decir "Añadiendo 2 GB de memoria de intercambio"
    fallocate -l 2G /swapfile
    chmod 600 /swapfile
    mkswap /swapfile > /dev/null
    swapon /swapfile
    grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

if ! id "$usuario" > /dev/null 2>&1; then
    decir "Creando el usuario $usuario"
    useradd --create-home --shell /bin/bash "$usuario"
fi
usermod -aG docker "$usuario"

decir "Descargando los archivos"
temporal="$(mktemp -d)"
trap 'rm -rf "$temporal"' EXIT
for archivo in desplegar.sh compose.yml servidor.env.example; do
    curl -fsSL "$origen/$archivo" -o "$temporal/$archivo" || fallo "No se pudo descargar $archivo"
done
bash -n "$temporal/desplegar.sh"
install -d -o "$usuario" -g "$usuario" -m 750 "$raiz" "$carpeta"
install -o root -g root -m 755 "$temporal/desplegar.sh" "$raiz/desplegar.sh"
install -o root -g root -m 644 "$temporal/compose.yml" "$carpeta/compose.yml"

if [[ -f "$carpeta/.env" ]]; then
    decir "Las claves de desarrollo ya existían: no las toco"
else
    decir "Generando claves propias para desarrollo"
    aleatorio() { head -c 64 /dev/urandom | base64 -w0 | tr -d '+/=' | cut -c1-48; }
    install -o "$usuario" -g "$usuario" -m 600 /dev/null "$carpeta/.env"
    sed -e "s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=$(aleatorio)|" \
        -e "s|^SECRET_KEY=.*|SECRET_KEY=$(aleatorio)|" \
        -e "s|^MINIO_ROOT_PASSWORD=.*|MINIO_ROOT_PASSWORD=$(aleatorio)|" \
        -e "s|^ADMIN_INICIAL_EMAIL=.*|ADMIN_INICIAL_EMAIL=$correo|" \
        -e "s|^ADMIN_INICIAL_PASSWORD=.*|ADMIN_INICIAL_PASSWORD=$(aleatorio | cut -c1-20)|" \
        "$temporal/servidor.env.example" > "$carpeta/.env"
fi

decir "Autorizando la clave de GitHub, solo para desplegar en desarrollo"
casa="$(getent passwd "$usuario" | cut -d: -f6)"
install -d -o "$usuario" -g "$usuario" -m 700 "$casa/.ssh"
autorizadas="$casa/.ssh/authorized_keys"
[[ -f "$autorizadas" ]] || install -o "$usuario" -g "$usuario" -m 600 /dev/null "$autorizadas"
linea="restrict,command=\"$raiz/desplegar.sh desarrollo\" $clave"
grep -qxF "$linea" "$autorizadas" || printf '%s\n' "$linea" >> "$autorizadas"

decir "Listo. Identidad del servidor, para el secreto SSH_HUELLA_SERVIDOR (no es confidencial):"
cut -d' ' -f1,2 /etc/ssh/ssh_host_ed25519_key.pub
