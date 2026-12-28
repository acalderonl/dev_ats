from pydantic import BaseModel


class TituloRegistrado(BaseModel):
    titulo: str
    institucion: str | None = None
    numero_registro: str
    fecha_registro: str | None = None
    # Tal como lo dice el certificado: «tercer nivel de grado», «cuarto nivel»...
    nivel: str | None = None


class CertificadoDeTitulo(BaseModel):
    """Lo que dice el certificado oficial. Es lo que se guarda en la postulación."""

    nombre: str
    emitido_en: str | None = None
    titulos: list[TituloRegistrado]


class ValidacionDeTituloOut(BaseModel):
    """El veredicto para el candidato. Un archivo equivocado no es un error HTTP: es una
    respuesta normal que la pantalla enseña con su motivo, y ese archivo no se guarda."""

    valido: bool
    motivo: str | None = None
    mensaje: str
    url: str | None = None
    titulos: list[TituloRegistrado] = []
