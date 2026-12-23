from urllib.parse import quote


def build_share_link(texto: str) -> str:
    """El enlace que abre WhatsApp con el mensaje ya escrito.

    No hay forma de adjuntar una imagen por aquí —WhatsApp no lo admite por URL—, pero
    el texto ya trae el enlace de `/compartir/{slug}` (el de las etiquetas Open Graph,
    no el del formulario): si el texto lo incluye, WhatsApp arma su propia tarjeta con
    imagen, título y descripción al mandar el mensaje, igual que hace con cualquier
    enlace. Es el mismo mecanismo que ya se usa para LinkedIn, aplicado aquí al enlace
    que va dentro del texto en vez de a un parámetro aparte.
    """
    return f"https://api.whatsapp.com/send?text={quote(texto)}"
