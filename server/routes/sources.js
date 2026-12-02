import { Router } from 'express';

const router = Router();

/**
 * Status źródeł. Wyłączone adaptery (`enabled: false`) są na liście z powodem i `enabled: false`,
 * a ich dawny status z pliku danych nie jest pokazywany jako aktywne źródło.
 */
router.get('/', (req, res) => {
  const { store, sources } = req.app.locals.services;
  const disabled = sources?.disabled ?? [];
  const offIds = new Set(disabled.map(({ id }) => id));
  const status = store.getStatus();
  res.json({
    ...status,
    sources: [
      ...status.sources.filter(({ id }) => !offIds.has(id)).map((source) => ({ ...source, enabled: true })),
      ...disabled.map(({ id, name, homepage, reason }) => ({
        id, name, homepage, enabled: false, disabledReason: reason,
        ok: null, count: 0, lastSuccess: null, lastAttempt: null, lastError: null,
      })),
    ],
  });
});

export default { path: '/api/sources', router };
