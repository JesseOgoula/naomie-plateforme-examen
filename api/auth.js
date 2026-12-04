const { hashPassword, verifyPassword, signToken, verifyToken } = require('./_auth-utils');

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
  const dbTutorSecret = process.env.DB_TUTOR_SECRET;

  if (!supabaseUrl || !supabaseKey || !dbTutorSecret) {
    return res.status(500).json({ error: 'Server configuration incomplete' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    const action = String(body.action || '');

    if (action === 'register') {
      const username = String(body.username || '').trim();
      const password = String(body.password || '');

      if (username.length < 2 || username.length > 60) {
        return res.status(400).json({ error: 'Le nom doit contenir entre 2 et 60 caractères.' });
      }
      if (password.length < 4 || password.length > 128) {
        return res.status(400).json({ error: 'Le mot de passe doit contenir entre 4 et 128 caractères.' });
      }

      const usernameNormalized = username.toLowerCase();
      const passwordHash = hashPassword(password);

      const rpc = await callRpc(supabaseUrl, supabaseKey, 'create_learner', {
        p_secret: dbTutorSecret,
        p_username: username,
        p_username_normalized: usernameNormalized,
        p_password_hash: passwordHash
      });

      if (!rpc.ok) {
        if (rpc.status === 409 || (rpc.rawText && rpc.rawText.includes('23505'))) {
          return res.status(409).json({
            error: 'Ce nom de compte existe déjà. Connectez-vous ou choisissez un autre nom.'
          });
        }
        return res.status(502).json({ error: 'Erreur lors de la création du compte.' });
      }

      const row = Array.isArray(rpc.data) ? rpc.data[0] : rpc.data;
      if (!row || !row.id) {
        return res.status(500).json({ error: 'Réponse invalide du serveur.' });
      }

      const user = { id: row.id, username: row.username };
      const token = signToken(user, dbTutorSecret);
      return res.status(201).json({
        token,
        user,
        progress: row.progress || { version: 1, examMode: 'libre', results: {} }
      });
    }

    if (action === 'login') {
      const username = String(body.username || '').trim();
      const password = String(body.password || '');

      if (!username || !password) {
        return res.status(400).json({ error: 'Veuillez renseigner votre nom et votre mot de passe.' });
      }

      const rpc = await callRpc(supabaseUrl, supabaseKey, 'get_learner_by_username', {
        p_secret: dbTutorSecret,
        p_username_normalized: username.toLowerCase()
      });

      if (!rpc.ok) {
        return res.status(502).json({ error: 'Erreur lors de la vérification du compte.' });
      }

      const row = Array.isArray(rpc.data) ? rpc.data[0] : null;
      if (!row || !verifyPassword(password, row.password_hash)) {
        return res.status(401).json({ error: 'Nom ou mot de passe incorrect.' });
      }

      const user = { id: row.id, username: row.username };
      const token = signToken(user, dbTutorSecret);
      return res.status(200).json({
        token,
        user,
        progress: row.progress || { version: 1, examMode: 'libre', results: {} }
      });
    }

    if (action === 'me') {
      const token = String(body.token || '');
      const decoded = verifyToken(token, dbTutorSecret);
      if (!decoded) {
        return res.status(401).json({ error: 'Session expirée.' });
      }

      const rpc = await callRpc(supabaseUrl, supabaseKey, 'get_learner_by_id', {
        p_secret: dbTutorSecret,
        p_id: decoded.id
      });

      if (!rpc.ok) {
        return res.status(502).json({ error: 'Erreur lors de la vérification de la session.' });
      }

      const row = Array.isArray(rpc.data) ? rpc.data[0] : null;
      if (!row) {
        return res.status(401).json({ error: 'Session expirée.' });
      }

      return res.status(200).json({
        user: { id: row.id, username: row.username },
        progress: row.progress || { version: 1, examMode: 'libre', results: {} }
      });
    }

    return res.status(400).json({ error: 'Action invalide.' });
  } catch (err) {
    return res.status(500).json({ error: 'Unexpected error', detail: err.message });
  }
};
