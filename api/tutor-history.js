const crypto = require('crypto');

function safeCompare(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_ANON_KEY;
  const tutorPassword = process.env.TUTOR_PASSWORD;
  const dbTutorSecret = process.env.DB_TUTOR_SECRET;

  if (!supabaseUrl || !supabaseKey || !tutorPassword || !dbTutorSecret) {
    return res.status(500).json({ error: 'Server configuration incomplete' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    const submitted = String(body.password || '');

    if (!submitted || !safeCompare(submitted, tutorPassword)) {
      return res.status(401).json({ error: 'Mot de passe incorrect.' });
    }

    const response = await fetch(`${supabaseUrl}/rest/v1/rpc/get_tutor_attempts`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: supabaseKey,
        Authorization: `Bearer ${supabaseKey}`
      },
      body: JSON.stringify({ p_secret: dbTutorSecret })
    });

    if (!response.ok) {
      const errText = await response.text();
      return res.status(502).json({ error: 'Database query failed', detail: errText });
    }

    const attempts = await response.json();
    return res.status(200).json({ attempts: Array.isArray(attempts) ? attempts : [] });
  } catch (err) {
    return res.status(500).json({ error: 'Unexpected error', detail: err.message });
  }
};
