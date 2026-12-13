import express from 'express';
import pool from '../config/db.js';

const router = express.Router();

// Публичный: список всех активных городов
router.get('/', async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT id, name, type, region 
       FROM locations 
       WHERE is_active = 1 
       ORDER BY sort_order ASC, name ASC`
    );
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

export default router;