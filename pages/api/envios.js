import { transacao } from '../../lib/banco.js'
import { classificar } from '../../lib/classificacao.js'
import { escopo, perfilValido, operacao } from '../../lib/campos.js'
import { rota } from '../../lib/auth.js'
import { camposValidos, dia, registrar, uuid } from '../../lib/fotos.js'

export default rota(async (req, res, db, user) => {
  if (req.method === 'GET') {
    const perfil = escopo(user, req.query?.perfil)
    if (perfil !== null && !perfilValido(perfil)) return res.status(400).json({ erro: 'Operação inválida.' })
    const data = req.query?.dia
    if (data === undefined)
      return res.json(
        (
          await db.query(
            'SELECT * FROM envios WHERE ($1::text IS NULL OR perfil=$1) ORDER BY data_hora DESC,id DESC LIMIT 20',
            [perfil]
          )
        ).rows
      )
    if (
      !/^\d{4}-\d\d-\d\d$/.test(data) ||
      !Number.isFinite(Date.parse(data)) ||
      new Date(data).toISOString().slice(0, 10) !== data
    )
      return res.status(400).json({ erro: 'Data inválida.' })
    return res.json(await dia(db, data, perfil))
  }
  const dados = req.body ?? {}
  const perfil = escopo(user, dados.perfil) ?? 'nb'
  const campos = camposValidos(dados)
  if (
    !perfilValido(perfil) ||
    (dados.cliente && !campos.cliente) ||
    (dados.volume && !campos.volume) ||
    !campos.codigo_rastreio ||
    (!dados.id && !campos.transportadora) ||
    (dados.pedido && !campos.pedido) ||
    (dados.nf && !campos.nf) ||
    (dados.id != null && !uuid(dados.id))
  )
    return res.status(400).json({
      erro: 'Confira nome, volume, transportadora e códigos. Use letras, números, ponto, hífen, barra ou sublinhado, sem espaços.'
    })
  const acesso = escopo(user)
  const registro = dados.id
    ? await transacao(db, async (tx) => {
        const atual = await classificar(tx, dados.id, acesso, campos, 'manual')
        if (!atual || atual.conflito) return null
        const conhecida = operacao(campos.transportadora)
        const salvo = conhecida && (await registrar(tx, { perfil: atual.perfil }, dados.id, campos))
        if (!salvo) {
          // Sem transportadora segura ou com rastreio de outra operação, a
          // foto continua disponível para conferência, sem vincular o envio.
          const motivo = conhecida
            ? 'Rastreio divergente. Confira manualmente.'
            : 'Confira a transportadora da etiqueta.'
          await tx.query(
            `UPDATE fotos SET revisao=true,status='pendente',ultimo_erro=$2,campos=$3::jsonb,
             origem='manual',concluida_em=now(),muza_ate=NULL,claim_hash=NULL,claim_ate=NULL WHERE id=$1`,
            [dados.id, motivo, JSON.stringify(campos)]
          )
          if (conhecida) return null
        }
        if (acesso && atual.perfil !== acesso) return { encaminhada: true }
        return salvo || { status: 'revisao' }
      })
    : await registrar(db, user, null, campos, null, perfil)
  if (!registro)
    return res.status(409).json({ erro: 'Rastreio ou foto já registrado. Atualize os registros.' })
  return res.status(201).json(registro)
})
