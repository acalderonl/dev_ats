# Activar el despliegue desde GitHub

Se hace una vez. Primero desarrollo; producción solo cuando desarrollo lleve unos días bien.

## 1. En GitHub: la rama `develop`

Al subirla, GitHub construye, prueba y publica las imágenes. **No despliega nada** hasta el paso 4.

## 2. En el servidor: preparar desarrollo

Hay sitio para un segundo ambiente (ver `01-estado-actual.md`).

```bash
sudo useradd --create-home --shell /bin/bash despliegue
sudo usermod -aG docker despliegue
sudo mkdir -p /opt/apps/ats/desarrollo /opt/apps/ats/produccion
```

Se copian `desplegar.sh` a `/opt/apps/ats/`, y `compose.yml` y `servidor.env.example` (como
`.env`) a `/opt/apps/ats/desarrollo/`. Se rellenan las claves del `.env`, **nuevas**, y después:

```bash
sudo chmod 600 /opt/apps/ats/desarrollo/.env
sudo chown -R despliegue:despliegue /opt/apps/ats
```

## 3. La clave de GitHub

Una clave por ambiente. La de desarrollo no puede tocar producción, y ninguna abre una consola:
solo ejecutan el script. Se crea en el equipo, sin contraseña porque la usa un robot:

```powershell
ssh-keygen -t ed25519 -f "$env:USERPROFILE\.ssh\ats_desarrollo" -C "github-desarrollo"
```

En el servidor, la parte pública (`.pub`) va en `/home/despliegue/.ssh/authorized_keys`, en una
sola línea y con este comienzo:

```
restrict,command="/opt/apps/ats/desplegar.sh desarrollo" ssh-ed25519 AAAA... github-desarrollo
```

## 4. En GitHub: secretos e interruptor

**Settings → Environments → New environment → `desarrollo`**, con tres secretos:

| Secreto | Valor |
|---|---|
| `SSH_CLAVE` | El contenido de `ats_desarrollo`, la parte privada |
| `SSH_DESTINO` | `despliegue@` y la IP del servidor |
| `SSH_HUELLA_SERVIDOR` | La IP, un espacio y el contenido de `/etc/ssh/ssh_host_ed25519_key.pub`, leído en el servidor |

Y en **Settings → Secrets and variables → Actions → Variables**: `DESPLIEGUE_DESARROLLO` = `si`.

## 5. El dominio

1. En Cloudflare, un registro A `dev-anai` hacia la IP del servidor.
2. En Nginx Proxy Manager, un host `dev-anai.fichar.ec` → `ats-desarrollo`, puerto `8080`, con
   certificado y una *Access List* con contraseña.

## 6. Producción

Es lo mismo con `produccion`, con cuatro diferencias:

- **Antes**, `copia-completa.sh`, y descargar el resultado fuera del servidor.
- `PROYECTO=anai-ats`, el nombre del proyecto que ya existe, y las claves son las actuales.
- En la primera subida no hay versión anterior: volver atrás es levantar la carpeta de siempre.
- En Nginx Proxy Manager, `anai.fichar.ec` pasa a apuntar a `ats-produccion`, puerto `8080`.

## El día a día

- **Probar algo:** se une la rama de trabajo a `develop`.
- **Sacar una versión:** se une `develop` a `main` y se crea la etiqueta:

```powershell
git tag v1.0.0 origin/main
```

```powershell
git push origin v1.0.0
```

- **Volver a la versión anterior**, en el servidor:

```bash
sudo -u despliegue /opt/apps/ats/desplegar.sh produccion v1.0.0
```

## Lo que conviene saber

- Si la versión nueva no funciona, el script vuelve solo a la anterior. **No lo hace si cambió el
  esquema de la base**: entonces se detiene y dice dónde está la copia.
- Durante la actualización hay un corte: en el ensayo local, alrededor de un minuto.
- Cada despliegue copia **la base**, no los CV, fotos y vídeos. De eso se encarga
  `copia-completa.sh`, a mano. Falta automatizarlo y que la copia salga sola de la máquina.
- Si cambia `compose.yml`, hay que copiarlo a mano al servidor. El despliegue se niega a seguir
  hasta entonces.
- El usuario `despliegue` está en el grupo `docker`, que equivale a administrador. Por eso su clave
  solo puede ejecutar el script.
