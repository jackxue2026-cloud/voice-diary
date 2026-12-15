/** Sortable, collision-resistant local id (time + randomness). No network, no device identifiers. */
export function newId(now = Date.now()): string {
  const time = now.toString(36).padStart(9, '0');
  let rand = '';
  for (let i = 0; i < 10; i++) rand += Math.floor(Math.random() * 36).toString(36);
  return `${time}${rand}`;
}
