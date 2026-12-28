import pg from 'pg'
import { identificador, transportadoras } from '../../lib/campos.js'

let pool
export default function envios(req, res) {
  if (!process.env.DATABASE_URL)
    return res.status(503).json({ erro: 'Banco não configurado. Defina DATABASE_URL.' })
  pool ??= new pg.Pool({
    connectionString: process.env.DATABASE_URL, max: 3,
    connectionTimeoutMillis: 6000, statement_timeout: 8000
  })
  return executar(req, res, pool)
}

export async function executar(req, res, db) {
  res.setHeader('Cache-Control', 'no-store')
  try {
    if (req.method === 'GET') {
      const { rows } = await db.query(`SELECT id, data_hora, codigo_rastreio, transportadora,
        colaborador, pedido, nf FROM envios ORDER BY data_hora DESC, id DESC LIMIT 20`)
      return res.json(rows)
    }
    if (req.method !== 'POST') return res.status(405).end()
    const { codigo_rastreio, transportadora, colaborador, pedido, nf } = req.body ?? {}
    const rastreio = identificador(codigo_rastreio)?.toUpperCase()
    if (!rastreio || !transportadoras.includes(transportadora) ||
        typeof colaborador !== 'string' || !colaborador.trim() || colaborador.length > 80 ||
        (pedido && !identificador(pedido)) || (nf && !identificador(nf))) {
      return res.status(400).json({ erro: 'Confira colaborador e transportadora. Use letras, números, ponto, hífen, barra ou sublinhado nos códigos, sem espaços.' })
    }
    await db.query(`CREATE TABLE IF NOT EXISTS envios (
      id BIGSERIAL PRIMARY KEY,
      data_hora TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      codigo_rastreio TEXT NOT NULL UNIQUE,
      transportadora TEXT NOT NULL,
      colaborador TEXT NOT NULL,
      pedido TEXT,
      nf TEXT,
      criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`)
    await db.query(`INSERT INTO envios (codigo_rastreio, transportadora, colaborador, pedido, nf)
      VALUES ($1,$2,$3,$4,$5)`, [rastreio, transportadora, colaborador.trim(),
        identificador(pedido), identificador(nf)])
    return res.status(201).json({ ok: true })
  } catch (e) {
    if (req.method === 'GET' && e.code === '42P01') return res.json([])
    if (e.code === '23505') return res.status(409).json({ erro: 'Este código de rastreio já foi registrado. Confira o código.' })
    return res.status(503).json({ erro: 'Falha ao acessar o banco. Tente novamente.' })
  }
}
