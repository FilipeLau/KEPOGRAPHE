// Data local (YYYY-MM-DD) no fuso do dispositivo.
// Evita o bug de toISOString(), que devolve a data em UTC e "adianta" o dia à noite no Brasil.
export function getLocalIsoDate(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
