import { createHash, timingSafeEqual } from 'node:crypto'
import { transacao } from './banco.js'
import { classificar } from './classificacao.js'
import { camposLidos } from './fotos.js'

export const camposAnalise = ['pedido', 'nf', 'cliente', 'volume', 'transportadora']
const resumo = (valor) => createHash('sha256').update(valor).digest()

const chave = () => process.env.MUZA_API_KEY?.trim()
export const analiseAtiva = () => !!chave()

export function autorizarAnalise(req) {
  const segredo = chave()
  if (!segredo) return false
  const header = req.headers?.authorization
  const token =
    typeof header === 'string' && /^Bearer\s+/i.test(header)
      ? header.replace(/^Bearer\s+/i, '').trim()
      : req.headers?.['x-api-key']
  if (typeof token !== 'string' || !token) return false
  return timingSafeEqual(resumo(token), resumo(segredo))
}

export function lerCamposAnalise(dados) {
  const lidos = camposLidos(dados)
  return Object.fromEntries(camposAnalise.map((k) => [k, lidos[k] ?? null]))
}

export function preencherVazios(atual, novos) {
  const resultado = {
    ...(atual && typeof atual === 'object' && !Array.isArray(atual) ? atual : {})
  }
  const preenchidos = []
  for (const k of camposAnalise) {
    if (!resultado[k] && novos[k]) {
      resultado[k] = novos[k]
      preenchidos.push(k)
    }
  }
  return { resultado, preenchidos }
}

const completo = (campos) =>
  ['pedido', 'nf', 'cliente', 'volume'].every((k) => !!campos?.[k])

export async function salvarLeitura(db, id, campos) {
  return transacao(db, async (tx) => {
    const { rows } = await tx.query(
      `SELECT f.id,f.perfil,f.status,f.revisao,f.campos,f.envio_id,f.origem,f.ultimo_erro,
        f.status='processando' AND (f.inicio IS NULL OR f.inicio>=now()-interval '2 minutes') AS processando,
        coalesce(f.claim_ate>now(),false) AS reservada,
        f.status='processando' AND f.inicio<now()-interval '2 minutes' AS interrompida
       FROM fotos f WHERE f.id=$1 FOR UPDATE`,
      [id]
    )
    const foto = rows[0]
    if (!foto) return { http: 404, erro: 'Foto não encontrada.' }
    if (foto.processando || foto.reservada)
      return { http: 409, erro: 'Foto em processamento. Tente novamente depois.' }

    let envio = null
    if (foto.envio_id) {
      const resultado = await tx.query(
        `SELECT id,codigo_rastreio,pedido,nf,cliente,volume,transportadora,origem
         FROM envios WHERE id=$1 FOR UPDATE`,
        [foto.envio_id]
      )
      envio = resultado.rows[0]
      if (!envio) return { http: 404, erro: 'Foto não encontrada.' }
    }

    const pendente =
      ['pendente', 'erro'].includes(foto.status) || foto.revisao || foto.interrompida
    if (!pendente || (envio && completo(envio)))
      return { http: 409, erro: 'Foto não está pendente ou em revisão.' }

    const atuaisFoto =
      foto.campos && typeof foto.campos === 'object' && !Array.isArray(foto.campos)
        ? foto.campos
        : {}
    const envioMerge = envio ? preencherVazios(envio, campos) : null
    const aceitos = {}
    if (envio) {
      for (const k of envioMerge.preenchidos) aceitos[k] = envioMerge.resultado[k]
    } else {
      for (const k of camposAnalise) if (campos[k]) aceitos[k] = campos[k]
    }
    const fotoMerge = preencherVazios(atuaisFoto, aceitos)

    const efetiva = envio ? envioMerge.resultado : fotoMerge.resultado
    const classificada = await classificar(
      tx,
      id,
      null,
      {
        transportadora: efetiva.transportadora ?? null,
        codigo_rastreio: envio?.codigo_rastreio ?? null
      },
      'muza'
    )
    if (!classificada) return { http: 409, erro: 'Foto não está pendente ou em revisão.' }

    const envioAlterado = !!envio && envioMerge.preenchidos.length > 0
    const fotoAlterada = fotoMerge.preenchidos.length > 0
    const perfilMudou = classificada.perfil !== foto.perfil
    const mudou = envioAlterado || fotoAlterada || perfilMudou

    if (envioAlterado) {
      const valores = envioMerge.resultado
      await tx.query(
        `UPDATE envios SET
          pedido=coalesce(pedido,$2), nf=coalesce(nf,$3), cliente=coalesce(cliente,$4),
          volume=coalesce(volume,$5), transportadora=coalesce(transportadora,$6),
          origem=CASE WHEN origem='manual' THEN origem ELSE $7 END,
          concluida_em=now()
         WHERE id=$1`,
        [
          envio.id,
          valores.pedido,
          valores.nf,
          valores.cliente,
          valores.volume,
          valores.transportadora,
          envio.origem === 'manual' ? 'manual' : 'muza'
        ]
      )
    }

    const registroCompleto = !!envio && completo(envioMerge.resultado)
    let status
    if (envio) {
      status = registroCompleto ? 'registrado' : 'revisao'
    } else {
      status =
        foto.revisao ||
        fotoAlterada ||
        foto.status === 'erro' ||
        foto.status === 'processando'
          ? 'revisao'
          : 'pendente'
    }

    if (mudou) {
      const statusFoto = envio ? 'registrado' : foto.status === 'processando' ? 'pendente' : foto.status
      const revisaoFoto = envio ? !registroCompleto : foto.revisao || fotoAlterada
      const erroFoto = envio
        ? registroCompleto
          ? null
          : 'Registro incompleto'
        : fotoAlterada
          ? 'Aguardando conferência'
          : foto.ultimo_erro
      await tx.query(
        `UPDATE fotos SET status=$2,revisao=$3,ultimo_erro=$4,
          campos=CASE WHEN $5::jsonb IS NULL THEN campos ELSE $5::jsonb END,
          origem=CASE WHEN origem='manual' THEN origem ELSE $6 END,
          concluida_em=now(),muza_ate=NULL,claim_hash=NULL,claim_ate=NULL
         WHERE id=$1`,
        [
          id,
          statusFoto,
          revisaoFoto,
          erroFoto,
          fotoAlterada ? JSON.stringify(fotoMerge.resultado) : null,
          foto.origem === 'manual' ? 'manual' : 'muza'
        ]
      )
    }

    const valores = envio ? envioMerge.resultado : fotoMerge.resultado
    return {
      id,
      status,
      revisao: status === 'revisao',
      perfil: classificada.perfil,
      envio_id: envio?.id ?? null,
      campos: Object.fromEntries(camposAnalise.map((k) => [k, valores[k] ?? null])),
      preenchidos: envio ? envioMerge.preenchidos : fotoMerge.preenchidos,
      alterado: mudou
    }
  })
}
