import { Route, Routes } from 'react-router-dom'
import { AppLayout } from '@/components/layout/AppLayout'
import { LoginView } from '@/views/LoginView'
import { DashboardView } from '@/views/DashboardView'
import { CargosView } from '@/views/CargosView'
import { DepartamentosView } from '@/views/DepartamentosView'
import { VacantesView } from '@/views/VacantesView'
import { ConvocatoriasView } from '@/views/ConvocatoriasView'
import { PipelineView } from '@/views/PipelineView'
import { ContactosView } from '@/views/ContactosView'
import { EntrevistasView } from '@/views/EntrevistasView'
import { EvaluacionesView } from '@/views/EvaluacionesView'
import { VerificacionesView } from '@/views/VerificacionesView'
import { UsuariosView } from '@/views/UsuariosView'
import { ConfiguracionView } from '@/views/ConfiguracionView'
import { LinkedInRetornoView } from '@/views/LinkedInRetornoView'
import { PostularView } from '@/views/public/PostularView'
import { VacanteExpiradaView } from '@/views/public/VacanteExpiradaView'
import { PortalEmpleosView } from '@/views/public/PortalEmpleosView'
import { VacanteDetalleView } from '@/views/public/VacanteDetalleView'
import { VacantesInternasView } from '@/views/public/VacantesInternasView'
import { PoliticaPrivacidadView } from '@/views/public/PoliticaPrivacidadView'

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<PortalEmpleosView />} />
      <Route path="/login" element={<LoginView />} />
      <Route path="/vacantes/:slug" element={<VacanteDetalleView />} />
      <Route path="/vacantes-internas" element={<VacantesInternasView />} />
      <Route path="/postular/:slug" element={<PostularView />} />
      <Route path="/vacante-expirada" element={<VacanteExpiradaView />} />
      <Route path="/politica-privacidad" element={<PoliticaPrivacidadView />} />

      <Route element={<AppLayout />}>
        <Route path="/dashboard" element={<DashboardView />} />
        <Route path="/departamentos" element={<DepartamentosView />} />
        <Route path="/cargos" element={<CargosView />} />
        <Route path="/vacantes" element={<VacantesView />} />
        <Route path="/convocatorias" element={<ConvocatoriasView />} />
        <Route path="/pipeline" element={<PipelineView />} />
        <Route path="/contactos" element={<ContactosView />} />
        <Route path="/entrevistas" element={<EntrevistasView />} />
        <Route path="/evaluaciones" element={<EvaluacionesView />} />
        <Route path="/verificaciones" element={<VerificacionesView />} />
        <Route path="/usuarios" element={<UsuariosView />} />
        <Route path="/configuracion" element={<ConfiguracionView />} />
        <Route path="/configuracion/linkedin" element={<LinkedInRetornoView />} />
      </Route>
    </Routes>
  )
}
