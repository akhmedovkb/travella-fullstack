const { randomUUID } = require('crypto');
const { fail, line, calculateProject } = require('../utils/authorTourProject');
const { openSql, agentAccess } = require('../utils/tourInventory');
const { launchSettings, openInterest } = require('../utils/tourLaunch');
const { requireTourAgent } = require('../utils/authorTourAccess');
const { notifyInterest } = require('../utils/authorTourInterestNotifications');
const receipt = `(SELECT n.details || jsonb_build_object('status',n.status,'updated_at',n.updated_at)
 FROM author_tour_interest_telegram n WHERE n.interest_id=i.id AND n.recipient_provider_id=d.owner_provider_id) AS telegram`;
module.exports = function register(router, { pool, run, tx, env }) {
  const organizer = requireTourAgent(pool);
  const project = async (db, req, lock = false) => {
    const p = (
      await db.query(
        'SELECT * FROM author_tour_projects WHERE id=$1 AND owner_provider_id=$2' +
          (lock ? ' FOR UPDATE' : ''),
        [req.params.projectId, req.user.id],
      )
    ).rows[0];
    if (!p) fail('Проект не найден');
    if (lock && p.revision !== Number(req.body.revision)) fail('Обновите версию проекта');
    return p;
  };
  router.get(
    '/projects/:projectId/launch',
    organizer,
    run(async (req, res) => {
      const p = await project(pool, req);
      const card = (
        await pool.query(
          'SELECT status,moderation_status FROM services WHERE id=$1 AND provider_id=$2 AND deleted_at IS NULL',
          [p.marketplace_service_id, req.user.id],
        )
      ).rows[0];
      const departures = (
        await pool.query(
          "SELECT id,active,sales_until::text,snapshot->>'mode' AS mode FROM author_tour_departures WHERE project_id=$1 AND rehearsal_buyers IS NULL AND active AND sales_until>=CURRENT_DATE ORDER BY created_at DESC",
          [p.id],
        )
      ).rows;
      const requests = (
        await pool.query(
          `SELECT i.*,${receipt},d.start_date::text FROM author_tour_interest i JOIN author_tour_departures d ON i.departure_id=d.id WHERE d.project_id=$1 AND d.owner_provider_id=$2 ORDER BY i.created_at DESC`,
          [p.id, req.user.id],
        )
      ).rows;
      res.set('Cache-Control', 'private, no-store').json({
        card,
        departures,
        requests,
        photos: p.images.length,
        revision: p.revision,
        prepared: p.published_revision === p.revision && !!p.publication_snapshot,
      });
    }),
  );
  router.post(
    '/projects/:projectId/launch',
    organizer,
    run(async (req, res) => {
      res.json(
        await tx(async (db) => {
          const p = await project(db, req, true);
          if (req.body.action === 'preview') {
            const card = (
              await db.query(
                'SELECT status,moderation_status,details FROM services WHERE id=$1 AND provider_id=$2 AND deleted_at IS NULL AND category=$3',
                [p.marketplace_service_id, req.user.id, 'author_tour'],
              )
            ).rows[0];
            if (!card || card.details.authorProjectId !== p.id) fail('Сохраните карточку тура');
            if (req.body.public_copy) fail('Проверьте программу проекта');
            return openInterest(db, p, card, req.body);
          }
          if (req.body.action !== 'costs') fail('Unknown action');
          const rows = (await db.query('SELECT * FROM author_tour_requests WHERE project_id=$1', [p.id]))
            .rows;
          const launch = launchSettings(p, rows, req.body);
          const calc = calculateProject({ ...p, launch_options: launch }, rows);
          await db.query(
            'UPDATE author_tour_projects SET launch_options=$1,revision=revision+1,updated_at=NOW() WHERE id=$2',
            [JSON.stringify(launch), p.id],
          );
          return { revision: p.revision + 1, calculation: calc };
        }),
      );
    }),
  );
  router.get(
    '/interest/incoming',
    run(async (req, res) => {
      if (req.user.role !== 'provider') return res.sendStatus(403);
      const rows = await pool.query(
        `SELECT i.*,${receipt},d.snapshot->>'title' AS title,d.start_date::text,p.marketplace_service_id AS service_id
       FROM author_tour_interest i JOIN author_tour_departures d ON d.id=i.departure_id
       JOIN author_tour_projects p ON p.id=d.project_id WHERE d.owner_provider_id=$1 AND p.owner_provider_id=$1
       AND i.status IN ('new','contacted') ORDER BY i.created_at DESC`,
        [req.user.id],
      );
      res.set('Cache-Control', 'private, no-store').json(rows.rows);
    }),
  );
  router.get(
    '/interest',
    run(async (req, res) => {
      const r = await pool.query(
        "SELECT i.*,d.snapshot->>'title' AS title,d.start_date::text, p.marketplace_service_id AS service_id FROM author_tour_interest i JOIN author_tour_departures d ON d.id=i.departure_id JOIN author_tour_projects p ON p.id=d.project_id WHERE i.buyer_kind=$1 AND i.buyer_id=$2 ORDER BY i.created_at DESC",
        [req.user.role, req.user.id],
      );
      res.set('Cache-Control', 'private, no-store').json(r.rows);
    }),
  );
  router.post(
    '/departures/:id/interest',
    run(async (req, res) => {
      if (req.user.role !== 'client' && !(await agentAccess(pool, req.user)))
        return res.status(403).json({ message: 'Войдите как турист или турагент' });
      const data = await tx(async (db) => {
        const d = (
          await db.query(
            `SELECT d.* FROM author_tour_departures d JOIN author_tour_projects p ON p.id=d.project_id JOIN services s ON s.id=p.marketplace_service_id WHERE d.id=$1 AND d.snapshot->>'mode'='interest' AND d.rehearsal_buyers IS NULL AND ${openSql('NULL::text')} FOR UPDATE OF d`,
            [req.params.id],
          )
        ).rows[0];
        if (!d || (req.user.role === 'provider' && Number(d.owner_provider_id) === Number(req.user.id)))
          fail('Сбор заявок недоступен');
        const pax = Number(req.body.pax),
          contact = line(req.body.contact, 220),
          flight = req.body.flight === true;
        if (
          req.body.consent !== true ||
          !Number.isInteger(pax) ||
          pax < 1 ||
          pax > d.capacity ||
          (d.snapshot.pair_only && pax % 2) ||
          (flight && !d.snapshot.air_extra) ||
          !(
            /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact) ||
            (/^\+?[0-9 ()-]{7,30}$/.test(contact) && contact.replace(/\D/g, '').length >= 7)
          )
        )
          fail('Проверьте контакт, вариант и количество туристов');
        const args = [d.id, req.user.role, req.user.id];
        const prior = (
          await db.query(
            "SELECT * FROM author_tour_interest WHERE departure_id=$1 AND buyer_kind=$2 AND buyer_id=$3 AND status IN ('new','contacted')",
            args,
          )
        ).rows[0];
        if (prior) return { enquiry: prior, created: false };
        const id = randomUUID();
        const result = (
          await db.query(
            'INSERT INTO author_tour_interest(departure_id,buyer_kind,buyer_id,id,pax,contact,note,flight) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *',
            [...args, id, pax, contact, line(req.body.note, 600), flight],
          )
        ).rows[0];
        await db.query(
          "INSERT INTO author_tour_notifications(recipient_provider_id,project_id,kind,event_key,title) VALUES($1,$2,'interest',$3,$4)",
          [
            d.owner_provider_id,
            d.project_id,
            'interest:' + id,
            d.snapshot.title + ' · ' + (req.user.role === 'client' ? 'B2C' : 'B2B') + ' · ' + pax,
          ],
        );
        await db.query(
          'INSERT INTO author_tour_interest_telegram(interest_id,recipient_provider_id) VALUES($1,$2)',
          [id, d.owner_provider_id],
        );
        return { enquiry: result, created: true };
      });
      if (data.created) {
        // The queue row is durable. A slow bot must not hold the checkout transaction or buyer response.
        notifyInterest(pool, data.enquiry.id, env).catch((e) =>
          console.error('[interest notification]', data.enquiry.id, e.code || 'failed'),
        );
      }
      res.json(data.enquiry);
    }),
  );
  router.post(
    '/interest/:id/status',
    run(async (req, res) => {
      const v = req.body.status;
      const owner = ['contacted', 'closed'].includes(v) && req.user.role === 'provider';
      if (!owner && v !== 'withdrawn') fail('Invalid status');
      const match = owner ? 'd.owner_provider_id=$3' : 'i.buyer_id=$3 AND i.buyer_kind=$4';
      const q = await pool.query(
        `UPDATE author_tour_interest i SET status=$2,updated_at=now() FROM author_tour_departures d WHERE i.id=$1 AND i.departure_id=d.id AND i.status IN ('new','contacted') AND ${match} RETURNING i.status`,
        [req.params.id, v, req.user.id, ...(owner ? [] : [req.user.role])],
      );
      if (!q.rowCount) return res.sendStatus(404);
      res.json(q.rows[0]);
    }),
  );
};
