import { rota } from '../../lib/auth.js'
import { escopo } from '../../lib/campos.js'
import { uuid } from '../../lib/fotos.js'

async function transacao(db, executar) {
  // PGlite expõe transaction diretamente. No pool pg, reserve uma única conexão.
  if (db.transaction) return db.transaction(executar)
  const cliente = await db.connect()
  try {
    await cliente.query('BEGIN')
    const resultado = await executar(cliente)
    await cliente.query('COMMIT')
    return resultado
  } catch (erro) {
    await cliente.query('ROLLBACK')
    throw erro
  } finally {
    cliente.release()
  }
}

const idEnvio = (id) =>
  typeof id === 'string' && /^[1-9]\d{0,18}$/.test(id) && BigInt(id) <= 9223372036854775807n

export default rota(async (req, res, db, user) => {
  if (req.method === 'GET') return res.json({ pode_excluir: user.pode_excluir })
  if (!user.pode_excluir) return res.status(403).json({ erro: 'Sem permissão para excluir registros.' })

  const { fotos = [], envios = [], confirmar } = req.body ?? {}
  if (!Array.isArray(fotos) || !Array.isArray(envios) || !fotos.every(uuid) || !envios.every(idEnvio))
    return res.status(400).json({ erro: 'Seleção inválida.' })
  const total = fotos.length + envios.length
  if (!total || confirmar !== total)
    return res.status(400).json({ erro: 'Confirme a quantidade de registros a excluir.' })

  const perfil = escopo(user)
  const ok = await transacao(db, async (tx) => {
    // Bloqueie primeiro as fotos, na mesma ordem de aquisição da análise.
    const selecionadas = await tx.query(
      `SELECT envio_id FROM fotos WHERE id=ANY($1::uuid[]) AND ($2::text IS NULL OR perfil=$2)
       ORDER BY id FOR UPDATE`,
      [fotos, perfil]
    )
    if (selecionadas.rows.length !== fotos.length) return false
    const vinculados = selecionadas.rows.flatMap((f) => (f.envio_id == null ? [] : [String(f.envio_id)]))
    const ids = [...new Set([...envios, ...vinculados])]
    const registros = await tx.query(
      `SELECT id FROM envios WHERE id=ANY($1::bigint[]) AND ($2::text IS NULL OR perfil=$2)
       ORDER BY id FOR UPDATE`,
      [ids, perfil]
    )
    if (registros.rows.length !== ids.length) return false
    // Só envios manuais sem nenhuma foto podem ser selecionados pelo id do envio.
    const anexos = await tx.query('SELECT 1 FROM fotos WHERE envio_id=ANY($1::bigint[]) LIMIT 1', [envios])
    if (anexos.rows.length) return false

    await tx.query('DELETE FROM fotos WHERE id=ANY($1::uuid[])', [fotos])
    await tx.query(
      `DELETE FROM envios e WHERE id=ANY($1::bigint[])
       AND NOT EXISTS (SELECT FROM fotos WHERE envio_id=e.id)`,
      [ids]
    )
    return true
  })
  if (!ok) return res.status(409).json({ erro: 'Seleção indisponível. Nenhum registro foi excluído.' })
  return res.json({ excluidos: total })
})
