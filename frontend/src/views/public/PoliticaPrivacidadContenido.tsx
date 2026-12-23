/**
 * El texto lo entregó la institución para este documento: no es un placeholder a
 * completar después, es la política vigente. Vive aquí (no en un CMS) porque no hay
 * pantalla de edición para esto todavía y cambia con muy poca frecuencia.
 *
 * Es el cuerpo solo, sin la cabecera de página: lo usan tanto la página completa
 * (`PoliticaPrivacidadView`) como el modal que se abre desde el formulario de
 * postulación (`PoliticaPrivacidadModal`), para no mantener el texto en dos sitios.
 */
export function PoliticaPrivacidadContenido() {
  return (
    <div className="space-y-6 text-sm leading-relaxed text-slate-700">
      <p className="text-slate-600">
        Esta política explica cómo la ANAI trata tus datos personales cuando participas en una
        convocatoria interna o externa de empleo a través de su sistema de selección (ATS).
      </p>

      <section>
        <h2 className="text-base font-semibold text-slate-900">Responsable del tratamiento</h2>
        <p className="mt-2">
          La Academia Naval Almirante Illingworth S. A. ANAI, con RUC 0990095345001, es responsable
          del tratamiento de tus datos. Su domicilio legal está en la Av. José A. Gómez Gault, km 8½
          vía a Daule, Guayaquil, Ecuador.
        </p>
        <p className="mt-2">
          Teléfono (+593 4) 370 3300 · Correo{' '}
          <a href="mailto:protecciondatospersonales@anai.edu.ec" className="text-brand-600 hover:underline">
            protecciondatospersonales@anai.edu.ec
          </a>
          .
        </p>
      </section>

      <section>
        <h2 className="text-base font-semibold text-slate-900">Qué datos tratamos y de dónde provienen</h2>
        <p className="mt-2">
          Registramos en la base de datos del ATS tus nombres, apellidos, número de identificación,
          datos de contacto, hoja de vida, formación, experiencia laboral y las respuestas y
          documentos que aportas. También registramos las etapas y los resultados de tu postulación.
        </p>
        <p className="mt-2">
          Obtenemos los datos del formulario y de los archivos que nos envías. Talento Humano también
          puede incorporar una hoja de vida que hayas remitido por otro canal institucional para esa
          convocatoria. Si obtenemos datos de otra fuente, te facilitaremos este aviso y te indicaremos
          su origen en el primer contacto contigo o dentro de los 30 días siguientes a su obtención, lo
          que ocurra primero.
        </p>
      </section>

      <section>
        <h2 className="text-base font-semibold text-slate-900">Para qué usamos tus datos</h2>
        <p className="mt-2">
          Usamos tus datos para registrar tu postulación, comprobar los requisitos del cargo, evaluar
          tu perfil, coordinar las etapas del proceso y comunicarnos contigo. La base legal son las
          gestiones previas a una decisión de contratación o a un cambio en tu relación laboral que
          solicitas al postularte (art. 7, numeral 5, de la Ley Orgánica de Protección de Datos
          Personales). Cuando la ley nos exija tratar determinados datos, aplicaremos esa obligación
          como base legal (art. 7, numeral 2).
        </p>
        <p className="mt-2">
          Si faltan datos requeridos, puede que el sistema no permita enviar tu postulación o que
          Talento Humano no pueda verificar un requisito. Los datos inexactos pueden dificultar el
          contacto o afectar la evaluación. Si eres seleccionado, los datos necesarios pasarán a tu
          expediente laboral para formalizar y gestionar la relación de trabajo.
        </p>
        <p className="mt-2">
          Si una etapa incluye evaluaciones técnicas o psicométricas, te informaremos antes de
          realizarlas sobre los datos que se recogerán, su uso y quién podrá acceder a los resultados.
        </p>
      </section>

      <section>
        <h2 className="text-base font-semibold text-slate-900">Respuestas en video</h2>
        <p className="mt-2">
          En las convocatorias internas que incluyan preguntas en video, el comité de selección
          revisará el contenido de las grabaciones que envíes como parte de la evaluación. Dispones de
          60 segundos en total para responder. Antes de grabar, la ANAI solicitará tu consentimiento
          para tratar tu imagen y tu voz con esta finalidad. El formulario permite enviar tu
          postulación aunque dejes las preguntas en video sin responder.
        </p>
      </section>

      <section>
        <h2 className="text-base font-semibold text-slate-900">
          Lectura de la hoja de vida y preselección
        </h2>
        <p className="mt-2">
          El ATS extrae automáticamente datos de tu hoja de vida para completar el formulario o
          registrar una postulación recibida por Talento Humano. Revisa los datos extraídos antes de
          enviar tu postulación.
        </p>
      </section>

      <section>
        <h2 className="text-base font-semibold text-slate-900">Quién puede acceder a tus datos</h2>
        <p className="mt-2">
          El acceso se limita al personal autorizado de Talento Humano, a los miembros del comité de
          selección y al personal técnico que lo necesite para operar el sistema. Quienes acceden a
          los datos deben guardar confidencialidad. La ANAI puede entregar los datos que una autoridad
          competente requiera conforme a la ley.
        </p>
      </section>

      <section>
        <h2 className="text-base font-semibold text-slate-900">
          Por cuánto tiempo conservamos tus datos
        </h2>
        <p className="mt-2">
          Conservamos el expediente durante el proceso y por 2 años desde el cierre de la convocatoria
          para atender consultas o revisiones. Conservamos las grabaciones durante 2 años desde el
          cierre. Al vencer cada plazo, eliminamos los datos de forma segura, salvo que debamos
          conservarlos por una obligación legal o para atender una reclamación.
        </p>
      </section>

      <section>
        <h2 className="text-base font-semibold text-slate-900">Tus derechos y cómo ejercerlos</h2>
        <p className="mt-2">
          Puedes solicitar acceso, rectificación, actualización, eliminación, oposición, anulación o
          limitación del tratamiento, según corresponda. También puedes pedir la portabilidad para
          recibir tus datos en un formato reutilizable o enviarlos a otro responsable cuando proceda.
          Puedes retirar tu consentimiento en cualquier momento a través de los canales que se indican
          a continuación.
        </p>
        <p className="mt-2">
          Puedes ejercer tus derechos o presentar un reclamo ante la ANAI en{' '}
          <a href="mailto:protecciondatospersonales@anai.edu.ec" className="text-brand-600 hover:underline">
            protecciondatospersonales@anai.edu.ec
          </a>{' '}
          o en el domicilio indicado. Incluye tus nombres y apellidos, cédula o pasaporte, un medio
          para recibir notificaciones, el derecho que deseas ejercer y los datos a los que se refiere
          la solicitud. Adjunta un documento que acredite tu identidad o representación.
        </p>
      </section>
    </div>
  )
}
