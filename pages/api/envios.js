import pg from 'pg'
import { configurarPool } from '../../lib/banco.js'
import { identificador, transportadoras } from '../../lib/campos.js'

let pool
const tabelas = new WeakMap()

function prepararTabela(db) {
  if (tabelas.has(db)) return tabelas.get(db)
  const pronta = db.query(`CREATE TABLE IF NOT EXISTS envios (
    id BIGSERIAL PRIMARY KEY,
    data_hora TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    codigo_rastreio TEXT NOT NULL UNIQUE,
    transportadora TEXT NOT NULL,
    colaborador TEXT NOT NULL,
    pedido TEXT,
    nf TEXT,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`).catch(erro => {
    tabelas.delete(db)
    throw erro
  })
  tabelas.set(db, pronta)
  return pronta
}

function registrarErro(operacao, erro) {
  const detalhe = erro.message || erro.errors?.map(e => e.message).join(', ') || erro.name
  const mensagem = detalhe.replace(/postgres(?:ql)?:\/\/\S+/gi, '[URL omitida]')
  console.error('[envios]', operacao, erro.code, mensagem)
}

export default function envios(req, res) {
  return executar(req, res)
}

export async function executar(req, res, db) {
  res.setHeader('Cache-Control', 'no-store')
  try {
    if (!db) {
      if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL ausente')
      if (!pool) {
        pool = new pg.Pool(configurarPool(process.env.DATABASE_URL))
        pool.on('error', erro => registrarErro('pool', erro))
      }
      db = pool
    }
    if (req.method === 'GET') {
      await prepararTabela(db)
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
    await prepararTabela(db)
    await db.query(`INSERT INTO envios (codigo_rastreio, transportadora, colaborador, pedido, nf)
      VALUES ($1,$2,$3,$4,$5)`, [rastreio, transportadora, colaborador.trim(),
        identificador(pedido), identificador(nf)])
    return res.status(201).json({ ok: true })
  } catch (e) {
    if (e.code === '23505') return res.status(409).json({ erro: 'Este código de rastreio já foi registrado. Confira o código.' })
    registrarErro(req.method, e)
    return res.status(503).json({ erro: 'Falha ao acessar o banco. Tente novamente.' })
  }
}
