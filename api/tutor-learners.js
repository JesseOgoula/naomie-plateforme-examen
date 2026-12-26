const crypto = require('crypto');

function safeCompare(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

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

function normalizeProgress(rawObj) {
  const base = rawObj && typeof rawObj === 'object' ? rawObj : {};
  const results = base.results && typeof base.results === 'object' ? base.results : {};
  return {
    version: 1,
    updatedAt: base.updatedAt || new Date().toISOString(),
    examMode: base.examMode === 'chronometre' ? 'chronometre' : 'libre',
    results,
    adminOverrides: normalizeAdminOverrides(base.adminOverrides)
  };
}

async function callRpc(supabaseUrl, supabaseKey, fnName, params) {
  const response = await fetch(`${supabaseUrl}/rest/v1/rpc/${fnName}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: supabaseKey,
      Authorization: `Bearer ${supabaseKey}`
    },
    body: JSON.stringify(params)
  });

  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { ok: response.ok, status: response.status, data, rawText: text };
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

    const action = String(body.action || 'list');

    if (action === 'list') {
      const rpc = await callRpc(supabaseUrl, supabaseKey, 'get_tutor_learners', {
        p_secret: dbTutorSecret
      });
      if (!rpc.ok) {
        return res.status(502).json({ error: 'Database query failed', detail: rpc.rawText });
      }
      const rows = Array.isArray(rpc.data) ? rpc.data : [];
      const learners = rows.map((row) => ({
        id: row.id,
        username: row.username,
        created_at: row.created_at,
        updated_at: row.updated_at,
        progress: normalizeProgress(row.progress)
      }));
      return res.status(200).json({ learners });
    }

    if (action === 'update_access') {
      const learnerId = String(body.learnerId || '').trim();
      if (!learnerId) {
        return res.status(400).json({ error: 'Identifiant apprenant manquant.' });
      }

      const fetchRpc = await callRpc(supabaseUrl, supabaseKey, 'get_learner_by_id', {
        p_secret: dbTutorSecret,
        p_id: learnerId
      });
      if (!fetchRpc.ok) {
        return res.status(502).json({ error: 'Database query failed', detail: fetchRpc.rawText });
      }
      const existingRow = Array.isArray(fetchRpc.data) ? fetchRpc.data[0] : null;
      if (!existingRow) {
        return res.status(404).json({ error: 'Apprenant introuvable.' });
      }

      const progress = normalizeProgress(existingRow.progress);
      const existingClearedAt = { ...progress.adminOverrides.cooldownClearedAt };

      if (body.adminOverrides && typeof body.adminOverrides === 'object') {
        const merged = normalizeAdminOverrides(body.adminOverrides);
        merged.cooldownClearedAt = { ...existingClearedAt, ...merged.cooldownClearedAt };
        progress.adminOverrides = merged;
      }

      const nowIso = new Date().toISOString();
      const clearKeys = body.clearCooldownKeys;

      if (clearKeys === 'all') {
        for (const [tid, levels] of Object.entries(progress.results)) {
          if (!levels || typeof levels !== 'object') continue;
          for (const [lvl, state] of Object.entries(levels)) {
            if (!state || typeof state !== 'object') continue;
            state.retryAvailableAt = null;
            progress.adminOverrides.cooldownClearedAt[`${tid}:${lvl}`] = nowIso;
          }
        }
      } else if (Array.isArray(clearKeys)) {
        for (const rawKey of clearKeys) {
          const key = String(rawKey || '').trim();
          const sepIdx = key.indexOf(':');
          if (sepIdx <= 0 || sepIdx === key.length - 1) continue;
          const tid = key.slice(0, sepIdx);
          const lvl = key.slice(sepIdx + 1);
          if (progress.results[tid] && progress.results[tid][lvl] && typeof progress.results[tid][lvl] === 'object') {
            progress.results[tid][lvl].retryAvailableAt = null;
          }
          progress.adminOverrides.cooldownClearedAt[`${tid}:${lvl}`] = nowIso;
        }
      }

      progress.updatedAt = nowIso;

      const updateRpc = await callRpc(supabaseUrl, supabaseKey, 'update_learner_progress', {
        p_secret: dbTutorSecret,
        p_id: learnerId,
        p_progress: progress
      });
      if (!updateRpc.ok) {
        return res.status(502).json({ error: 'Database update failed', detail: updateRpc.rawText });
      }

      return res.status(200).json({
        ok: true,
        learner: {
          id: existingRow.id,
          username: existingRow.username,
          updated_at: nowIso,
          progress
        }
      });
    }

    return res.status(400).json({ error: 'Action invalide.' });
  } catch (err) {
    return res.status(500).json({ error: 'Unexpected error', detail: err.message });
  }
};
