/**
 * Credential Normalization & Bcrypt Hashing Helpers
 * Passwords (initial reg_no.trim().toUpperCase()) are always bcrypt-hashed and never stored in plain text.
 */

const bcrypt = require('bcryptjs');

const BCRYPT_ROUNDS = Number(process.env.BCRYPT_ROUNDS || 10);

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function normalizeRegNo(regNo) {
  return String(regNo || '').trim().toUpperCase();
}

function isValidVitEmail(email) {
  const clean = normalizeEmail(email);
  return /^[a-z0-9._%+-]+@(vitstudent\.ac\.in|vit\.ac\.in)$/i.test(clean);
}

function isValidVitRegNo(regNo) {
  const clean = normalizeRegNo(regNo);
  return /^\d{2}[A-Z]{3}\d{4}$/.test(clean);
}

function extractRegNoFromText(rawText) {
  if (!rawText) return null;
  const clean = normalizeRegNo(rawText);
  if (/^\d{2}[A-Z]{3}\d{4}$/.test(clean)) return clean;
  const matches = clean.match(/\b\d{2}[A-Z]{3}\d{4}\b/g);
  return matches && matches.length > 0 ? matches[0] : null;
}

async function hashPassword(rawPassword) {
  const normalized = normalizeRegNo(rawPassword);
  if (!normalized) {
    throw new Error('Password / registration number cannot be empty.');
  }
  return bcrypt.hash(normalized, BCRYPT_ROUNDS);
}

async function verifyPassword(candidatePassword, passwordHash) {
  if (!candidatePassword || !passwordHash) return false;
  const normalized = normalizeRegNo(candidatePassword);
  return bcrypt.compare(normalized, passwordHash);
}

module.exports = {
  normalizeEmail,
  normalizeRegNo,
  isValidVitEmail,
  isValidVitRegNo,
  extractRegNoFromText,
  hashPassword,
  verifyPassword
};
