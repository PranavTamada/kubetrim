const User = require('../models/User');
const ApiError = require('../utils/ApiError');
const { signToken } = require('../middleware/auth');

async function register({ name, email, password }) {
  const existing = await User.exists({ email });
  if (existing) throw ApiError.conflict('An account with this email already exists');

  const user = await User.create({ name, email, passwordHash: await User.hashPassword(password) });
  return { user, token: signToken(user) };
}

async function login({ email, password }) {
  const user = await User.findOne({ email }).select('+passwordHash');
  // Same message for unknown email and wrong password, so accounts can't be enumerated.
  if (!user || !(await user.checkPassword(password))) {
    throw ApiError.unauthorized('Incorrect email or password');
  }
  return { user, token: signToken(user) };
}

async function getUser(userId) {
  const user = await User.findById(userId);
  if (!user) throw ApiError.unauthorized('Account no longer exists');
  return user;
}

module.exports = { register, login, getUser };
