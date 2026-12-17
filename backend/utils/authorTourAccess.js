// The profile in PostgreSQL is authoritative. Supplier replies use separate routes.
async function agentAccess(db, user) {
  if (user?.role !== 'provider' || !Number.isSafeInteger(Number(user.id))) return false;
  const { rows } = await db.query(
    "SELECT id FROM providers WHERE id=$1 AND lower(type::text) IN ('agent','tour_agent')",
    [user.id],
  );
  return rows.length === 1;
}

const denyOrganizer = (res) => res.status(403).json({
  code: 'TOUR_AGENT_REQUIRED',
  message: 'Создавать авторские туры и открывать продажи может только турагент.',
});

function requireTourAgent(db) {
  return async (req, res, next) => {
    try {
      if (!(await agentAccess(db, req.user))) return denyOrganizer(res);
      next();
    } catch (error) {
      next(error);
    }
  };
}

module.exports = { agentAccess, denyOrganizer, requireTourAgent };
