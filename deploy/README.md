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
| [desplegar.sh](desplegar.sh) | Pone una versión en un ambiente: copia, arranca, comprueba y vuelve atrás |
| [pruebas.sh](pruebas.sh) | Las pruebas del backend dentro de la imagen |
| [entrega.yml](../.github/workflows/entrega.yml) | El flujo de GitHub Actions |

**Fase actual:** las piezas de GitHub están escritas y ensayadas en local (fases 3 y 4). La rama
`develop` sale de lo que está en producción. Faltan el inventario del servidor (fase 0) y la copia
completa (1).

Aquí no se escriben contraseñas, claves, usuarios del servidor ni la salida del inventario: el
repositorio es público.
