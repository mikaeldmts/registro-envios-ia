import { useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { api, elegivel, fila, fuso, hoje } from '../lib/cliente'
import Conferir, { Foto } from './Conferir'

const hora = (data) => new Date(data).toLocaleTimeString('pt-BR', { timeZone: fuso, timeStyle: 'short' })
function campos(d) {
  return (
    <>
      <strong>
        {d.pedido || '—'} / {d.nf || '—'}
      </strong>
      <small>
        {d.transportadora || 'Sem transportadora'} · {d.codigo_rastreio || 'Sem rastreio'}
      </small>
    </>
  )
}

export default function Dia({ bloquear }) {
  const [data, selecionar] = useState(() => hoje())
  const [lista, listar] = useState([])
  const [item, abrir] = useState(null)
  const [erro, avisar] = useState('')
  const [resumo, relatar] = useState('')
  const [ocupado, aguardar] = useState(true)
  const pendentes = lista.filter((i) => !i.envio_id && i.foto_id)
  const registros = new Map()
  for (const i of lista.filter((i) => i.id)) {
    if (!registros.has(i.id)) registros.set(i.id, { ...i, fotos: [] })
    if (i.foto_id) registros.get(i.id).fotos.push(i)
  }
  const candidatos = lista.filter(elegivel)
  async function carregar() {
    aguardar(true)
    avisar('')
    try {
      listar(await api('envios?dia=' + data))
    } catch (e) {
      avisar(e.message)
    } finally {
      aguardar(false)
    }
  }
  useEffect(() => {
    if (data) carregar()
  }, [data])
  async function reanalisar() {
    aguardar(true)
    bloquear(true)
    const filaDia = fila()
    let analisadas = 0,
      registradas = 0
    const motivos = {}
    for (const i of candidatos) {
      relatar('Reanalisando… ' + analisadas + ' de ' + candidatos.length)
      await filaDia.ler(i.foto_id, (r) => {
        if (r.status === 'processando') return
        if (r.analisada) analisadas++
        if (r.status === 'registrado') registradas++
        else motivos[r.motivo] = (motivos[r.motivo] || 0) + 1
      })
    }
    relatar(
      `${analisadas} reanalisadas · ${registradas} registradas · ${candidatos.length - registradas} pendentes. ` +
        Object.entries(motivos)
          .map(([m, n]) => n + ' × ' + m)
          .join(' ')
    )
    await carregar()
    bloquear(false)
  }
  function voltar() {
    abrir(null)
    carregar()
  }
  if (item && (!item.id || elegivel(item)))
    return <Conferir item={item} voltar={voltar} bloquear={bloquear} />
  if (item)
    return (
      <section className="inicio">
        <h2>Pedido / NF</h2>
        {campos(item)}
        <small>
          {item.colaborador} · {hora(item.hora)} · registrado
        </small>
        {!item.fotos.length && <p>Registro sem foto.</p>}
        {item.fotos.map((f) => (
          <article key={f.foto_id}>
            <Foto src={'/api/fotos?id=' + f.foto_id} />
            <small>
              {f.autor} · {hora(f.hora)}
            </small>
            {f.campos && (
              <div>
                Leitura original
                <br />
                {campos(f.campos)}
              </div>
            )}
          </article>
        ))}
        <button onClick={voltar}>Voltar aos registros</button>
      </section>
    )
  function linha(i) {
    return (
      <button
        key={i.foto_id || i.id}
        className="linha"
        disabled={ocupado || i.status === 'processando'}
        onClick={() => abrir(i)}
      >
        {campos(i.id ? i : i.campos || {})}
        <small>
          {hora(i.hora)} · {i.colaborador} · {i.status}
        </small>
        {i.motivo && <small>{i.motivo}</small>}
      </button>
    )
  }
  return (
    <>
      <section className="inicio">
        <header>
          <h2>Registros do dia</h2>
          <button disabled={!data || ocupado} onClick={carregar} aria-label="Atualizar">
            <RefreshCw size={19} />
          </button>
        </header>
        <label>
          Data em Fortaleza
          <input
            type="date"
            disabled={ocupado}
            value={data}
            onChange={(e) => {
              selecionar(e.target.value)
              listar([])
              relatar('')
            }}
          />
        </label>
        <button className="principal" disabled={ocupado || !candidatos.length} onClick={reanalisar}>
          Reanalisar fotos do dia ({candidatos.length})
        </button>
        {erro && <p role="alert">{erro}</p>}
        {resumo && <p role="status">{resumo}</p>}
        {ocupado && !resumo && <p>Carregando…</p>}
      </section>
      <section>
        <h2>Para conferir ({pendentes.length})</h2>
        {pendentes.map(linha)}
      </section>
      <section>
        <h2>Pedido / NF ({registros.size})</h2>
        {[...registros.values()].map(linha)}
      </section>
    </>
  )
}
