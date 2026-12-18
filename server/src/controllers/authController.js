const authService = require('../services/authService');

async function register(req, res) {
  const { user, token } = await authService.register(req.body);
  res.status(201).json({ user, token });
}

async function login(req, res) {
  const { user, token } = await authService.login(req.body);
  res.json({ user, token });
}

async function me(req, res) {
  res.json({ user: await authService.getUser(req.userId) });
}

module.exports = { register, login, me };
