import { useEffect, useRef, useState } from 'react'
import { Printer, RefreshCw } from 'lucide-react'
import { api, elegivel, fila, hoje } from '../lib/cliente'
import { perfis } from '../lib/campos'
import Conferir from './Conferir'
import Folha from './Folha'

export default function Dia({ bloquear, admin, podeExcluir }) {
  const [perfil, filtrar] = useState('')
  const versao = useRef(0)
  const [data, selecionar] = useState(() => hoje())
  const [lista, listar] = useState([])
  const [item, abrir] = useState(null)
  const [erro, avisar] = useState('')
  const [resumo, relatar] = useState('')
  const [ocupado, aguardar] = useState(false)
  const [impressao, prepararImpressao] = useState(null)
  const candidatos = lista.filter((i) => !i.aguardando_muza && elegivel(i))
  async function carregar() {
    const atual = ++versao.current
    try {
      const linhas = await api('envios?dia=' + data + '&perfil=' + perfil)
      if (atual !== versao.current) return
      listar(linhas)
      avisar('')
    } catch (e) {
      if (atual !== versao.current) return
      if ([401, 403].includes(e.code)) listar([])
      avisar(e.message)
    }
  }
  useEffect(() => {
    if (!data || item) return
    let timer
    let ativo = true
    async function atualizar() {
      if (!document.hidden) await carregar()
      if (ativo) timer = setTimeout(atualizar, 4000)
    }
    atualizar()
    return () => {
      ativo = false
      versao.current++
      clearTimeout(timer)
    }
  }, [data, perfil, item])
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
    aguardar(false)
    bloquear(false)
  }
  function imprimir() {
    prepararImpressao({ lista: [...lista], data, emitidoEm: new Date().toISOString() })
    requestAnimationFrame(() => requestAnimationFrame(() => window.print()))
  }
  useEffect(() => {
    const limpar = () => prepararImpressao(null)
    window.addEventListener('afterprint', limpar)
    return () => window.removeEventListener('afterprint', limpar)
  }, [])
  if (item) return <Conferir item={item} voltar={() => abrir(null)} bloquear={bloquear} />
  return (
    <>
      <section className="inicio dia">
        <header>
          <h2>Registros do dia</h2>
          <button disabled={!data || ocupado} onClick={() => carregar()} aria-label="Atualizar">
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
        {admin && (
          <label>
            Operação
            <select
              disabled={ocupado}
              value={perfil}
              onChange={(e) => {
                filtrar(e.target.value)
                listar([])
                relatar('')
              }}
            >
              <option value="">Todas, incluindo registros antigos</option>
              {Object.entries(perfis).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="acoes">
          <button className="principal" disabled={ocupado || !candidatos.length} onClick={reanalisar}>
            Reanalisar fotos do dia ({candidatos.length})
          </button>
          <button disabled={ocupado || !lista.length} onClick={imprimir}>
            <Printer size={19} /> Imprimir folha ({lista.length})
          </button>
        </div>
        {erro && <p role="alert">{erro}</p>}
        {resumo && <p role="status">{resumo}</p>}
        {ocupado && !resumo && <p>Carregando…</p>}
      </section>
      <Folha
        key={data + perfil}
        podeExcluir={podeExcluir}
        aoExcluir={(ids) => {
          versao.current++
          listar((linhas) => linhas.filter((i) => !ids.has(i.foto_id || i.id)))
          relatar('')
        }}
        lista={lista}
        impressao={impressao}
        data={data}
        conferir={abrir}
        ocupado={ocupado}
      />
    </>
  )
}
