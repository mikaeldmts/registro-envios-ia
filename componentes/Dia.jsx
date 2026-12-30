import React, { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Printer, RefreshCw } from 'lucide-react'
import { api, elegivel, fila, hoje } from '../lib/cliente'
import { perfis } from '../lib/campos'
import Conferir from './Conferir'
import Folha from './Folha'
import Impressao from './Impressao'

export default function Dia({ bloquear, admin, podeExcluir, operacao = '' }) {
  const [perfil, filtrar] = useState('')
  const versao = useRef(0)
  const [data, selecionar] = useState(() => hoje())
  const [lista, listar] = useState([])
  const [copia, congelar] = useState(null)
  const [item, abrir] = useState(null)
  const [erro, avisar] = useState('')
  const [resumo, relatar] = useState('')
  const [ocupado, aguardar] = useState(false)
  const tela = useRef({})
  tela.current = { lista, data, perfil, admin, operacao }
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
  useEffect(() => {
    const preparar = () => flushSync(fotografar)
    window.addEventListener('beforeprint', preparar)
    return () => window.removeEventListener('beforeprint', preparar)
  }, [])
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
  function fotografar() {
    const atual = tela.current
    congelar({
      linhas: atual.lista.map((i) => ({ ...i })),
      data: atual.data,
      filtro: atual.admin ? atual.perfil : atual.operacao,
      quando: new Date()
    })
  }
  function imprimir() {
    flushSync(fotografar)
    window.print()
  }
  if (item) return <Conferir item={item} voltar={() => abrir(null)} bloquear={bloquear} />
  return (
    <>
      <section className="inicio dia">
        <header>
          <h2>Registros do dia</h2>
          <div className="acoes">
            <button type="button" className="imprimir" disabled={!data} onClick={imprimir}>
              <Printer size={18} />
              Imprimir folha
            </button>
            <button disabled={!data || ocupado} onClick={() => carregar()} aria-label="Atualizar">
              <RefreshCw size={19} />
            </button>
          </div>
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
        <button className="principal" disabled={ocupado || !candidatos.length} onClick={reanalisar}>
          Reanalisar fotos do dia ({candidatos.length})
        </button>
        {erro && <p role="alert">{erro}</p>}
        {resumo && <p role="status">{resumo}</p>}
        {ocupado && !resumo && <p>Carregando…</p>}
      </section>
      <Folha
        key={data + perfil}
        podeExcluir={podeExcluir}
        contador
        aoExcluir={(ids) => {
          versao.current++
          listar((linhas) => linhas.filter((i) => !ids.has(i.foto_id || i.id)))
          relatar('')
        }}
        lista={lista}
        conferir={abrir}
        ocupado={ocupado}
      />
      <Impressao copia={copia} />
    </>
  )
}
