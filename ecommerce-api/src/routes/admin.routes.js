const router = require('express').Router();
const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');

router.use(authenticate, authorize('admin'));

router.get('/ping', (req, res) => {
  res.json({ message: `Hello admin ${req.user.name}` });
});

module.exports = router;