// Keep stable component keys and historical quotes. Applicability only controls
// which generated placeholders are requirements; it never deletes a quotation.
function programmeScope(rows, project) {
  return rows.map(row => {
    const label = String(row.context.item_label || row.context.selected_values.join(', '));
    const option = /\boption\b|альтернатив|alternative|только при необходимости|only if|вариант без съ[её]мки/i.test(label);
    const named = Boolean(row.context.item_label);
    const day = project.days[row.day_number - 1] || {};
    const text = [day.daytime, day.evening].filter(Boolean).join('\n');
    const visit = /walk|visit|sightseeing|excursion|прогул|посет|осмотр|экскурс/i.test(text);
    const flight = /airport|аэропорт|рейс|flight/i.test(text);
    const farewell = /at home|дома|uyda|свободное личное время|free personal time/i.test(text);
    let applies = true;
    if (!named && text.trim()) {
      if (/halal|халяль|халал|вегетариан|vegetarian|диетическ/i.test(label)) applies = false;
      else if (/мастер.класс|workshop|master.?class/i.test(label)) applies = /мастер.класс|workshop|master.?class/i.test(text);
      else if (/шоу|мероприятия|shows|events/i.test(label)) applies = /bollywood|болливуд|шоу|представлен|show|performance|concert|концерт/i.test(text);
      else if (row.kind === 'entry_fees') applies = (!farewell || visit) && /ticket|admission|входн|билет|tomb|гробниц|nursery|н[её]рсери|mehtab|мехтаб|mahal|махал|museum|музе|fort\b|форт|palace|дворец/i.test(text);
      else if (row.kind === 'guide') applies = visit || /guide|гид|сопровожд/i.test(text);
      else if (row.kind === 'photo') {
        applies = /фото|съ[её]м|photo|shoot|видео|video/i.test(text) && (!farewell || /фотосесси|photo.?shoot|filming session/i.test(text));
      } else if (row.kind === 'transport' && /междугород|intercity/i.test(label)) {
        applies = /переезд|по пути|путь в|drive|expressway|road transfer/i.test(text) || (!flight && /[-–—→]/.test(day.city || ''));
      } else if (row.kind === 'transport' && /по городу|city transport/i.test(label)) applies = visit;
    }
    const applicability = option ? 'optional' : applies ? 'programme' : 'not_in_programme';
    return {...row, applicability, selected: row.selected && applicability === 'programme', context: {...row.context, applicability}};
  });
}
module.exports = {programmeScope};
