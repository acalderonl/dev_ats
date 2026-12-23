#!/usr/bin/env bash
#
# Inventario del servidor. SOLO LEE: no instala, no reinicia, no borra nada.
# De los .env muestra los nombres de las variables, nunca sus valores.
#
#     bash inventario-servidor.sh | tee inventario.txt
#
# El resultado describe el servidor: no subirlo a un repositorio público.

set -u

titulo() { printf '\n===== %s =====\n' "$1"; }

# En el servidor el usuario puede no estar en el grupo docker.
DOCKER=(docker)
docker info >/dev/null 2>&1 || DOCKER=(sudo docker)

titulo "MAQUINA"
date
grep PRETTY_NAME /etc/os-release 2>/dev/null
nproc
free -h 2>/dev/null
df -h / 2>/dev/null

titulo "DOCKER"
"${DOCKER[@]}" version --format 'servidor {{.Server.Version}}'
"${DOCKER[@]}" compose version
"${DOCKER[@]}" system df

titulo "PROYECTOS COMPOSE (el nombre decide que volumenes se usan)"
"${DOCKER[@]}" compose ls -a

titulo "CONTENEDORES"
"${DOCKER[@]}" ps -a --format 'table {{.Names}}\t{{.Label "com.docker.compose.project"}}\t{{.Label "com.docker.compose.project.working_dir"}}\t{{.Image}}\t{{.Status}}\t{{.Ports}}'

titulo "MEMORIA POR CONTENEDOR"
"${DOCKER[@]}" stats --no-stream --format 'table {{.Name}}\t{{.MemUsage}}\t{{.CPUPerc}}'

titulo "VOLUMENES"
"${DOCKER[@]}" volume ls

titulo "RED web_network (nombres con los que se ve cada contenedor)"
for c in $("${DOCKER[@]}" network inspect web_network --format '{{range .Containers}}{{.Name}} {{end}}' 2>/dev/null); do
    printf '%s -> ' "$c"
    "${DOCKER[@]}" inspect "$c" --format '{{with index .NetworkSettings.Networks "web_network"}}{{.Aliases}}{{end}}'
done

titulo "DOMINIOS EN NGINX PROXY MANAGER"
npm="$("${DOCKER[@]}" ps --format '{{.Names}} {{.Image}}' | grep -i 'nginx-proxy-manager' | head -1 | cut -d' ' -f1)"
if [[ -n "$npm" ]]; then
    # Las comillas simples van a proposito: se expande dentro del contenedor.
    # shellcheck disable=SC2016
    "${DOCKER[@]}" exec "$npm" sh -c 'grep -HE "server_name|set \\\$(server|port) " /data/nginx/proxy_host/*.conf'
else
    echo "No se encontro el contenedor"
fi

titulo "CARPETAS DE LAS APLICACIONES"
carpetas="$("${DOCKER[@]}" ps -a --format '{{.Label "com.docker.compose.project.working_dir"}}' | sort -u)"
while IFS= read -r carpeta; do
    [[ -n "$carpeta" && -d "$carpeta" ]] || continue
    echo "--- $carpeta"
    if [[ -d "$carpeta/.git" ]]; then
        git -c safe.directory='*' -C "$carpeta" log -1 --format='git: %h %cI %s'
    else
        echo "git: no (copia por zip)"
    fi
    find "$carpeta" -maxdepth 2 -name '.env*' ! -name '*.example' 2>/dev/null | while IFS= read -r env; do
        echo "variables de $env:"
        grep -oE '^[A-Za-z_][A-Za-z0-9_]*=' "$env" | tr -d '=' | sed 's/^/    /'
    done
done <<< "$carpetas"

titulo "MIGRACION APLICADA EN EL ATS"
"${DOCKER[@]}" exec ats_python_backend alembic current 2>/dev/null || echo "No disponible"

titulo "COPIAS DE SEGURIDAD"
ls -lhd "$HOME"/*copias* "$HOME"/*backup* 2>/dev/null || echo "Ninguna carpeta de copias en $HOME"
echo "tareas programadas del usuario: $(crontab -l 2>/dev/null | grep -cvE '^\s*(#|$)')"

titulo "FIN"
