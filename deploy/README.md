# Despliegue

Aquí se documenta cómo llega cada aplicación al servidor. Se empieza por Fichar (el ATS).

| Archivo | Para qué |
|---|---|
| [01-estado-actual.md](01-estado-actual.md) | Cómo se despliega hoy y qué falla |
| [02-propuesta.md](02-propuesta.md) | Desarrollo y producción con GitHub, y en qué orden |
| [03-activar.md](03-activar.md) | Los pasos para ponerlo en marcha y el día a día |
| [VERSIONES.md](VERSIONES.md) | Qué versión se subió y cuándo |
| [inventario-servidor.sh](inventario-servidor.sh) | Describe el servidor sin cambiar nada |
| [compose.yml](compose.yml), [servidor.env.example](servidor.env.example) | Lo que va en cada carpeta del servidor |
| [preparar-desarrollo.sh](preparar-desarrollo.sh) | Prepara el servidor para el ambiente de desarrollo |
| [pasar-a-produccion.sh](pasar-a-produccion.sh) | Pasa producción del zip al sistema nuevo, una sola vez |
| [desplegar.sh](desplegar.sh) | Pone una versión en un ambiente: copia, arranca, comprueba y vuelve atrás |
| [copia-completa.sh](copia-completa.sh) | Copia base, archivos y claves, y comprueba que se restaura |
| [pruebas.sh](pruebas.sh) | Las pruebas del backend dentro de la imagen |
| [entrega.yml](../.github/workflows/entrega.yml) | El flujo de GitHub Actions |

**Producción está en `v1.0.0`** y desarrollo se despliega solo con cada push a `develop`. Falta
el dominio de desarrollo.
La copia completa de producción se hizo el 2026-12-22. A producción se sube a mano, en el servidor.

Aquí no se escriben contraseñas, claves, usuarios del servidor ni la salida del inventario: el
repositorio es público.
