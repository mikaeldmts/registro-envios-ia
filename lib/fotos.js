import { escopo, identificador, transportadoras } from './campos.js'

export const uuid = (id) => typeof id === 'string' && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id)

function nome(valor) {
  if (typeof valor !== 'string') return null
  const texto = valor
    .split(
      /[\r\n,;|]|\s+(?:[-–—]\s+|(?:rua|av|avenida|travessa|rodovia|bairro|cep|endereço|telefone|celular|cpf|cnpj|rg|tel)\b)/i
    )[0]
    .trim()
  return /^[\p{L}][\p{L}\p{M} .'’-]{0,149}$/u.test(texto) ? texto : null
}

export function camposValidos(d) {
  return {
    codigo_rastreio: identificador(d?.codigo_rastreio)?.toUpperCase() || null,
    pedido: identificador(d?.pedido),
    nf: identificador(d?.nf),
    cliente: nome(d?.cliente),
    volume:
      typeof d?.volume === 'string' && /^\d{1,5}(?:\s*(?:\/|de)\s*\d{1,5})?$/i.test(d.volume.trim())
        ? d.volume.trim()
        : null,
    transportadora: transportadoras.includes(d?.transportadora) ? d.transportadora : null
  }
}

// A foto determina a operação e o autor mesmo em uma conferência feita pelo admin.
// A trava e o contador protegem a correção manual de uma leitura atrasada.
export async function registrar(db, user, id, campos, tentativa = null, perfil) {
  const { codigo_rastreio, transportadora, pedido, nf, cliente, volume } = campos
  const valores = [codigo_rastreio, transportadora, pedido, nf, cliente, volume]
  if (!id) {
    const { rows } = await db.query(
      `INSERT INTO envios(codigo_rastreio,transportadora,pedido,nf,cliente,volume,colaborador,perfil,origem,concluida_em)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,'manual',now()) ON CONFLICT DO NOTHING RETURNING id`,
      [...valores, user.login, perfil]
    )
    return rows[0]
  }
  const { rows } = await db.query(
    `WITH alvo AS (
    SELECT f.id,f.perfil,f.criado_em,u.login,CASE WHEN $9::int IS NULL THEN 'manual' ELSE f.origem END AS origem FROM fotos f JOIN usuarios u ON u.id=f.usuario_id
    WHERE f.id=$7 AND ($8::text IS NULL OR f.perfil=$8)
      AND ($9::int IS NULL OR (f.tentativas=$9 AND f.status='processando'))
      AND (f.envio_id IS NULL OR EXISTS (SELECT FROM envios e WHERE e.id=f.envio_id
        AND e.codigo_rastreio=$1 AND (e.pedido IS NULL OR e.nf IS NULL OR e.cliente IS NULL OR e.volume IS NULL)))
    FOR UPDATE OF f
  ), gravado AS (
    INSERT INTO envios(codigo_rastreio,transportadora,pedido,nf,cliente,volume,colaborador,perfil,data_hora,origem,concluida_em)
    SELECT $1,$2,$3,$4,$5,$6,login,perfil,criado_em,origem,now() FROM alvo
    ON CONFLICT(codigo_rastreio) DO UPDATE SET
      origem=CASE WHEN envios.pedido IS NULL OR envios.nf IS NULL OR envios.cliente IS NULL OR envios.volume IS NULL
        THEN excluded.origem ELSE envios.origem END,
      concluida_em=CASE WHEN envios.pedido IS NULL OR envios.nf IS NULL OR envios.cliente IS NULL OR envios.volume IS NULL
        THEN now() ELSE envios.concluida_em END,
      pedido=coalesce(envios.pedido,excluded.pedido), nf=coalesce(envios.nf,excluded.nf),
      cliente=coalesce(envios.cliente,excluded.cliente), volume=coalesce(envios.volume,excluded.volume)
    WHERE envios.perfil IS NOT DISTINCT FROM excluded.perfil
    RETURNING *
  )
  UPDATE fotos f SET envio_id=g.id,status='registrado',
    origem=CASE WHEN $9::int IS NULL THEN 'manual' ELSE f.origem END,concluida_em=now(),
    muza_ate=NULL,claim_hash=NULL,claim_ate=NULL,
    revisao=(g.pedido IS NULL OR g.nf IS NULL OR g.cliente IS NULL OR g.volume IS NULL),
    ultimo_erro=CASE WHEN g.pedido IS NULL OR g.nf IS NULL OR g.cliente IS NULL OR g.volume IS NULL
      THEN 'Registro incompleto' END,
    campos=CASE WHEN $9::int IS NULL THEN f.campos ELSE $10::jsonb END
  FROM gravado g WHERE f.id=$7 RETURNING g.id,CASE WHEN f.revisao THEN 'revisao' ELSE f.status END AS status,
    f.ultimo_erro,g.pedido,g.nf,g.cliente,g.volume,g.transportadora`,
    [...valores, id, escopo(user), tentativa, JSON.stringify(campos)]
  )
  return rows[0]
}

export async function dia(db, data, perfil) {
  const { rows } = await db.query(
    `SELECT f.id AS foto_id,f.campos,f.tentativas,coalesce(f.origem,e.origem) AS origem,
    f.inicio,coalesce(f.concluida_em,e.concluida_em) AS concluida_em,
    coalesce(f.muza_ate>now(),false) AS aguardando_muza,coalesce(f.perfil,e.perfil) AS perfil,
    CASE WHEN f.status='processando' AND f.inicio<now()-interval '2 minutes' THEN 'erro'
      WHEN f.status='processando' THEN 'processando'
      WHEN e.id IS NOT NULL THEN CASE WHEN e.nf IS NULL OR e.pedido IS NULL OR e.cliente IS NULL
        OR e.volume IS NULL THEN 'revisao' ELSE 'registrado' END
      WHEN f.revisao OR f.status='erro' THEN 'revisao' ELSE f.status END AS status,
    CASE WHEN f.status='processando' AND f.inicio<now()-interval '2 minutes' THEN 'Leitura interrompida'
      ELSE f.ultimo_erro END AS motivo,
    f.envio_id, coalesce(f.criado_em,e.data_hora) AS hora, e.codigo_rastreio,e.pedido,e.nf,e.cliente,e.volume,e.transportadora,
    coalesce(u.login,e.colaborador) AS colaborador,u.login AS autor,e.id
    FROM envios e FULL JOIN (
      SELECT id,perfil,revisao,campos,tentativas,status,inicio,origem,concluida_em,muza_ate,ultimo_erro,envio_id,criado_em,usuario_id,dia
      FROM fotos WHERE dia=$1::date
    ) f ON e.id=f.envio_id LEFT JOIN usuarios u ON u.id=f.usuario_id
    WHERE (f.dia=$1::date OR (f.id IS NULL AND NOT EXISTS (SELECT FROM fotos WHERE envio_id=e.id)
        AND (e.data_hora AT TIME ZONE 'America/Fortaleza')::date=$1))
      AND ($2::text IS NULL OR ((f.id IS NULL OR f.perfil=$2) AND (e.id IS NULL OR e.perfil=$2)))
    ORDER BY hora DESC`,
    [data, perfil]
  )
  for (const r of rows) {
    if (r.status === 'registrado') r.motivo = null
    if (!r.id && r.campos) Object.assign(r, camposValidos(r.campos))
  }
  return rows
}

export function camposLidos(dados) {
  const campos = camposValidos(dados)
  // Nas duas etiquetas, pedido e NF são números. Não aceite marcadores de dúvida.
  for (const k of ['pedido', 'nf']) {
    if (!/^\d+$/.test(campos[k])) campos[k] = null
  }
  return campos
}
