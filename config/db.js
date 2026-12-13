import mysql from 'mysql2/promise';
import dotenv from 'dotenv';

dotenv.config();

const pool = mysql.createPool({
  host: process.env.MYSQL_HOST || 'mysql',
  port: parseInt(process.env.MYSQL_PORT || '3306'),
  user: process.env.MYSQL_USER || 'renthub_user',
  password: process.env.MYSQL_PASSWORD || 'renthub_pass',
  database: process.env.MYSQL_DATABASE || 'renthub',
  multipleStatements: true,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  charset: 'utf8mb4'
});

pool.getConnection()
  .then(conn => {
    console.log('✅ MySQL подключен успешно!');
    conn.release();
  })
  .catch(err => {
    console.error('❌ Ошибка подключения к MySQL:', err.message);
  });

export default pool;
