# Activar el despliegue desde GitHub

Se hace una vez. Primero desarrollo; producción solo cuando desarrollo lleve unos días bien.

## 1. En GitHub: la rama `develop`

Al subirla, GitHub construye, prueba y publica las imágenes. **No despliega nada** hasta el paso 4.

## 2. La clave de GitHub

Una clave por ambiente. La de desarrollo no puede tocar producción, y ninguna abre una consola:
solo ejecutan el script. Se crea en el equipo, sin contraseña porque la usa un robot:

```powershell
ssh-keygen -t ed25519 -f "$env:USERPROFILE\.ssh\ats_desarrollo" -C "github-desarrollo"
```

La parte pública es la del archivo `.pub`. La otra solo se copia al secreto de GitHub.

## 3. En el servidor: preparar desarrollo

Hay sitio para un segundo ambiente (ver `01-estado-actual.md`). El script crea el usuario
`despliegue`, las carpetas en `/opt/apps/ats`, unas claves propias, 2 GB de memoria de intercambio
y autoriza la clave de GitHub. No toca producción:

```bash
curl -fsSLO https://raw.githubusercontent.com/acalderonl/dev_ats/develop/deploy/preparar-desarrollo.sh
```
```bash
sudo bash preparar-desarrollo.sh CORREO 'CLAVE-PUBLICA'
```

Al terminar muestra la identidad del servidor, que hace falta en el paso siguiente.

## 4. En GitHub: secretos e interruptor

El ambiente `desarrollo` ya existe y solo acepta la rama `develop`. Lleva tres secretos:

| Secreto | Valor |
|---|---|
| `SSH_CLAVE` | El contenido de `ats_desarrollo`, la parte privada |
| `SSH_DESTINO` | `despliegue@` y la IP del servidor |
| `SSH_HUELLA_SERVIDOR` | La IP, un espacio y la identidad que mostró el script |

Y la variable del repositorio `DESPLIEGUE_DESARROLLO` = `si`, que enciende el despliegue.

## 5. El dominio

1. En Cloudflare, un registro A `dev-anai` hacia la IP del servidor.
2. En Nginx Proxy Manager, un host `dev-anai.fichar.ec` → `ats-desarrollo`, puerto `8080`, con
   certificado. Para limitar quién entra, una *Access List* **por IP, no con contraseña**: la
   contraseña del proxy y la sesión del ATS usan la misma cabecera (`Authorization`) y chocan.

## 6. Producción

`pasar-a-produccion.sh` cambia el despliegue por zip por el nuevo, una sola vez:

```bash
sudo bash pasar-a-produccion.sh v1.0.0 sha-COMMIT
```

- Usa la imagen que ya funciona en desarrollo; `sha-COMMIT` dice cuál.
- Conserva base, archivos y claves (`PROYECTO=anai-ats`), y copia la base antes.
- No hay que tocar Nginx Proxy Manager: `compose.extra.yml` mantiene el nombre `ats_web_frontend`.
- Si falla, deshace la migración y vuelve a levantar la versión del zip.
- 🔴 Después **no se vuelve a usar** `docker compose` en `/opt/apps/anai-ats`: levantaría la versión
  vieja sobre la misma base.

Para que GitHub despliegue también en producción faltará su propia clave, los tres secretos en un
ambiente `produccion` y la variable `DESPLIEGUE_PRODUCCION` = `si`.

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
