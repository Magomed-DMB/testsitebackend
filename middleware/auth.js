import jwt from 'jsonwebtoken';
import pool from '../config/db.js';

export const authMiddleware = (req, res, next) => {
  const token = req.cookies.admin_token;
  
  if (!token) {
    return res.status(401).json({ error: 'Требуется авторизация' });
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.userId = decoded.id;
    req.userRole = decoded.role;
    req.username = decoded.username;
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Неверный или истёкший токен' });
  }
};

export const adminOnly = (req, res, next) => {
  if (req.userRole !== 'admin') {
    return res.status(403).json({ error: 'Доступ запрещён. Требуются права администратора.' });
  }
  next();
};

export const adminOrTenant = (req, res, next) => {
  if (!['admin', 'tenant'].includes(req.userRole)) {
    return res.status(403).json({ error: 'Доступ запрещён.' });
  }
  next();
};