import { createHash, timingSafeEqual } from 'node:crypto'
import { transacao } from './banco.js'
import { classificar } from './classificacao.js'
import { operacao } from './campos.js'
import { camposLidos, registrar } from './fotos.js'

export const camposAnalise = ['pedido', 'nf', 'cliente', 'volume', 'transportadora']
const resumo = (valor) => createHash('sha256').update(valor).digest()

const chaves = () => [process.env.MUZA_API_KEY, process.env.AGENTE_API_KEY].map((s) => s?.trim()).filter(Boolean)
export const analiseAtiva = () => chaves().length > 0

export function autorizarAnalise(req) {
  const header = req.headers?.authorization
  const token =
    typeof header === 'string' && /^Bearer\s+/i.test(header)
      ? header.replace(/^Bearer\s+/i, '').trim()
      : req.headers?.['x-api-key']
  if (typeof token !== 'string' || !token) return false
  return chaves().some((segredo) => timingSafeEqual(resumo(token), resumo(segredo)))
}

export function lerCamposAnalise(dados) {
  return camposLidos(dados)
}

export function preencherVazios(atual, novos) {
  return mesclarCampos(atual, novos, true)
}

// Preenche vazios. Valores existentes só mudam quando não vieram de correção manual.
export function mesclarCampos(atual, novos, manual = false) {
  const resultado = {
    ...(atual && typeof atual === 'object' && !Array.isArray(atual) ? atual : {})
  }
  const preenchidos = []
  const corrigidos = []
  for (const k of camposAnalise) {
    const valor = novos[k]
    if (!valor) continue
    if (!resultado[k]) {
      resultado[k] = valor
      preenchidos.push(k)
    } else if (resultado[k] !== valor && !manual) {
      resultado[k] = valor
      corrigidos.push(k)
    }
  }
  return { resultado, preenchidos, corrigidos }
}

export async function salvarLeitura(db, id, campos, somenteVazios) {
  return transacao(db, async (tx) => {
    const { rows } = await tx.query(
      `SELECT f.id,f.perfil,f.status,f.revisao,f.campos,f.envio_id,f.origem,f.ultimo_erro,
        f.status='processando' AND (f.inicio IS NULL OR f.inicio>=now()-interval '2 minutes') AS processando,
        coalesce(f.claim_ate>now(),false) AS reservada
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

    const atuaisFoto =
      foto.campos && typeof foto.campos === 'object' && !Array.isArray(foto.campos)
        ? foto.campos
        : {}
    const manualFoto = foto.origem === 'manual'
    const base = envio ?? atuaisFoto
    const manual = somenteVazios || manualFoto || envio?.origem === 'manual'
    const anterior = camposLidos(atuaisFoto).codigo_rastreio
    const codigo = envio?.codigo_rastreio || (manual && anterior) || campos.codigo_rastreio || anterior
    if (envio && campos.codigo_rastreio && campos.codigo_rastreio !== codigo)
      return { http: 409, erro: 'Rastreio diferente do envio vinculado.' }
    const merge = mesclarCampos(base, campos, manual)
    const aceitos = {}
    for (const k of [...merge.preenchidos, ...merge.corrigidos]) aceitos[k] = merge.resultado[k]
    const fotoMerge = mesclarCampos(atuaisFoto, aceitos, manual)

    const novoCodigo = !envio && codigo && codigo !== anterior
    if (novoCodigo) fotoMerge.resultado.codigo_rastreio = codigo
    const efetiva = envio ? merge.resultado : fotoMerge.resultado
    const classificada = await classificar(
      tx,
      id,
      null,
      {
        transportadora: efetiva.transportadora ?? null,
        codigo_rastreio: envio?.codigo_rastreio ?? null
      },
      'muza',
      null,
      true
    )
    if (!classificada) return { http: 409, erro: 'Foto não está disponível para análise.' }

    if (!envio && codigo && operacao(efetiva.transportadora)) {
      const salvo = await registrar(
        tx, { perfil: classificada.perfil }, id,
        { ...efetiva, codigo_rastreio: codigo }, null, classificada.perfil, manualFoto ? 'manual' : 'muza'
      )
      if (salvo) {
        return {
          id, status: 'registrado', revisao: false, perfil: classificada.perfil,
          envio_id: salvo.id, codigo_rastreio: codigo,
          campos: Object.fromEntries(camposAnalise.map((k) => [k, salvo[k]])),
          preenchidos: merge.preenchidos, corrigidos: merge.corrigidos, alterado: true
        }
      }
    }

    const envioAlterado =
      !!envio && (merge.preenchidos.length > 0 || merge.corrigidos.length > 0)
    const fotoAlterada =
      !!novoCodigo || fotoMerge.preenchidos.length > 0 || fotoMerge.corrigidos.length > 0
    const perfilMudou = classificada.perfil !== foto.perfil
    const limparLegado =
      !!envio && (foto.revisao || foto.status !== 'registrado' || foto.ultimo_erro !== null)
    const mudou = envioAlterado || fotoAlterada || perfilMudou || limparLegado

    if (envioAlterado) {
      const valores = merge.resultado
      await tx.query(
        `UPDATE envios SET
          pedido=$2, nf=$3, cliente=$4, volume=$5, transportadora=$6,
          origem=CASE WHEN origem='manual' THEN origem ELSE 'muza' END,
          concluida_em=coalesce(concluida_em,now())
         WHERE id=$1`,
        [
          envio.id,
          valores.pedido ?? null,
          valores.nf ?? null,
          valores.cliente ?? null,
          valores.volume ?? null,
          valores.transportadora ?? null
        ]
      )
    }

    const status = envio
      ? 'registrado'
      : foto.revisao ||
          fotoAlterada ||
          foto.status === 'erro' ||
          foto.status === 'processando'
        ? 'revisao'
        : foto.status

    if (mudou) {
      const statusFoto = envio ? 'registrado' : foto.status === 'processando' ? 'pendente' : foto.status
      const revisaoFoto = envio ? false : foto.revisao || fotoAlterada
      const erroFoto = envio
        ? null
        : fotoAlterada
          ? 'Aguardando conferência'
          : foto.ultimo_erro
      await tx.query(
        `UPDATE fotos SET status=$2,revisao=$3,ultimo_erro=$4,
          campos=CASE WHEN $5::jsonb IS NULL THEN campos ELSE $5::jsonb END,
          origem=CASE WHEN origem='manual' THEN origem ELSE $6 END,
          concluida_em=coalesce(concluida_em,now()),muza_ate=NULL,claim_hash=NULL,claim_ate=NULL
         WHERE id=$1`,
        [
          id,
          statusFoto,
          revisaoFoto,
          erroFoto,
          fotoAlterada ? JSON.stringify(fotoMerge.resultado) : null,
          manualFoto ? 'manual' : 'muza'
        ]
      )
    }

    const valores = envio ? merge.resultado : fotoMerge.resultado
    return {
      id,
      status,
      revisao: status === 'revisao',
      perfil: classificada.perfil,
      codigo_rastreio: codigo,
      envio_id: envio?.id ?? null,
      campos: Object.fromEntries(camposAnalise.map((k) => [k, valores[k] ?? null])),
      preenchidos: merge.preenchidos,
      corrigidos: merge.corrigidos,
      alterado: mudou
    }
  })
}
