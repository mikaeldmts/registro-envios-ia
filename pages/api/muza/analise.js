import { banco, prepararTabela } from '../../../lib/banco.js'
import { perfilValido } from '../../../lib/campos.js'
import { uuid } from '../../../lib/fotos.js'
import {
  analiseAtiva,
  autorizarAnalise,
  camposAnalise,
  lerCamposAnalise,
  salvarLeitura
} from '../../../lib/muza-analise.js'

export const config = { maxDuration: 300, api: { bodyParser: { sizeLimit: '16kb' } } }

const pendenteOuRevisao = `(
  f.status IN ('pendente','erro')
  OR (f.status='processando' AND f.inicio<now()-interval '2 minutes')
  OR f.revisao
  OR (f.envio_id IS NOT NULL AND EXISTS (
    SELECT FROM envios e WHERE e.id=f.envio_id
      AND (e.pedido IS NULL OR e.nf IS NULL OR e.cliente IS NULL OR e.volume IS NULL)
  ))
)`
const semEnvioCompleto = `(
  f.envio_id IS NULL OR EXISTS (
    SELECT FROM envios e WHERE e.id=f.envio_id
      AND (e.pedido IS NULL OR e.nf IS NULL OR e.cliente IS NULL OR e.volume IS NULL)
  )
)`
const disponivel = `${pendenteOuRevisao} AND ${semEnvioCompleto}
  AND NOT (f.status='processando' AND (f.inicio IS NULL OR f.inicio>=now()-interval '2 minutes'))
  AND (f.claim_ate IS NULL OR f.claim_ate<=now())`

const limitePedido = (valor) => {
  if (valor === undefined) return 5
  if (typeof valor !== 'string' || !/^\d+$/.test(valor)) return null
  const n = Number(valor)
  return n >= 1 && n <= 20 ? n : null
}

function estado(r) {
  const campos =
    r.campos && typeof r.campos === 'object' && !Array.isArray(r.campos) ? r.campos : {}
  const registroCompleto =
    r.envio_id && ['pedido', 'nf', 'cliente', 'volume'].every((k) => !!r[k])
  let status
  if (r.status_banco === 'processando') status = 'erro'
  else if (r.envio_id) status = registroCompleto ? 'registrado' : 'revisao'
  else status = r.revisao || r.status_banco === 'erro' ? 'revisao' : r.status_banco
  const valores = Object.fromEntries(
    camposAnalise.map((k) => [k, r.envio_id ? (r[k] ?? campos[k] ?? null) : (campos[k] ?? null)])
  )
  return {
    id: r.id,
    perfil: r.perfil,
    status,
    revisao: status === 'revisao',
    criado_em: r.criado_em,
    dia: r.dia,
    tentativas: r.tentativas,
    origem: r.origem,
    ultimo_erro: r.ultimo_erro,
    envio_id: r.envio_id,
    codigo_rastreio: r.codigo_rastreio ?? campos.codigo_rastreio ?? null,
    campos: valores,
    imagem: 'data:' + (r.mime || 'image/jpeg') + ';base64,' + Buffer.from(r.imagem).toString('base64')
  }
}

async function listar(db, req, res) {
  const { id, perfil } = req.query ?? {}
  const limite = limitePedido(req.query?.limite)
  if (limite === null) return res.status(400).json({ erro: 'Limite deve ser um inteiro de 1 a 20.' })
  if (perfil !== undefined && perfil !== '' && !perfilValido(perfil))
    return res.status(400).json({ erro: 'Operação inválida.' })
  if (id !== undefined && !uuid(id)) return res.status(400).json({ erro: 'Identificador inválido.' })

  const params = []
  let where = disponivel
  if (typeof perfil === 'string' && perfil) {
    params.push(perfil)
    where += ` AND f.perfil=$${params.length}`
  }
  if (id) {
    params.push(id)
    where += ` AND f.id=$${params.length}`
  }
  params.push(id ? 1 : limite)
  const { rows } = await db.query(
    `SELECT f.id,f.perfil,f.status AS status_banco,f.revisao,f.campos,f.envio_id,f.criado_em,
      f.dia::text AS dia,f.tentativas,f.origem,f.ultimo_erro,f.imagem,f.mime,
      e.codigo_rastreio,e.pedido,e.nf,e.cliente,e.volume,e.transportadora
     FROM fotos f LEFT JOIN envios e ON e.id=f.envio_id
     WHERE ${where}
     ORDER BY f.criado_em,f.id LIMIT $${params.length}`,
    params
  )
  if (id) {
    if (!rows.length) return res.status(404).json({ erro: 'Foto não encontrada ou sem pendência.' })
    return res.json(estado(rows[0]))
  }
  return res.json(rows.map(estado))
}

async function salvar(db, req, res) {
  const { id, campos: dados, incertos = [] } = req.body ?? {}
  if (!uuid(id)) return res.status(400).json({ erro: 'Escolha uma foto salva.' })
  if (!dados || typeof dados !== 'object' || Array.isArray(dados))
    return res.status(400).json({ erro: 'Informe os campos da etiqueta.' })
  const campos = lerCamposAnalise(dados)
  if (
    !Array.isArray(incertos) ||
    !incertos.every((k) => typeof k === 'string' && Object.hasOwn(campos, k))
  )
    return res.status(400).json({ erro: 'Lista de campos incertos inválida.' })
  for (const k of incertos) campos[k] = null
  const resultado = await salvarLeitura(db, id, campos)
  if (resultado.http) return res.status(resultado.http).json({ erro: resultado.erro })
  return res.json(resultado)
}

export default async function analise(req, res, db) {
  res.setHeader('Cache-Control', 'private, no-store')
  if (!analiseAtiva()) return res.status(404).json({ erro: 'Serviço indisponível.' })
  if (!autorizarAnalise(req)) return res.status(401).json({ erro: 'Não autorizado.' })
  if (!['GET', 'POST'].includes(req.method))
    return res.status(405).json({ erro: 'Operação inválida.' })
  if (req.method === 'POST' && !req.headers?.['content-type']?.startsWith('application/json'))
    return res.status(405).json({ erro: 'Use JSON.' })
  try {
    db ??= banco()
    await prepararTabela(db)
    if (req.method === 'GET') return await listar(db, req, res)
    return await salvar(db, req, res)
  } catch (e) {
    console.error('Falha na API da Muza', e.code || e.name)
    return res.status(503).json({ erro: 'Falha ao acessar a fila.' })
  }
}
