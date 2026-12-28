/** "lun, 5 ene 2027, 10:30", en la hora de quien mira la pantalla. */
export function fechaYHora(iso: string): string {
  return new Date(iso).toLocaleString('es-EC', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}

/** Fecha y hora locales, tal como las esperan `<input type="date">` y `type="time"`. */
export function paraInputs(fecha: Date): { dia: string; hora: string } {
  const dos = (n: number) => String(n).padStart(2, '0')
  return {
    dia: `${fecha.getFullYear()}-${dos(fecha.getMonth() + 1)}-${dos(fecha.getDate())}`,
    hora: `${dos(fecha.getHours())}:${dos(fecha.getMinutes())}`,
  }
}
