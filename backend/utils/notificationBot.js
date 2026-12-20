// Login tokens are not notification senders. A service has exactly one bot.
const refused = new Set(['refused_tour', 'refused_hotel', 'refused_flight', 'refused_ticket', 'refused_event_ticket']);
const isRefused = category => refused.has(String(category || '').trim().toLowerCase());

function notificationToken(category, env = process.env) {
  const token = isRefused(category) ? env.TELEGRAM_CLIENT_BOT_TOKEN : env.TELEGRAM_BOT_TOKEN;
  return String(token || '').trim() || null;
}

function notificationChat(bindings, category) {
  const id = isRefused(category)
    ? bindings.telegram_refused_chat_id
    : bindings.telegram_chat_id || bindings.telegram_web_chat_id || bindings.tg_chat_id;
  return id && /^-?\d+$/.test(String(id)) ? String(id) : null;
}

function botCandidates(bindings, category, env = process.env) {
  const token = notificationToken(category, env);
  const chat = notificationChat(bindings, category);
  if (!chat || !token || !/^\d+:/.test(token)) return [];
  return [{ key: isRefused(category) ? 'refused' : 'main', token, chat, botId: token.split(':')[0] }];
}

module.exports = { isRefused, notificationToken, notificationChat, botCandidates };
