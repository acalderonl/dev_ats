# Propuesta: dos ambientes con GitHub

> Estado: **opción B aceptada el 2026-12-22**. Escrita y ensayada en local; sin activar.
> Los pasos están en `03-activar.md`.

## Recomendación

Dos ramas, dos carpetas y dos dominios, como planteaste, con un cambio: **no programar dentro del
servidor**. Se programa en el equipo, y GitHub compila y despliega.

```
equipo → rama de trabajo → develop ──(automático)──→ desarrollo   dev-anai.fichar.ec
                              │
                              └→ main → etiqueta v1.2.0 ──→ producción   anai.fichar.ec
```

| | Desarrollo | Producción |
|---|---|---|
| Rama | `develop` | `main` |
| Se despliega | Con cada push, si pasan las pruebas | Al crear una versión (`v1.2.0`) |
| Carpeta | `/opt/apps/ats/desarrollo` | `/opt/apps/ats/produccion` |
| Dominio (a crear) | `dev-anai.fichar.ec` | `anai.fichar.ec` |
| Base, archivos y claves | Propios, con datos inventados | Propios |

En cada carpeta del servidor solo hay un `docker-compose.yml` y un `.env`. El código no vive ahí:
llega dentro de una imagen ya compilada.

### Por qué no programar en el servidor

- Un cambio hecho ahí y no guardado en git se pierde en el siguiente despliegue.
- Un error de memoria o de disco afecta a todas las aplicaciones de la máquina.
- El equipo ya levanta el sistema completo con recarga en caliente.

Si hace falta tocar algo allí, se usa VS Code por SSH, solo en desarrollo y siempre con commit.

## Las alternativas

| | A. Git en el servidor | **B. GitHub compila** | C. Dos servidores |
|---|---|---|---|
| Cómo | Dos carpetas clonadas; `git pull` y compilar allí | GitHub Actions crea la imagen y el servidor la descarga | Como B, con desarrollo en otra máquina |
| Carga en el servidor | Alta al compilar | Baja | La más baja |
| Volver atrás | Recompilar la versión vieja | Arrancar la imagen anterior | Igual que B |
| Coste extra | Ninguno | Ninguno o muy bajo | Otra máquina al mes |
| Esfuerzo inicial | Bajo | Medio | Alto |

**B** es la elegida: evita compilar en una máquina compartida y sirve de molde para las demás
aplicaciones. Se pasa a **C** si el inventario muestra que no hay memoria para dos ambientes.

## Un despliegue a producción

1. Pasan las pruebas.
2. Se guarda una copia de la base, también fuera de la máquina.
3. El servidor descarga la imagen de esa versión y arranca.
4. Se comprueba que la API responde. Si no, vuelve la imagen anterior.
5. Se anota en `VERSIONES.md`.

Volver atrás cambia el código, **no la base**. Si la versión trae una migración que borra o
transforma datos, hay que restaurar la copia: por eso el paso 2 no se salta.

## Orden de trabajo

| Fase | Qué | Riesgo para producción |
|---|---|---|
| 0 | Inventario del servidor. **Hecho** | Ninguno |
| 1 | Copia completa de base y archivos, y **probar que se restaura**. **Hecha el 2026-12-22**; los archivos se copian, su restauración no se ha probado | Ninguno |
| 2 | Crear `develop` a partir de lo que está en producción y poner `main` al día. **`develop` hecho** | Ninguno |
| 3 | Compose sin nombres fijos y con nombre de proyecto explícito. **Hecho** | Ninguno |
| 4 | GitHub Actions: pruebas e imágenes. **Hecho** | Ninguno |
| 5 | Levantar desarrollo. **Hecho el 2026-12-22**; falta el dominio | Bajo: comparte memoria |
| 6 | Pasar producción al sistema nuevo, conservando sus volúmenes | **El único delicado**: con copia y en horario acordado |
| 7 | Repetir con las otras aplicaciones, una por una | Por aplicación |

El zip sigue sirviendo hasta terminar la fase 6.

## Decisiones pendientes

1. **¿Repositorio público o privado?** Recomiendo privado. En el plan gratuito, GitHub no permite
   proteger ramas de un repositorio privado; por eso producción se dispara con una etiqueta de
   versión y no depende de esa protección.
2. **Dominio de desarrollo.** Propongo `dev-anai.fichar.ec`.
