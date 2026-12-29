import { perfilValido } from '../../lib/campos.js'
import { rota, hash, admin } from '../../lib/auth.js'

export default rota(async (req, res, db) => {
  if (req.method === 'GET')
    return res.json(
      (
        await db.query(
          "SELECT id,login,papel,perfil,ativo,criado_em,(papel='admin' OR pode_excluir) AS pode_excluir FROM usuarios ORDER BY login"
        )
      ).rows
    )
  const { login, senha, id, ativo, perfil, pode_excluir = false } = req.body ?? {}
  if (typeof pode_excluir !== 'boolean') return res.status(400).json({ erro: 'Permissão inválida.' })
  if (typeof ativo === 'boolean' && /^\d+$/.test(id)) {
    const { rows } = await db.query(
      `WITH conta AS (
      UPDATE usuarios SET ativo=$2 WHERE id=$1 AND papel='usuario' RETURNING id
    ), revogar AS (DELETE FROM sessoes WHERE usuario_id IN (SELECT id FROM conta))
    SELECT id FROM conta`,
      [id, ativo]
    )
    if (!rows.length) return res.status(404).json({ erro: 'Conta de usuário não encontrada.' })
  } else if (id != null && req.body.pode_excluir !== undefined) {
    if (!/^\d+$/.test(id)) return res.status(400).json({ erro: 'Conta inválida.' })
    const conta = await db.query(
      "UPDATE usuarios SET pode_excluir=$1 WHERE id=$2 AND papel='usuario' RETURNING id",
      [pode_excluir, id]
    )
    if (!conta.rows.length) return res.status(404).json({ erro: 'Conta de usuário não encontrada.' })
  } else if (!perfilValido(perfil)) {
    return res.status(400).json({ erro: 'Escolha uma operação válida.' })
  } else if (id != null) {
    const conta = await db.query(
      "UPDATE usuarios SET perfil=$1 WHERE id=$2 AND papel='usuario' AND perfil IS NULL RETURNING id",
      [perfil, id]
    )
    if (!conta.rows.length) return res.status(409).json({ erro: 'Conta indisponível para atribuição.' })
  } else {
    const nome = typeof login === 'string' && login.trim().toLowerCase()
    if (
      !nome ||
      !/^[a-z0-9@._-]{1,80}$/.test(nome) ||
      typeof senha !== 'string' ||
      senha.length < 8 ||
      senha.length > 512
    )
      return res.status(400).json({ erro: 'Use login sem espaços ou acentos e senha de 8 a 512 caracteres.' })
    if (
      nome === admin() ||
      !(
        await db.query(
          'INSERT INTO usuarios(login,senha_hash,perfil,pode_excluir) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING id',
          [nome, await hash(senha), perfil, pode_excluir]
        )
      ).rows.length
    )
      return res.status(409).json({ erro: 'Login já utilizado.' })
  }
  return res.json({ ok: true })
}, 'admin')
