// PostgreSQL reads the original status and deadline in UPDATE assignments.
const extendExpirationSql = "(CASE WHEN status = 'archived' THEN NOW() ELSE GREATEST(expiration_at, NOW()) END + interval '7 days')";

module.exports = { extendExpirationSql };
