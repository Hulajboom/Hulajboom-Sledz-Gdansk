import { Router } from 'express';

const router = Router();

router.get('/', (req, res) => {
  const { store } = req.app.locals.services;
  res.json(store.getStatus());
});

export default { path: '/api/sources', router };
