import { operacao } from './campos.js'

// Executar na transação da conclusão. Primeiro confira a permissão no perfil
// atual e a tentativa, antes de mudar a operação ou tocar em qualquer envio.
export async function classificar(tx, id, acesso, campos, origem, tentativa = null, permitirCompleto = false) {
  const { rows } = await tx.query(
    `SELECT f.perfil, f.envio_id FROM fotos f
     WHERE f.id=$1 AND ($2::text IS NULL OR f.perfil=$2)
       AND ($3::int IS NULL OR (f.tentativas=$3 AND f.status='processando'))
     FOR UPDATE`,
    [id, acesso, tentativa]
  )
  const foto = rows[0]
  if (!foto) return null
  const destino = operacao(campos?.transportadora)
  if (foto.envio_id) {
    const resultado = await tx.query(
      `SELECT perfil,codigo_rastreio,pedido,nf,cliente,volume FROM envios WHERE id=$1 FOR UPDATE`,
      [foto.envio_id]
    )
    const e = resultado.rows[0]
    if (!e || e.perfil !== foto.perfil) return null
    if (!permitirCompleto && e.pedido && e.nf && e.cliente && e.volume) return null
    if (campos?.codigo_rastreio && campos.codigo_rastreio !== e.codigo_rastreio)
      return { ...foto, conflito: true }
    // Mover apenas um envio já vinculado. Rastreio coincidente em outra
    // operação, por si só, nunca autoriza a mudança de um envio existente.
    if (destino && foto.perfil)
      await tx.query('UPDATE envios SET perfil=$2, transportadora=$3 WHERE id=$1', [
        foto.envio_id,
        destino,
        campos.transportadora
      ])
  }
  // Legado sem operação permanece restrito ao administrador.
  if (!destino || !foto.perfil || destino === foto.perfil) return foto
  await tx.query(
    `WITH movidas AS (
       UPDATE fotos SET perfil=$3 WHERE perfil=$2 AND (id=$1 OR envio_id=$4)
       RETURNING id
     )
     INSERT INTO correcoes_perfil(foto_id,perfil_origem,perfil_corrigido,transportadora,origem)
       SELECT id,$2,$3,$5,$6 FROM movidas`,
    [id, foto.perfil, destino, foto.envio_id, campos.transportadora, origem]
  )
  return { ...foto, perfil: destino }
}
