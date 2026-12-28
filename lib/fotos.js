import { identificador, transportadoras } from './campos.js'

export const uuid = (id) => typeof id === 'string' && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id)

export function camposValidos(d) {
  return {
    codigo_rastreio: identificador(d?.codigo_rastreio)?.toUpperCase() || null,
    pedido: identificador(d?.pedido),
    nf: identificador(d?.nf),
    transportadora: transportadoras.includes(d?.transportadora) ? d.transportadora : null
  }
}

// O bloqueio da foto, o upsert e o vínculo fazem parte da mesma instrução.
// Uma resposta atrasada da IA não pode substituir outra tentativa ou correção manual.
export async function registrar(db, user, id, campos, tentativa = null) {
  const { codigo_rastreio, transportadora, pedido, nf } = campos
  const valores = [codigo_rastreio, transportadora, user.login, pedido, nf]
  if (!id) {
    const { rows } = await db.query(
      `INSERT INTO envios(codigo_rastreio,transportadora,colaborador,pedido,nf)
      VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING id`,
      valores
    )
    return rows[0]
  }
  const { rows } = await db.query(
    `WITH alvo AS (
    SELECT f.id,f.envio_id,f.criado_em,u.login FROM fotos f JOIN usuarios u ON u.id=f.usuario_id
    WHERE f.id=$6 AND ($7::int IS NULL OR (f.tentativas=$7 AND f.status='processando'))
      AND (f.envio_id IS NULL OR EXISTS (SELECT FROM envios e WHERE e.id=f.envio_id
        AND e.codigo_rastreio=$1 AND (e.pedido IS NULL OR e.nf IS NULL)))
    FOR UPDATE OF f
  ), gravado AS (
    INSERT INTO envios(codigo_rastreio,transportadora,colaborador,pedido,nf,data_hora)
    SELECT $1,$2,CASE WHEN $7::int IS NULL THEN $3 ELSE login END,$4,$5,criado_em FROM alvo
    ON CONFLICT(codigo_rastreio) DO UPDATE SET
      pedido=coalesce(envios.pedido,excluded.pedido), nf=coalesce(envios.nf,excluded.nf)
    RETURNING id, pedido,nf
  )
  UPDATE fotos f SET envio_id=g.id,status='registrado',
    ultimo_erro=CASE WHEN g.pedido IS NULL OR g.nf IS NULL THEN 'Registro incompleto' END,
    campos=CASE WHEN $7::int IS NULL THEN f.campos ELSE $8::jsonb END
  FROM gravado g WHERE f.id=$6 RETURNING g.id,f.status,f.ultimo_erro`,
    [...valores, id, tentativa, JSON.stringify(campos)]
  )
  return rows[0]
}

export async function dia(db, data) {
  const { rows } = await db.query(
    `SELECT f.id AS foto_id,f.campos,f.tentativas,
    CASE WHEN e.nf IS NOT NULL AND e.pedido IS NOT NULL THEN 'registrado' WHEN f.status='processando' AND f.inicio<now()-interval '2 minutes' THEN 'erro'
      ELSE coalesce(f.status,'registrado') END AS status,
    CASE WHEN e.nf IS NOT NULL AND e.pedido IS NOT NULL THEN NULL WHEN f.status='processando' AND f.inicio<now()-interval '2 minutes' THEN 'Leitura interrompida'
      ELSE f.ultimo_erro END AS motivo,
    f.envio_id, coalesce(f.criado_em,e.data_hora) AS hora, e.codigo_rastreio,e.pedido,e.nf,e.transportadora,
    coalesce(e.colaborador,u.login) AS colaborador,u.login AS autor,e.id
    FROM envios e FULL JOIN (SELECT id,campos,tentativas,status,inicio,ultimo_erro,envio_id,criado_em,usuario_id,dia FROM fotos WHERE dia=$1::date) f ON e.id=f.envio_id LEFT JOIN usuarios u ON u.id=f.usuario_id
    WHERE f.dia=$1::date OR (f.id IS NULL AND (e.data_hora AT TIME ZONE 'America/Fortaleza')::date=$1)
    ORDER BY hora DESC`,
    [data]
  )
  return rows
}
