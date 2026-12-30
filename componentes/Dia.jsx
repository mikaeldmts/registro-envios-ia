import React, { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Printer, RefreshCw } from 'lucide-react'
import { api, hoje } from '../lib/cliente'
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
  const tela = useRef({})
  tela.current = { lista, data, perfil, admin, operacao }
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
            <button disabled={!data} onClick={() => carregar()} aria-label="Atualizar">
              <RefreshCw size={19} />
            </button>
          </div>
        </header>
        <label>
          Data em Fortaleza
          <input
            type="date"
            value={data}
            onChange={(e) => {
              selecionar(e.target.value)
              listar([])
            }}
          />
        </label>
        {admin && (
          <label>
            Operação
            <select
              value={perfil}
              onChange={(e) => {
                filtrar(e.target.value)
                listar([])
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
        {erro && <p role="alert">{erro}</p>}
      </section>
      <Folha
        key={data + perfil}
        podeExcluir={podeExcluir}
        contador
        aoExcluir={(ids) => {
          versao.current++
          listar((linhas) => linhas.filter((i) => !ids.has(i.foto_id || i.id)))
        }}
        lista={lista}
        conferir={abrir}
      />
      <Impressao copia={copia} />
    </>
  )
}
