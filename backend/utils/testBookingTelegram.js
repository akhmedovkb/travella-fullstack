// Routing is by the recipient's verified sandbox membership, never by the
// booking title, sender, comment or a Telegram ID supplied by the browser.
const ownerCheck = `p.id = cfg.owner_provider_id AND p.is_admin IS TRUE
  AND cfg.bound_chat = p.telegram_chat_id::text`;

async function routeFor(db, role, id) {
  if (!db || !['provider','client'].includes(role) || !id) return null;
  const provider = role === 'provider';
  try {
    const { rows } = await db.query(
      `SELECT cfg.bound_chat FROM tour_test_members m
       JOIN ${provider ? 'providers' : 'clients'} a ON a.id=m.account_id AND lower(a.email)=lower(m.email)
       JOIN tour_test_booking_telegram cfg ON cfg.enabled
       JOIN providers p ON ${ownerCheck}
       WHERE m.kind=$1 AND m.account_id=$2
       ${provider ? 'AND a.type::text=m.supplier_type AND a.id<>cfg.owner_provider_id' : ''}
       LIMIT 1`, [role,id]);
    return rows[0]?.bound_chat || null;
  } catch (err) {
    // Older installations may have no sandbox. Never guess a destination.
    if (err.code !== '42P01') throw err;
    return null;
  }
}

async function ownerSetting(db, id) {
  try {
    const { rows } = await db.query(
      `SELECT cfg.enabled FROM tour_test_booking_telegram cfg
       JOIN providers p ON ${ownerCheck} WHERE p.id=$1`, [id]);
    return rows[0]?.enabled;
  } catch (e) {
    if (e.code !== '42P01') throw e;
  }
}

function toggleHandler(db) {
  return async (req, res) => {
    if (req.user?.role !== 'provider' || !req.user.id) return res.status(403).json({error:'forbidden'});
    const enabled = req.body?.enabled;
    if (typeof enabled !== 'boolean') return res.status(400).json({error:'invalid_setting'});
    try {
      const updated = await db.query(
        `UPDATE tour_test_booking_telegram cfg SET enabled=$2,updated_at=now()
         FROM providers p WHERE ${ownerCheck} AND p.id=$1 RETURNING cfg.enabled`, [req.user.id,enabled]);
      if (!updated.rowCount) return res.status(403).json({error:'forbidden'});
      return res.json({ enabled });
    } catch { return res.status(503).json({error:'unavailable'}); }
  };
}

// No customer details, phone numbers, chat handles, links or payment actions.
function testText(booking, action, target, resend) {
  const labels = {
    request: 'Новая заявка', confirmed: 'Поставщик подтвердил заявку',
    accepted_offer: 'Заказчик принял предложение', rejected: 'Заявка отклонена',
    cancelled_provider: 'Бронь отменена поставщиком', cancelled_requester: 'Бронь отменена заказчиком',
    expired: 'Бронь отменена автоматически. Срок оплаты истёк. Оплата не требуется.',
    paid: 'Оплата зарегистрирована',
  };
  const title = String(booking.serviceTitle || '').slice(0,120)
    .replace(/[\r\n]/g,' ').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  return [
    '<b>ТЕСТ · Заявка №' + booking.id + (resend ? ' · повторное уведомление' : '') + '</b>',
    title, labels[action] || 'Статус изменился',
    target === 'requester' ? 'Для тестового заказчика' : 'Для тестового поставщика',
  ].filter(Boolean).join('\n');
}

module.exports = { routeFor, ownerSetting, toggleHandler, testText };
