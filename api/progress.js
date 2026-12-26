const { verifyToken } = require('./_auth-utils');

function normalizeAdminOverrides(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const restrictedTopics = Array.isArray(src.restrictedTopics)
    ? [...new Set(src.restrictedTopics.map((id) => String(id).trim()).filter(Boolean))]
    : [];

  const unlockedLevels = {};
  if (src.unlockedLevels && typeof src.unlockedLevels === 'object') {
    for (const [topicId, levels] of Object.entries(src.unlockedLevels)) {
      if (!Array.isArray(levels)) continue;
      const valid = [...new Set(
        levels
          .map((k) => String(k).trim())
          .filter((k) => k === 'debutant' || k === 'intermediaire' || k === 'avance')
      )];
      if (valid.length > 0) {
        unlockedLevels[String(topicId)] = valid;
      }
    }
  }

  const cooldownClearedAt = {};
  if (src.cooldownClearedAt && typeof src.cooldownClearedAt === 'object') {
    for (const [key, val] of Object.entries(src.cooldownClearedAt)) {
      if (typeof val === 'string' && val.trim()) {
        cooldownClearedAt[String(key)] = val.trim();
      }
    }
  }

  return {
    restrictedTopics,
    unlockedLevels,
    unlockTransversal: Boolean(src.unlockTransversal),
    bypassCooldownAll: Boolean(src.bypassCooldownAll),
    cooldownClearedAt
  };
}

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

    const incoming = body.progress;
    if (!incoming || typeof incoming !== 'object' || typeof incoming.results !== 'object') {
      return res.status(400).json({ error: 'Progression invalide.' });
    }

    // Fetch current record server-side to preserve adminOverrides
    const fetchRes = await fetch(`${supabaseUrl}/rest/v1/rpc/get_learner_by_id`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: supabaseKey,
        Authorization: `Bearer ${supabaseKey}`
      },
      body: JSON.stringify({
        p_secret: dbTutorSecret,
        p_id: decoded.id
      })
    });

    if (!fetchRes.ok) {
      const errText = await fetchRes.text();
      return res.status(502).json({ error: 'Database query failed', detail: errText });
    }

    const existingRows = await fetchRes.json();
    const existingRow = Array.isArray(existingRows) ? existingRows[0] : null;
    const serverOverrides = normalizeAdminOverrides(existingRow?.progress?.adminOverrides);

    // Clone incoming results and keep cleared cooldowns cleared
    const resultsCopy = JSON.parse(JSON.stringify(incoming.results || {}));
    for (const [key, clearedIso] of Object.entries(serverOverrides.cooldownClearedAt)) {
      const clearedMs = new Date(clearedIso).getTime();
      if (!Number.isFinite(clearedMs)) continue;
      const sepIdx = key.indexOf(':');
      if (sepIdx <= 0 || sepIdx === key.length - 1) continue;
      const tid = key.slice(0, sepIdx);
      const lvl = key.slice(sepIdx + 1);
      const state = resultsCopy?.[tid]?.[lvl];
      if (!state || typeof state !== 'object') continue;
      const attemptMs = state.lastAttemptAt ? new Date(state.lastAttemptAt).getTime() : 0;
      if (!attemptMs || clearedMs >= attemptMs) {
        state.retryAvailableAt = null;
      }
    }

    const safeProgress = {
      version: 1,
      updatedAt: incoming.updatedAt || new Date().toISOString(),
      examMode: incoming.examMode === 'chronometre' ? 'chronometre' : 'libre',
      results: resultsCopy,
      adminOverrides: serverOverrides
    };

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
        p_progress: safeProgress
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
