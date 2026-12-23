import { Modal } from '@/components/common/Modal'
import { PoliticaPrivacidadContenido } from './PoliticaPrivacidadContenido'

/** Se abre desde el hipervínculo de la casilla "acepto la política de privacidad" en
 * el formulario de postulación: así se lee ahí mismo, sin perder lo ya llenado. */
export function PoliticaPrivacidadModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} title="Política de privacidad para postulantes" wide>
      <PoliticaPrivacidadContenido />
    </Modal>
  )
}
