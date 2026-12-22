// Only explicit occupants in every described room are safe to aggregate.
export function refusedRoomPackageGuests(details = {}, category) {
  if (category !== "refused_tour" || details.pricePeriod === "night") return 0;
  const basis = String(details.priceBasis ?? details.priceFor ?? details.pricePer ?? details.priceType ?? "").trim().toLowerCase();
  if (basis && !/^(?:total|tour|package|за пакет|за вс[её] предложение)$/.test(basis)) return 0;
  const accommodation = String(details.accommodation ?? "").trim();
  const rooms = accommodation.split(/(?<![\p{L}])(?:номер|room)(?=\s|\d|[:(]|$)/iu).slice(1);
  if (rooms.length < 2) return 0;

  let guests = 0;
  for (const room of rooms) {
    const occupants = [...room.matchAll(/(?<![\d\p{L}])(\d{1,2})\s*(?:взр(?:осл[а-яё]*)?|реб[а-яё]*|дет[а-яё]*|adt|adl|adults?|chd|children|child)(?![\p{L}])/giu)];
    if (!occupants.length) return 0;
    guests += occupants.reduce((sum, match) => sum + Number(match[1]), 0);
  }
  return guests > 1 && guests <= 100 ? guests : 0;
}
