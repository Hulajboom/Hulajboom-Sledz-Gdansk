import { Router } from 'express';
import { ApiError } from '../core/errors.js';

const router = Router();

router.use((req, res, next) => {
  // Token jest jednorazowy, a stan zależy od ustawień serwera.
  res.set('Cache-Control', 'no-store');
  next();
});

/** Czy pokazać przycisk asystenta. Nie zdradza klucza ani ID agenta. */
router.get('/config', (req, res) => {
  const { agent } = req.app.locals.services;
  res.json({ enabled: agent.enabled });
});

/**
 * Jednorazowy token rozmowy dla `@elevenlabs/client` (`conversationToken`). Klucz API zostaje
 * na serwerze. Bez ustawień 503, przy błędzie ElevenLabs 502, po przekroczeniu limitu 429.
 */
router.get('/token', async (req, res) => {
  const { agent } = req.app.locals.services;
  if (!agent.enabled) {
    throw new ApiError(503, 'AGENT_DISABLED', 'Asystent głosowy nie jest skonfigurowany na tym serwerze.');
  }
  let result;
  try {
    result = await agent.getToken();
  } catch (err) {
    console.error(`Asystent głosowy: ${err?.message ?? err}`);
    throw new ApiError(502, 'AGENT_UNAVAILABLE', 'Nie udało się połączyć z asystentem głosowym. Spróbuj ponownie.');
  }
  if (result === 'limit') {
    throw new ApiError(429, 'AGENT_RATE_LIMIT', 'Zbyt wiele prób rozpoczęcia rozmowy. Spróbuj za minutę.');
  }
  res.json({ token: result.token });
});

export default { path: '/api/agent', router };
