// Reserve before sending. A timeout can mean Telegram accepted the message.
async function notifyOnce(db, ticketId, chatId, text, send) {
  const key = [ticketId, String(chatId)];
  const claim = await db.query(
    'INSERT INTO telegram_support_admin_delivery(ticket_id,chat_id) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING ticket_id', key);
  if (!claim.rowCount) return false;
  const result = await send(key[1], text, {
    parse_mode: 'HTML',
    reply_markup: { inline_keyboard: [[
      { text: '👩‍💻 Взять в работу', callback_data: 'support_admin:progress:' + ticketId },
      { text: '✅ Решено', callback_data: 'support_admin:resolved:' + ticketId }
    ]] }
  });
  if (!result?.message_id || String(result.chat?.id) !== key[1]) throw new Error('Unexpected Telegram receipt');
  await db.query('UPDATE telegram_support_admin_delivery SET sent_at=now(),message_id=$3 WHERE ticket_id=$1 AND chat_id=$2', [...key, result.message_id]);
  return true;
}
module.exports = { notifyOnce };
