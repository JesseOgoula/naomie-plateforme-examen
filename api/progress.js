const { verifyToken } = require('./_auth-utils');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_ANON_KEY;
  const dbTutorSecret = process.env.DB_TUTOR_SECRET;

  if (!supabaseUrl || !supabaseKey || !dbTutorSecret) {
    return res.status(500).json({ error: 'Server configuration incomplete' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    const decoded = verifyToken(String(body.token || ''), dbTutorSecret);
    if (!decoded) {
      return res.status(401).json({ error: 'Non autorisé.' });
    }

    const progress = body.progress;
    if (!progress || typeof progress !== 'object' || typeof progress.results !== 'object') {
      return res.status(400).json({ error: 'Progression invalide.' });
    }

    const response = await fetch(`${supabaseUrl}/rest/v1/rpc/update_learner_progress`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: supabaseKey,
        Authorization: `Bearer ${supabaseKey}`
      },
      body: JSON.stringify({
        p_secret: dbTutorSecret,
        p_id: decoded.id,
        p_progress: progress
      })
    });

    if (!response.ok) {
      const errText = await response.text();
      return res.status(502).json({ error: 'Database update failed', detail: errText });
    }

    return res.status(200).json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: 'Unexpected error', detail: err.message });
  }
};
