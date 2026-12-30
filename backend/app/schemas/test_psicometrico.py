from pydantic import BaseModel


class TestPsicometricoOut(BaseModel):
    # Se llama "Test" por el dominio: esto evita que pytest lo tome por una prueba.
    __test__ = False

    documento_url: str
    idoneo: bool
    porcentaje: int
