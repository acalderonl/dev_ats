"""Migración de un solo uso: sube a MinIO lo que ya hubiera en el volumen de disco
(`media_data`), con el mismo nombre de objeto que tenía como archivo.

Por qué el mismo nombre: las URLs ya guardadas en la base (`post_imagen_url`,
`cv_documento_url`, `foto_url`...) son `/api/v1/media/posts/<nombre>` o
`/api/v1/archivos/postulantes/<nombre>`. Conservar el nombre es lo que hace que esas
filas sigan resolviendo sin tocar ni una fila de la base.

Se corre a mano, una sola vez, después de levantar `minio`:

    docker compose exec backend python scripts/migrar_a_minio.py
"""

import mimetypes
from pathlib import Path

from app.core.config import get_settings
from app.services.almacenamiento_service import _asegurar_bucket, get_minio_client


def _migrar_carpeta(carpeta: Path, bucket: str) -> int:
    if not carpeta.is_dir():
        print(f"  (no existe {carpeta}, nada que migrar)")
        return 0

    _asegurar_bucket(bucket)
    cliente = get_minio_client()
    migrados = 0
    for archivo in sorted(carpeta.iterdir()):
        if not archivo.is_file():
            continue
        tipo_mime = mimetypes.guess_type(archivo.name)[0] or "application/octet-stream"
        cliente.fput_object(bucket, archivo.name, str(archivo), content_type=tipo_mime)
        migrados += 1
        print(f"  {archivo.name} -> {bucket}")
    return migrados


def main() -> None:
    settings = get_settings()
    raiz = Path(settings.media_root)

    print(f"Bucket público ({settings.minio_bucket_posts}):")
    posts = _migrar_carpeta(raiz / "posts", settings.minio_bucket_posts)

    print(f"Bucket de candidatos ({settings.minio_bucket_postulantes}):")
    postulantes = _migrar_carpeta(raiz / "postulantes", settings.minio_bucket_postulantes)

    print(f"\nListo: {posts} archivo(s) público(s), {postulantes} de candidato(s).")


if __name__ == "__main__":
    main()
