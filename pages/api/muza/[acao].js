import { randomBytes } from 'node:crypto'
import { banco, prepararTabela, transacao } from '../../../lib/banco.js'
import { camposLidos, uuid } from '../../../lib/fotos.js'
import { ativa, autorizar, prazosClaim, resumo } from '../../../lib/prioridade.js'
import { agendarReserva, concluir } from '../../../lib/leitura.js'

export const config = { maxDuration: 300, api: { bodyParser: { sizeLimit: '16kb' } } }
const metodos = new Map([
  ['pendentes', 'GET'],
  ['claim', 'POST'],
  ['imagem', 'GET'],
  ['leitura', 'POST'],
  ['devolver', 'POST']
])
const metadados = 'f.id,f.perfil,f.criado_em,f.status,f.tentativas,f.origem'
const disponivel = `f.status='pendente' AND f.envio_id IS NULL AND NOT f.revisao
  AND f.muza_ate>now() AND (f.claim_ate IS NULL OR f.claim_ate<=now())`
const reservado = `id=$1 AND claim_hash=$2 AND claim_ate>clock_timestamp() AND status='pendente'`

async function reivindicar(db, res) {
  const { lease, tolerancia } = prazosClaim()
  const claim = randomBytes(32).toString('hex')
  const { rows } = await db.query(
    `WITH proxima AS (
       SELECT f.id FROM fotos f WHERE ${disponivel}
       ORDER BY f.criado_em,f.id LIMIT 1 FOR UPDATE SKIP LOCKED
     )
     UPDATE fotos f SET claim_hash=$1,claim_ate=now()+$2::int*interval '1 second',
       muza_ate=now()+($2::int+CASE WHEN f.tentativas=0 THEN $3::int ELSE 0 END)*interval '1 second',
       muza_reivindicada_em=now(),inicio=now(),tentativas=f.tentativas+1,origem='muza',
       muza_falhou_em=CASE WHEN f.claim_ate IS NOT NULL THEN now() ELSE f.muza_falhou_em END
     FROM proxima WHERE f.id=proxima.id RETURNING ${metadados},f.claim_ate`,
    [resumo(claim), lease, tolerancia]
  )
  const foto = rows[0]
  if (!foto) return res.json({ foto: null })
  agendarReserva(db, foto.id, foto.perfil, lease + (foto.tentativas === 1 ? tolerancia : 0))
  return res.json({ foto, claim })
}

async function atender(req, res, db, acao) {
  if (acao === 'pendentes') {
    const { rows } = await db.query(
      `SELECT ${metadados} FROM fotos f WHERE ${disponivel} ORDER BY f.criado_em,f.id LIMIT 100`
    )
    return res.json(rows)
  }
  if (acao === 'claim') return reivindicar(db, res)
  const claim = req.headers['x-muza-claim']
  const id = acao === 'imagem' ? req.query.id : req.body?.id
  const recusar = () => res.status(409).json({ erro: 'Reserva inválida ou expirada.' })
  if (!uuid(id) || typeof claim !== 'string' || !/^[a-f0-9]{64}$/.test(claim)) return recusar()
  const params = [id, resumo(claim)]

  if (acao === 'imagem') {
    const { rows } = await db.query(`SELECT imagem FROM fotos WHERE ${reservado}`, params)
    if (!rows.length) return recusar()
    res.setHeader('Content-Type', 'image/jpeg')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    return res.send(Buffer.from(rows[0].imagem))
  }
  if (acao === 'devolver') {
    const { rows } = await db.query(
      `UPDATE fotos SET claim_hash=NULL,claim_ate=NULL,muza_ate=now(),muza_falhou_em=now(),
       ultimo_erro='Muza devolveu a foto. Aguardando leitura de reserva.'
       WHERE ${reservado} RETURNING perfil`,
      params
    )
    if (!rows.length) return recusar()
    agendarReserva(db, id, rows[0].perfil, 0)
    return res.json({ status: 'pendente' })
  }

  const dados = req.body.campos
  if (!dados || typeof dados !== 'object' || Array.isArray(dados))
    return res.status(400).json({ erro: 'Informe os campos da etiqueta.' })
  const campos = camposLidos(dados)
  const incertos = req.body.incertos ?? []
  if (!Array.isArray(incertos) || !incertos.every((k) => typeof k === 'string' && Object.hasOwn(campos, k)))
    return res.status(400).json({ erro: 'Lista de campos incertos inválida.' })
  for (const k of incertos) campos[k] = null
  const resultado = await transacao(db, async (tx) => {
    const { rows } = await tx.query(
      `UPDATE fotos SET status='processando',claim_hash=NULL,claim_ate=NULL,muza_ate=NULL
       WHERE ${reservado} RETURNING perfil,individual,tentativas,origem`,
      params
    )
    if (!rows.length) return null
    return concluir(tx, id, rows[0], { campos }, !rows[0].individual)
  })
  if (!resultado) return recusar()
  return res.json({ status: resultado.status })
}

export default async function muza(req, res, db) {
  res.setHeader('Cache-Control', 'private, no-store')
  if (!ativa()) return res.status(404).json({ erro: 'Serviço indisponível.' })
  if (!autorizar(req.headers?.authorization)) return res.status(401).json({ erro: 'Não autorizado.' })
  const acao = req.query?.acao
  if (!metodos.has(acao) || metodos.get(acao) !== req.method)
    return res.status(405).json({ erro: 'Operação inválida.' })
  try {
    db ??= banco()
    await prepararTabela(db)
    return await atender(req, res, db, acao)
  } catch {
    return res.status(503).json({ erro: 'Falha ao acessar a fila.' })
  }
}
