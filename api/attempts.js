const { verifyToken } = require('./_auth-utils');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseKey) {
    return res.status(500).json({ error: 'Server configuration incomplete' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    const total = Number(body.totalQuestions);
    const correct = Number(body.correctCount);
    const passThreshold = Number(body.passThreshold);

    if (
      !body.topicId ||
      !body.topicTitle ||
      !body.levelKey ||
      !body.levelLabel ||
      !Number.isFinite(total) ||
      total <= 0 ||
      !Number.isFinite(correct) ||
      correct < 0 ||
      correct > total
    ) {
      return res.status(400).json({ error: 'Invalid payload' });
    }

    const wrong = total - correct;
    const correctPercent = Math.round((correct / total) * 100);
    const wrongPercent = 100 - correctPercent;
    const durationSeconds = Math.max(0, Math.round(Number(body.durationSeconds) || 0));
    const examMode = body.examMode === 'chronometre' ? 'chronometre' : 'libre';
    const missedQuestions = Array.isArray(body.missedQuestions)
      ? body.missedQuestions.slice(0, 30).map((q) => ({
          id: String(q.id || ''),
          prompt: String(q.prompt || '').slice(0, 300),
          topicTitle: String(q.topicTitle || '').slice(0, 120)
        }))
      : [];

    const dbTutorSecret = process.env.DB_TUTOR_SECRET;
    const learner = body.token && dbTutorSecret ? verifyToken(String(body.token), dbTutorSecret) : null;

    const record = {
      learner_id: learner ? learner.id : null,
      learner_name: learner ? String(learner.username).slice(0, 60) : null,
      topic_id: String(body.topicId).slice(0, 80),
      topic_title: String(body.topicTitle).slice(0, 180),
      level_key: String(body.levelKey).slice(0, 40),
      level_label: String(body.levelLabel).slice(0, 60),
      exam_mode: examMode,
      duration_seconds: durationSeconds,
      total_questions: total,
      correct_count: correct,
      wrong_count: wrong,
      correct_percent: correctPercent,
      wrong_percent: wrongPercent,
      pass_threshold: Number.isFinite(passThreshold) ? passThreshold : 70,
      passed: correctPercent >= (Number.isFinite(passThreshold) ? passThreshold : 70),
      missed_questions: missedQuestions
    };

    const response = await fetch(`${supabaseUrl}/rest/v1/exam_attempts`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: supabaseKey,
        Authorization: `Bearer ${supabaseKey}`,
        Prefer: 'return=minimal'
      },
      body: JSON.stringify(record)
    });

    if (!response.ok) {
      const errText = await response.text();
      return res.status(502).json({ error: 'Database insert failed', detail: errText });
    }

    return res.status(201).json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: 'Unexpected error', detail: err.message });
  }
};
