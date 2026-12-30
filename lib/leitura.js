import { waitUntil } from '@vercel/functions'
import { setTimeout as esperar } from 'node:timers/promises'
import { transacao } from './banco.js'
import { classificar } from './classificacao.js'
import { operacao } from './campos.js'
import { registrar } from './fotos.js'
import { ler } from './groq.js'
import { ativa } from './prioridade.js'

// O temporizador não mantém conexão aberta. A condição no UPDATE impede
// que dois disparos (servidor e navegador) iniciem a mesma leitura.
export function agendarReserva(db, id, perfil, segundos) {
  waitUntil(
    esperar(segundos * 1000 + 100, undefined, { ref: false })
      .then(() => {
        if (!db.closed && !db.ended) return chamarGroq(db, id, perfil, true, true)
      })
      .catch(() => console.error('Falha ao executar leitura de reserva.'))
  )
}

export async function chamarGroq(db, id, perfil, automatico, reserva) {
  const { rows } = await db.query(
    `UPDATE fotos f SET status='processando',inicio=now(),tentativas=tentativas+1,
    origem='groq',concluida_em=NULL,muza_ate=NULL,claim_hash=NULL,claim_ate=NULL,
    muza_falhou_em=CASE WHEN claim_hash IS NOT NULL THEN now() ELSE muza_falhou_em END
    WHERE f.id=$1 AND ($2::text IS NULL OR f.perfil=$2) AND (status!='processando' OR inicio<now()-interval '2 minutes')
    AND (NOT $3::boolean OR muza_ate IS NOT NULL)
    AND (muza_ate IS NULL OR muza_ate<=now() OR NOT $4::boolean)
    AND (envio_id IS NULL OR EXISTS(SELECT FROM envios WHERE id=f.envio_id AND (pedido IS NULL OR nf IS NULL OR cliente IS NULL OR volume IS NULL)))
    RETURNING origem,individual,perfil,imagem,tentativas,envio_id,campos`,
    [id, perfil, reserva, ativa()]
  )
  if (!rows.length) return null
  const foto = rows[0]
  const leitura = await ler(
    'data:image/jpeg;base64,' + Buffer.from(foto.imagem).toString('base64'),
    foto.perfil
  )
  return transacao(db, (tx) => concluir(tx, id, foto, leitura, reserva ? !foto.individual : automatico))
}

export async function concluir(db, id, foto, leitura, automatico) {
  const atual = await classificar(db, id, foto.perfil, leitura.campos, foto.origem, foto.tentativas)
  if (!atual) return { ignorada: true }
  const resultado = await finalizar(db, id, { ...foto, ...atual }, leitura, automatico)
  return { ...resultado, perfil: atual.perfil }
}

async function finalizar(db, id, foto, { campos, erro, status }, automatico) {
  const reconhecida = operacao(campos?.transportadora)
  const faltam = campos && Object.keys(campos).filter((k) => !campos[k])
  // Uma leitura parcial pode identificar um envio que já tem todos os dados.
  if (
    reconhecida &&
    !foto.conflito &&
    foto.origem !== 'muza' &&
    automatico === true &&
    campos?.codigo_rastreio &&
    faltam.length &&
    !foto.envio_id
  ) {
    const vinculo = await db.query(
      `UPDATE fotos f SET envio_id=e.id,concluida_em=now(),revisao=false,status='registrado',ultimo_erro=NULL,campos=$4::jsonb
      FROM envios e WHERE f.id=$1 AND f.tentativas=$2 AND f.status='processando'
      AND e.perfil IS NOT DISTINCT FROM f.perfil AND e.cliente IS NOT NULL AND e.volume IS NOT NULL
      AND e.codigo_rastreio=$3 AND e.pedido IS NOT NULL AND e.nf IS NOT NULL RETURNING e.id,f.status,e.pedido,e.nf,e.cliente,e.volume,e.transportadora`,
      [id, foto.tentativas, campos.codigo_rastreio, JSON.stringify(campos)]
    )
    if (vinculo.rows.length) return { ...vinculo.rows[0], campos }
  }
  if (automatico === true && reconhecida && !foto.conflito && campos?.codigo_rastreio) {
    const registro = await registrar(db, { perfil: foto.perfil }, id, campos, foto.tentativas)
    if (registro) return { ...registro, campos }
  }
  const motivo =
    erro ||
    (!reconhecida
      ? 'Confira a transportadora da etiqueta.'
      : faltam.length
        ? 'Confira os campos ilegíveis — ' +
          faltam.map((k) => ({ codigo_rastreio: 'rastreio', nf: 'NF' })[k] || k).join(', ')
        : foto.envio_id || automatico
          ? 'Rastreio divergente. Confira manualmente.'
          : 'Aguardando conferência')
  const estado = erro && ![429, 503].includes(status) ? 'erro' : 'pendente'
  const revisao = !!campos || status === 422
  const resultado = await db.query(
    `UPDATE fotos SET status=$2,concluida_em=now(),revisao=$6,ultimo_erro=$3,campos=coalesce($4::jsonb,campos)
    WHERE id=$1 AND tentativas=$5 AND status='processando' RETURNING status`,
    [id, estado, motivo, campos ? JSON.stringify(campos) : null, foto.tentativas, revisao]
  )
  if (!resultado.rows.length) return { ignorada: true }
  return { campos: campos || foto.campos, erro, http: status, status: revisao ? 'revisao' : estado, motivo }
}
