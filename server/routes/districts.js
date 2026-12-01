import { Router } from 'express';

const router = Router();

router.get('/', (req, res) => {
  const { districts } = req.app.locals.services;
  res.json({
    items: districts.map(({ id, name, aliases, lat, lon }) => ({ id, name, aliases, lat, lon })),
  });
});

export default { path: '/api/districts', router };
